import type { DB, Lead, Followup, Temperature } from './types';
import { GateError, Ctx, nowIso, uid, audit, hashStr, obfuscate, addDays, nextCode, parseCsv, toCsv, norm, formatTy, outbox } from './util';
import { getProperty, verificationStatus, snapshotAt, currentSnapshot } from './property';

export const READINESS_LABELS: Record<Lead['readiness'], string> = { READY_TO_VIEW: 'Sẵn sàng xem nhà', RESEARCHING: 'Đang tìm hiểu', JUST_BROWSING: 'Tham khảo', UNKNOWN: 'Chưa rõ' };
export const STAGE_LABELS: Record<Lead['stage'], string> = { NEW: 'Mới', QUALIFIED: 'Đã lọc nhu cầu', ACTIVE: 'Đang tư vấn', FOLLOW_UP: 'Chăm sóc', VIEWING: 'Hẹn xem', CLOSED: 'Đã chốt', LOST: 'Không tiếp tục' };
export const TEMP_LABELS: Record<Temperature, string> = { HOT: 'Nóng', WARM: 'Ấm', COLD: 'Lạnh' };
export const SYNC_LABELS: Record<Lead['syncStatus'], string> = { PENDING: 'Đang chờ', SUCCESS: 'Đã đồng bộ', CONFLICT: 'Xung đột', FAILED: 'Lỗi', MANUAL_REQUIRED: 'Chờ xuất/nhập' };

export function normalizeContact(c: string): string {
  const s = c.trim().toLowerCase();
  if (s.includes('@')) return s;
  return s.replace(/\D/g, '').replace(/^84/, '0');
}

export function getLead(db: DB, id: string): Lead {
  const l = db.leads.find((x) => x.id === id || x.code === id);
  if (!l) throw new GateError('NOT_FOUND', 'Không tìm thấy lead.', 404);
  return l;
}

export interface LeadInput {
  alias: string; contact?: string; consent: boolean; consentSource: string; source: Lead['source']; postId?: string | null; propertyId?: string | null;
  budgetVnd?: number | null; areaWanted?: string; bedroomsWanted?: number | null; readiness?: Lead['readiness']; financeFit?: Lead['financeFit']; timeline?: string; note?: string;
}

export function findDuplicateLead(db: DB, input: { contact?: string; propertyId?: string | null; postId?: string | null }) {
  if (!input.contact?.trim()) return null;
  const h = hashStr(normalizeContact(input.contact));
  const pid = input.propertyId ?? (input.postId ? db.posts.find((p) => p.id === input.postId)?.propertyId : null) ?? null;
  return db.leads.find((l) => l.contactHash === h && (l.propertyId ?? null) === pid) ?? null;
}

export function createLead(db: DB, ctx: Ctx, input: LeadInput, opts: { force?: boolean } = {}): { lead: Lead; duplicate: Lead | null } {
  if (!input.alias.trim()) throw new GateError('ALIAS_REQUIRED', 'Cần bí danh khách (không bắt buộc tên thật).', 400);
  if (input.contact?.trim() && !input.consent) throw new GateError('CONSENT_REQUIRED', 'Chỉ lưu liên hệ khi khách đã đồng ý. Ghi nguồn đồng ý.', 400);
  if (input.contact?.trim() && !input.consentSource.trim()) throw new GateError('CONSENT_SOURCE_REQUIRED', 'Cần ghi nguồn đồng ý (VD: khách nhắn Zalo, gọi điện).', 400);
  const dup = findDuplicateLead(db, input);
  if (dup && !opts.force) return { lead: dup, duplicate: dup };
  let propertyId = input.propertyId ?? null;
  if (input.postId) {
    const post = db.posts.find((p) => p.id === input.postId);
    if (!post) throw new GateError('NOT_FOUND', 'Không tìm thấy bài đăng nguồn.', 404);
    propertyId = propertyId ?? post.propertyId;
  }
  const t = nowIso(ctx);
  const contactNorm = input.contact?.trim() ? normalizeContact(input.contact) : null;
  const lead: Lead = {
    id: uid('lead'), code: nextCode(db, 'KH'), alias: input.alias.trim(), contactCipher: contactNorm ? obfuscate(contactNorm) : null,
    contactHash: contactNorm ? hashStr(contactNorm) : null, consentAt: input.consent ? t : null, consentSource: input.consentSource.trim(),
    source: input.source, postId: input.postId ?? null, propertyId, budgetVnd: input.budgetVnd ?? null, areaWanted: input.areaWanted ?? '',
    bedroomsWanted: input.bedroomsWanted ?? null, readiness: input.readiness ?? 'UNKNOWN', financeFit: input.financeFit ?? 'UNKNOWN',
    timeline: input.timeline ?? '', note: input.note ?? '', stage: 'NEW', temperature: null, temperatureReason: '', crmCustomerId: null,
    syncStatus: 'PENDING', syncError: null, firstTouchAt: t, lastTouchAt: t, createdAt: t,
  };
  const cls = classifyLead(lead);
  lead.suggestedTemperature = cls.temperature;
  lead.temperature = cls.temperature;
  lead.temperatureReason = cls.reasons.join('; ');
  db.leads.unshift(lead);
  createFollowup(db, ctx, { leadId: lead.id, type: 'CALL', dueAt: addDays(t, lead.temperature === 'HOT' ? 0.25 : 1), note: 'Phản hồi khách mới' });
  outbox(db, ctx, 'lead.created', lead.id, null, { source: lead.source });
  audit(db, ctx, 'lead.create', lead.code, `nguồn ${lead.source}${lead.postId ? ', từ bài đăng' : ''}${dup ? ' (Quí xác nhận tạo dù nghi trùng)' : ''}`);
  return { lead, duplicate: dup };
}

/** FR-44: quy tắc đề xuất nóng/ấm/lạnh – chỉ dùng tín hiệu mua nhà, không dùng nhóm được bảo vệ. */
export function classifyLead(l: Pick<Lead, 'readiness' | 'financeFit' | 'budgetVnd' | 'timeline'>): { temperature: Temperature; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  if (l.readiness === 'READY_TO_VIEW') { score += 2; reasons.push('Sẵn sàng xem nhà'); }
  else if (l.readiness === 'RESEARCHING') { score += 1; reasons.push('Đang tìm hiểu'); }
  else reasons.push(l.readiness === 'JUST_BROWSING' ? 'Chỉ tham khảo' : 'Chưa rõ mức sẵn sàng');
  if (l.financeFit === 'YES') { score += 2; reasons.push('Tài chính phù hợp'); }
  else if (l.financeFit === 'NO') { score -= 1; reasons.push('Tài chính chưa phù hợp'); }
  else reasons.push('Chưa rõ tài chính');
  if (l.budgetVnd) { score += 0.5; reasons.push(`Có ngân sách ${formatTy(l.budgetVnd)}`); }
  if (/tuan|thang nay|ngay|gap/.test(norm(l.timeline || ''))) { score += 0.5; reasons.push(`Thời điểm: ${l.timeline}`); }
  const temperature: Temperature = score >= 4 ? 'HOT' : score >= 2 ? 'WARM' : 'COLD';
  return { temperature, reasons };
}

export function updateLead(db: DB, ctx: Ctx, id: string, patch: Partial<Pick<Lead, 'stage' | 'temperature' | 'temperatureReason' | 'readiness' | 'financeFit' | 'budgetVnd' | 'areaWanted' | 'bedroomsWanted' | 'timeline' | 'note' | 'propertyId'>>) {
  const l = getLead(db, id);
  const before = `${l.stage}/${l.temperature}`;
  Object.assign(l, patch);
  const cls = classifyLead(l);
  l.suggestedTemperature = cls.temperature;
  if (!('temperature' in patch)) l.temperatureReason = l.temperature === cls.temperature ? cls.reasons.join('; ') : l.temperatureReason;
  l.lastTouchAt = nowIso(ctx);
  if (l.syncStatus === 'SUCCESS') l.syncStatus = 'PENDING';
  audit(db, ctx, 'lead.update', l.code, `${before} → ${l.stage}/${l.temperature}`);
  if (patch.stage === 'VIEWING') createFollowup(db, ctx, { leadId: l.id, type: 'VIEWING', dueAt: addDays(nowIso(ctx), 2), note: 'Hẹn xem nhà (liên kết CRM)', crmLinked: true });
  return l;
}

// ---------------- Đồng bộ CRM (FR-42) ----------------
export const CRM_HAS_API = false; // SMART CRM 1.0 hiện là demo frontend, chưa có API dùng chung.
export function syncLead(db: DB, ctx: Ctx, id: string) {
  const l = getLead(db, id);
  if (!l.consentAt && l.contactCipher) throw new GateError('CONSENT_REQUIRED', 'Lead chưa có đồng ý – không đồng bộ liên hệ.', 422);
  if (!CRM_HAS_API) {
    l.syncStatus = 'MANUAL_REQUIRED'; l.syncError = 'CRM chưa có API – chờ xuất/nhập thủ công.';
    audit(db, ctx, 'lead.sync', l.code, 'MANUAL_REQUIRED');
    return l;
  }
  return l;
}

export function exportLeadsForCrm(db: DB, ctx: Ctx, leadIds: string[]) {
  const rows = db.leads.filter((l) => leadIds.includes(l.id)).map((l) => {
    const post = l.postId ? db.posts.find((p) => p.id === l.postId) : null;
    const prop = l.propertyId ? db.properties.find((p) => p.id === l.propertyId) : null;
    return {
      lead_code: l.code, alias: l.alias, crm_customer_id: l.crmCustomerId ?? '', property_code: prop?.code ?? '', source_post: post?.code ?? '',
      source_channel: l.source, budget_vnd: l.budgetVnd ?? '', area_wanted: l.areaWanted, bedrooms: l.bedroomsWanted ?? '', readiness: l.readiness,
      stage: l.stage, temperature: l.temperature ?? '', consent_source: l.consentSource, first_touch: l.firstTouchAt,
    };
  });
  for (const l of db.leads) if (leadIds.includes(l.id) && l.syncStatus !== 'SUCCESS') { l.syncStatus = 'MANUAL_REQUIRED'; l.syncError = 'Đã xuất tệp – chờ nhập CRM và nhập lại mapping.'; }
  audit(db, ctx, 'lead.export_crm', `${rows.length} lead`, 'không gồm liên hệ (PII)');
  return toCsv(rows);
}

/** Nhập lại mapping từ CRM: CSV có cột lead_code, crm_customer_id */
export function importCrmMapping(db: DB, ctx: Ctx, csvText: string) {
  const table = parseCsv(csvText);
  if (table.length < 2) throw new GateError('EMPTY', 'Cần dòng tiêu đề và dữ liệu.', 400);
  const h = table[0].map((x) => norm(x).replace(/\s+/g, '_'));
  const ci = h.indexOf('lead_code'), cj = h.indexOf('crm_customer_id');
  if (ci < 0 || cj < 0) throw new GateError('BAD_HEADER', 'Cần cột lead_code và crm_customer_id.', 400);
  let ok = 0, conflict = 0, missing = 0;
  for (const r of table.slice(1)) {
    const l = db.leads.find((x) => x.code === r[ci]?.trim());
    const crmId = r[cj]?.trim();
    if (!l || !crmId) { missing++; continue; }
    const other = db.leads.find((x) => x.crmCustomerId === crmId && x.id !== l.id && x.contactHash !== l.contactHash);
    if ((l.crmCustomerId && l.crmCustomerId !== crmId) || other) { l.syncStatus = 'CONFLICT'; l.syncError = `CRM ID ${crmId} xung đột mapping hiện có.`; conflict++; continue; }
    l.crmCustomerId = crmId; l.syncStatus = 'SUCCESS'; l.syncError = null; ok++;
  }
  audit(db, ctx, 'lead.import_mapping', 'CRM', `${ok} thành công, ${conflict} xung đột, ${missing} bỏ qua`);
  return { ok, conflict, missing };
}

// ---------------- Chăm sóc (FR-45) ----------------
export function createFollowup(db: DB, ctx: Ctx, input: { leadId: string; type: Followup['type']; dueAt: string; note: string; crmLinked?: boolean }): Followup {
  getLead(db, input.leadId);
  const f: Followup = { id: uid('fu'), leadId: input.leadId, type: input.type, dueAt: input.dueAt, status: 'OPEN', note: input.note, crmLinked: !!input.crmLinked, log: [{ at: nowIso(ctx), text: 'Tạo việc' }], createdAt: nowIso(ctx) };
  db.followups.unshift(f);
  return f;
}
export function completeFollowup(db: DB, ctx: Ctx, id: string, note: string) {
  const f = db.followups.find((x) => x.id === id);
  if (!f) throw new GateError('NOT_FOUND', 'Không tìm thấy việc.', 404);
  if (f.status === 'DONE') throw new GateError('ALREADY_DONE', 'Việc đã hoàn thành.', 409);
  f.status = 'DONE'; f.log.push({ at: nowIso(ctx), text: 'Hoàn thành' + (note ? ': ' + note : '') });
  const l = db.leads.find((x) => x.id === f.leadId);
  if (l) l.lastTouchAt = nowIso(ctx);
  audit(db, ctx, 'followup.done', f.id, '');
  return f;
}
export function rescheduleFollowup(db: DB, ctx: Ctx, id: string, dueAt: string, note: string) {
  const f = db.followups.find((x) => x.id === id);
  if (!f) throw new GateError('NOT_FOUND', 'Không tìm thấy việc.', 404);
  if (new Date(dueAt) < ctx.now) throw new GateError('PAST_TIME', 'Hẹn lại phải ở tương lai.', 400);
  f.dueAt = dueAt; f.status = 'OPEN'; f.log.push({ at: nowIso(ctx), text: 'Hẹn lại' + (note ? ': ' + note : '') });
  return f;
}
export function overdueFollowups(db: DB, now: Date) {
  return db.followups.filter((f) => f.status === 'OPEN' && new Date(f.dueAt) < now);
}

// ---------------- Trợ lý trả lời khách (FR-43) ----------------
export interface ReplyDraft { intent: string; reply: string; missingVerification: string[]; suggestedFollowup: string | null; usedFacts: string[] }
export function draftReply(db: DB, question: string, propertyId: string | null, now: Date): ReplyDraft {
  const q = norm(question.slice(0, 2000));
  const brand = db.brand;
  const missing: string[] = []; const used: string[] = [];
  let p = propertyId ? db.properties.find((x) => x.id === propertyId) ?? null : null;
  const f = p ? (currentSnapshot(db, p)?.facts ?? null) : null;
  const vs = p ? verificationStatus(db, p, now) : null;
  const parts: string[] = ['Dạ, Quí cảm ơn anh/chị đã quan tâm.'];
  let intent = 'Chung';
  if (p && p.status === 'STOPPED') {
    return { intent: 'Nhà đã dừng bán', reply: `Dạ, căn ${p.code} hiện đã ngừng giao dịch nên Quí xin phép không tư vấn tiếp căn này. Nếu anh/chị muốn, Quí gửi các căn tương tự đã xác minh ạ. – ${brand.name} ${brand.publicPhone}`, missingVerification: [], suggestedFollowup: 'Gửi căn tương tự phù hợp nhu cầu', usedFacts: [] };
  }
  if (/quy hoach|lo gioi|giai toa|tranh chap|an toan/.test(q)) {
    intent = 'Pháp lý / quy hoạch';
    const legalOk = vs?.items.find((i) => i.key === 'legal_review')?.state === 'PASS';
    if (f?.legalSummary && legalOk) { parts.push(`Về pháp lý: ${f.legalSummary} (Quí đã rà soát sơ bộ).`); used.push('legalSummary'); }
    parts.push('Riêng thông tin quy hoạch/lộ giới chi tiết, Quí cần xác minh lại với hồ sơ và cơ quan có thẩm quyền trước khi trả lời chính xác – Quí không cam kết an toàn tuyệt đối khi chưa có bằng chứng. Anh/chị cũng nên kiểm tra cùng chuyên môn trước khi giao dịch.');
    missing.push('Quy hoạch/lộ giới (chưa có bằng chứng xác minh)');
  }
  if (/gia|bao nhieu|thuong luong|bot/.test(q)) {
    intent = intent === 'Chung' ? 'Giá' : intent + ' + Giá';
    if (f?.priceVnd != null && vs?.items.find((i) => i.key === 'price')?.state === 'PASS') { parts.push(`Giá chính chủ hiện tại là ${formatTy(f.priceVnd)}, hai bên thương lượng trực tiếp, Quí không kê giá.`); used.push('priceVnd'); }
    else { parts.push('Giá căn này Quí đang xác minh lại với chủ, Quí sẽ báo anh/chị con số chính xác.'); missing.push('Giá chính chủ (chưa xác minh/hết hạn)'); }
  }
  if (/hem|duong vao|xe hoi|o to/.test(q)) {
    intent = intent === 'Chung' ? 'Hẻm / đường vào' : intent + ' + Hẻm';
    if (f?.alleyMinM != null) { parts.push(`Hẻm rộng khoảng ${f.alleyMinM.toLocaleString('vi-VN')} m ở đoạn hẹp nhất (Quí đo đoạn hẹp nhất, không đo trước cửa).`); used.push('alleyMinM'); }
    else { parts.push('Độ rộng hẻm Quí cần đo lại ở đoạn hẹp nhất rồi báo anh/chị.'); missing.push('Độ rộng hẻm'); }
  }
  if (/phong ngu|pn\b|dien tich|m2|tang|wc/.test(q)) {
    intent = intent === 'Chung' ? 'Thông số' : intent + ' + Thông số';
    if (f) {
      const s = [f.landM2 != null ? `${f.landM2} m² đất` : null, f.floors != null ? `${f.floors} tầng` : null, f.bedrooms != null ? `${f.bedrooms} PN` : null, f.bathrooms != null ? `${f.bathrooms} WC` : null].filter(Boolean);
      if (s.length) { parts.push(`Thông số: ${s.join(', ')}.`); used.push('landM2', 'floors', 'bedrooms'); }
      if (f.bedrooms == null) missing.push('Số phòng ngủ');
    }
  }
  if (/xem nha|di xem|hen|dia chi/.test(q)) {
    intent = intent === 'Chung' ? 'Hẹn xem' : intent + ' + Hẹn xem';
    parts.push('Anh/chị cho Quí xin khung giờ thuận tiện, Quí hẹn chủ nhà và gửi địa chỉ chi tiết khi chốt lịch xem ạ.');
  }
  if (/nhuoc|khuyet|van de|co sao/.test(q) && f) {
    intent = intent === 'Chung' ? 'Nhược điểm' : intent + ' + Nhược điểm';
    parts.push(f.drawbacks ? `Quí nói thật điểm cần cân nhắc: ${f.drawbacks}.` : 'Quí đang ghi nhận lại nhược điểm sau khảo sát, sẽ báo đầy đủ.');
    if (!f.drawbacks) missing.push('Nhược điểm quan trọng');
  }
  if (/tang gia|loi nhuan|dau tu|sinh loi/.test(q)) {
    intent = intent === 'Chung' ? 'Đầu tư' : intent + ' + Đầu tư';
    parts.push('Quí không cam kết tăng giá hay lợi nhuận. Quí chỉ chia sẻ thông tin thật về căn nhà và khu vực để anh/chị tự cân nhắc theo nhu cầu ở thật.');
  }
  if (intent === 'Chung') parts.push(p ? `Căn ${p.code} ở ${f?.area ?? ''}. Anh/chị cần Quí tư vấn thêm thông tin nào ạ (giá, hẻm, pháp lý, lịch xem)?` : 'Anh/chị cho Quí biết thêm khu vực, ngân sách và số phòng ngủ mong muốn để Quí lọc căn phù hợp nhé.');
  parts.push(`– ${brand.name} · ${brand.publicPhone}`);
  return { intent, reply: parts.join(' '), missingVerification: missing, suggestedFollowup: /xem nha|hen/.test(q) ? 'Tạo lịch hẹn xem' : missing.length ? 'Xác minh rồi phản hồi lại' : 'Gọi lại tư vấn trong 24h', usedFacts: used };
}

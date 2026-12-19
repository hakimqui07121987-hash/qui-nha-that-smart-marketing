import type {
  DB, Property, PublicFacts, VerificationItemKey, VerificationRecord, PropertyQuery, ImportBatch, ImportRow,
  DuplicateCase, CrmSourceRecord, StopReason,
} from './types';
import {
  GateError, Ctx, nowIso, uid, audit, outbox, norm, parsePriceVnd, parseNum, addDays, hashStr, notify, formatTy,
} from './util';

export const VERIFICATION_ITEMS: { key: VerificationItemKey; label: string; hint: string }[] = [
  { key: 'owner_consent', label: 'Chủ nhà chấp thuận quảng bá', hint: 'Có xác nhận của chủ (lưu riêng tư)' },
  { key: 'price', label: 'Giá chính chủ đã xác nhận', hint: 'Giá chào đúng giá chủ đưa, không kê giá' },
  { key: 'availability', label: 'Còn bán (chưa cọc/bán)', hint: 'Hỏi lại chủ trong thời hạn xác minh' },
  { key: 'survey', label: 'Đã khảo sát thực tế', hint: 'Đo hẻm ở đoạn hẹp nhất' },
  { key: 'real_photos', label: 'Ảnh/video thực tế đúng căn', hint: 'Không dùng ảnh mạng, ảnh nhà khác' },
  { key: 'legal_review', label: 'Đã rà soát giấy tờ (sơ bộ)', hint: 'Không thay thế kiểm tra pháp lý chuyên môn' },
  { key: 'drawbacks', label: 'Đã ghi nhận nhược điểm quan trọng', hint: 'Hẻm cụt, lộ giới, cần sửa... phải nói rõ' },
];

export const AREAS = ['Tam Bình', 'Tam Phú', 'Bình Chiểu', 'Hiệp Bình Phước', 'Hiệp Bình Chánh', 'Hiệp Bình', 'Linh Đông', 'Linh Tây', 'Linh Chiểu', 'Linh Xuân', 'Trường Thọ', 'Bình Thạnh', 'Gò Vấp'];
export const PROPERTY_TYPES = ['Nhà phố hẻm', 'Nhà hẻm xe hơi', 'Nhà mặt tiền', 'Nhà dòng tiền', 'Đất thổ cư'];
export const SEGMENT = { min: 3_800_000_000, max: 6_500_000_000 };

export function getProperty(db: DB, id: string): Property {
  const p = db.properties.find((x) => x.id === id || x.code === id);
  if (!p) throw new GateError('NOT_FOUND', 'Không tìm thấy nhà.', 404);
  return p;
}

export function publicFacts(p: Property): PublicFacts {
  return {
    code: p.code, title: p.title, area: p.area, propertyType: p.propertyType, priceVnd: p.priceVnd, landM2: p.landM2,
    floorM2: p.floorM2, bedrooms: p.bedrooms, bathrooms: p.bathrooms, floors: p.floors, alleyMinM: p.alleyMinM,
    condition: p.condition, drawbacks: p.drawbacks, legalSummary: p.legalSummary, publicLocation: p.publicLocation,
  };
}

export function currentSnapshot(db: DB, p: Property) {
  return db.snapshots.find((s) => s.propertyId === p.id && s.revision === p.revision);
}

export function snapshotAt(db: DB, propertyId: string, revision: number | null) {
  return db.snapshots.find((s) => s.propertyId === propertyId && s.revision === revision);
}

function writeSnapshot(db: DB, ctx: Ctx, p: Property) {
  db.snapshots.push({ id: uid('snap'), propertyId: p.id, revision: p.revision, facts: publicFacts(p), createdAt: nowIso(ctx) });
}

// ---------------- Tạo nhà ----------------
export interface NewPropertyInput extends Partial<PublicFacts> {
  crmPropertyId?: string | null;
  code?: string;
  tags?: string[];
  source?: Property['source'];
  status?: Property['status'];
  exactAddress?: string;
  ownerRef?: string;
  internalNote?: string;
}

export function createProperty(db: DB, ctx: Ctx, input: NewPropertyInput, opts: { skipDuplicateCheck?: boolean } = {}): { property: Property; duplicateCases: DuplicateCase[] } {
  if (input.crmPropertyId) {
    const ex = db.properties.find((p) => p.crmPropertyId === input.crmPropertyId && p.status !== 'ARCHIVED');
    if (ex) throw new GateError('DUPLICATE_CRM_ID', `CRM ID ${input.crmPropertyId} đã tồn tại (${ex.code}). Dùng cập nhật/upsert thay vì tạo mới.`, 409, { propertyCode: ex.code });
  }
  let code = (input.code ?? '').trim().toUpperCase();
  if (code) {
    const ex = db.properties.find((p) => p.code === code && p.status !== 'ARCHIVED');
    if (ex) throw new GateError('DUPLICATE_CODE', `Mã ${code} đã tồn tại.`, 409);
  } else {
    let n = db.counters['QNT'] ?? db.properties.length;
    do { n++; code = `QNT-${String(n).padStart(3, '0')}`; } while (db.properties.some((p) => p.code === code));
    db.counters['QNT'] = n;
  }
  const t = nowIso(ctx);
  const p: Property = {
    id: uid('prop'), workspaceId: db.workspace.id, crmPropertyId: input.crmPropertyId ?? null, code,
    title: input.title?.trim() || `Nhà ${input.propertyType ?? 'phố'} ${input.area ?? ''}`.trim(),
    area: input.area ?? '', propertyType: input.propertyType ?? 'Nhà phố hẻm', priceVnd: input.priceVnd ?? null,
    landM2: input.landM2 ?? null, floorM2: input.floorM2 ?? null, bedrooms: input.bedrooms ?? null, bathrooms: input.bathrooms ?? null,
    floors: input.floors ?? null, alleyMinM: input.alleyMinM ?? null, condition: input.condition ?? '', drawbacks: input.drawbacks ?? '',
    legalSummary: input.legalSummary ?? '', publicLocation: input.publicLocation ?? (input.area ? `${input.area}, TP. Thủ Đức` : ''),
    tags: input.tags ?? [], status: input.status ?? 'STAGING', crmRevision: 1, revision: 1, source: input.source ?? 'MANUAL',
    priceHistory: [{ revision: 1, priceVnd: input.priceVnd ?? null, at: t, verified: false }], coverAssetId: null, createdAt: t, updatedAt: t,
  };
  db.properties.push(p);
  db.privates.push({ propertyId: p.id, exactAddress: input.exactAddress ?? '', ownerRef: input.ownerRef ?? '', internalNote: input.internalNote ?? '', internalPriceVnd: null });
  writeSnapshot(db, ctx, p);
  audit(db, ctx, 'property.create', p.code, `nguồn ${p.source}`);
  const duplicateCases = opts.skipDuplicateCheck ? [] : detectDuplicates(db, ctx, p);
  return { property: p, duplicateCases };
}

// ---------------- Xác minh (FR-06) ----------------
export type ItemState = 'PASS' | 'PENDING' | 'FAIL' | 'EXPIRED' | 'MISSING' | 'INVALIDATED';
export function verificationStatus(db: DB, p: Property, now: Date) {
  const items = VERIFICATION_ITEMS.map((it) => {
    const recs = db.verifications.filter((v) => v.propertyId === p.id && v.itemKey === it.key).sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));
    const rec = recs[0] ?? null;
    let state: ItemState = 'MISSING';
    if (rec) {
      if (rec.invalidatedAt) state = 'INVALIDATED';
      else if (rec.result === 'FAIL') state = 'FAIL';
      else if (rec.result === 'PENDING') state = 'PENDING';
      else if (new Date(rec.expiresAt) <= now) state = 'EXPIRED';
      else state = 'PASS';
    }
    return { ...it, record: rec, state };
  });
  const blockingReasons: string[] = [];
  for (const it of items) {
    if (it.state === 'MISSING') blockingReasons.push(`Thiếu xác minh: ${it.label}`);
    if (it.state === 'PENDING') blockingReasons.push(`Đang chờ: ${it.label}`);
    if (it.state === 'FAIL') blockingReasons.push(`Không đạt${it.record?.severity === 'CRITICAL' ? ' (nghiêm trọng)' : ''}: ${it.label}`);
    if (it.state === 'EXPIRED') blockingReasons.push(`Quá hạn xác minh: ${it.label}`);
    if (it.state === 'INVALIDATED') blockingReasons.push(`Mất hiệu lực (${it.record?.invalidatedReason ?? 'dữ liệu đổi'}): ${it.label}`);
  }
  if (p.status === 'STOPPED') blockingReasons.unshift(`Nhà đã dừng quảng bá (${stopLabel(p.stopReason)})`);
  if (p.priceVnd === null) blockingReasons.push('Chưa có giá chính chủ');
  return { items, eligible: blockingReasons.length === 0, blockingReasons };
}

export function stopLabel(r?: StopReason) {
  return r === 'DEPOSITED' ? 'đã cọc' : r === 'SOLD' ? 'đã bán' : 'ngừng bán';
}

export function recomputeStatus(db: DB, p: Property, now: Date) {
  if (p.status === 'STOPPED' || p.status === 'ARCHIVED') return;
  const vs = verificationStatus(db, p, now);
  const hasAny = db.verifications.some((v) => v.propertyId === p.id);
  if (vs.eligible) p.status = 'VERIFIED';
  else if (vs.items.some((i) => i.state === 'EXPIRED' || i.state === 'INVALIDATED')) p.status = 'STALE';
  else if (hasAny) p.status = 'PENDING_VERIFICATION';
  else if (p.status === 'VERIFIED') p.status = 'PENDING_VERIFICATION';
}

export interface VerificationInput { key: VerificationItemKey; result: 'PASS' | 'PENDING' | 'FAIL'; evidenceRef?: string; expiresAt?: string; note?: string; severity?: 'NORMAL' | 'CRITICAL' }
export function submitVerification(db: DB, ctx: Ctx, propertyId: string, items: VerificationInput[], confirm: boolean) {
  if (!confirm) throw new GateError('CONFIRM_REQUIRED', 'Cần xác nhận trước khi lưu bản xác minh.', 400);
  const p = getProperty(db, propertyId);
  if (p.status === 'STOPPED') throw new GateError('PROPERTY_STOPPED', 'Nhà đã dừng quảng bá, không xác minh để đăng.', 422);
  const t = nowIso(ctx);
  for (const it of items) {
    if (it.result === 'PASS' && it.key !== 'drawbacks' && !it.evidenceRef?.trim()) {
      throw new GateError('EVIDENCE_REQUIRED', `Mục "${VERIFICATION_ITEMS.find((x) => x.key === it.key)?.label}" cần tham chiếu bằng chứng riêng tư.`, 400);
    }
    const rec: VerificationRecord = {
      id: uid('ver'), propertyId: p.id, revision: p.revision, itemKey: it.key, result: it.result, severity: it.severity ?? 'NORMAL',
      evidenceRef: it.evidenceRef?.trim() ?? '', verifiedBy: db.user.name, verifiedAt: t,
      expiresAt: it.expiresAt ?? addDays(t, db.brand.verificationDays), note: it.note ?? '', invalidatedAt: null,
    };
    db.verifications.push(rec);
    if (it.key === 'price' && it.result === 'PASS') {
      const h = p.priceHistory.find((x) => x.revision === p.revision);
      if (h) h.verified = true;
    }
  }
  recomputeStatus(db, p, ctx.now);
  p.updatedAt = t;
  audit(db, ctx, 'verification.submit', p.code, items.map((i) => `${i.key}=${i.result}`).join(', '));
  return verificationStatus(db, p, ctx.now);
}

// ---------------- Thay đổi dữ liệu nhà (FR-01, FR-37) ----------------
const FACT_KEYS: (keyof PublicFacts)[] = ['title', 'area', 'propertyType', 'priceVnd', 'landM2', 'floorM2', 'bedrooms', 'bathrooms', 'floors', 'alleyMinM', 'condition', 'drawbacks', 'legalSummary', 'publicLocation'];
export const FACT_LABELS: Record<string, string> = {
  code: 'Mã', title: 'Tiêu đề', area: 'Khu vực', propertyType: 'Loại nhà', priceVnd: 'Giá', landM2: 'Diện tích đất', floorM2: 'Diện tích sàn',
  bedrooms: 'Phòng ngủ', bathrooms: 'WC', floors: 'Số tầng', alleyMinM: 'Hẻm (đoạn hẹp nhất)', condition: 'Hiện trạng', drawbacks: 'Nhược điểm',
  legalSummary: 'Pháp lý (tóm tắt)', publicLocation: 'Vị trí công khai',
};

export interface ChangeResult { changedFields: string[]; duplicate?: boolean; ignored?: boolean; newRevision?: number; tasksCreated: number }

export function applyPropertyChange(
  db: DB, ctx: Ctx, propertyId: string, changes: Partial<PublicFacts>,
  opts: { source: 'CRM' | 'MANUAL' | 'IMPORT' | 'EVENT'; eventId?: string; newRevision?: number; reason?: string } = { source: 'MANUAL' },
): ChangeResult {
  if (opts.eventId) {
    if (db.processedEvents.includes(opts.eventId)) return { changedFields: [], duplicate: true, tasksCreated: 0 };
  }
  const p = getProperty(db, propertyId);
  if (opts.newRevision !== undefined && opts.newRevision <= p.revision) {
    if (opts.eventId) db.processedEvents.push(opts.eventId);
    audit(db, ctx, 'property.change.ignored', p.code, `revision cũ r${opts.newRevision} ≤ r${p.revision}`);
    return { changedFields: [], ignored: true, tasksCreated: 0 };
  }
  const changed: string[] = [];
  for (const k of FACT_KEYS) {
    if (k in changes && (changes as any)[k] !== undefined && (changes as any)[k] !== (p as any)[k]) changed.push(k);
  }
  if (opts.eventId) db.processedEvents.push(opts.eventId);
  if (!changed.length) return { changedFields: [], tasksCreated: 0 };
  const oldPrice = p.priceVnd;
  for (const k of changed) (p as any)[k] = (changes as any)[k];
  p.revision = opts.newRevision ?? p.revision + 1;
  if (opts.source === 'CRM') p.crmRevision = p.revision;
  p.updatedAt = nowIso(ctx);
  if (changed.includes('priceVnd')) p.priceHistory.push({ revision: p.revision, priceVnd: p.priceVnd, at: nowIso(ctx), verified: false });
  writeSnapshot(db, ctx, p);
  // mất hiệu lực xác minh liên quan
  const invalidate = (key: VerificationItemKey, reason: string) => {
    for (const v of db.verifications) if (v.propertyId === p.id && v.itemKey === key && !v.invalidatedAt) { v.invalidatedAt = nowIso(ctx); v.invalidatedReason = reason; }
  };
  if (changed.includes('priceVnd')) invalidate('price', `giá đổi ${formatTy(oldPrice)} → ${formatTy(p.priceVnd)}`);
  if (changed.includes('drawbacks') || changed.includes('condition')) invalidate('drawbacks', 'hiện trạng/nhược điểm đổi');
  if (changed.includes('legalSummary')) invalidate('legal_review', 'pháp lý đổi');
  const tasksCreated = markDependentsStale(db, ctx, p, `Dữ liệu nhà đổi (${changed.map((c) => FACT_LABELS[c] ?? c).join(', ')}) r${p.revision}`, changed.includes('priceVnd'));
  recomputeStatus(db, p, ctx.now);
  audit(db, ctx, 'property.change', p.code, `${opts.source}: ${changed.join(', ')} → r${p.revision}${opts.reason ? ' · ' + opts.reason : ''}`);
  outbox(db, ctx, 'property.changed', p.id, p.revision, { changedFields: changed, source: opts.source });
  return { changedFields: changed, newRevision: p.revision, tasksCreated };
}

export function addTask(db: DB, ctx: Ctx, t: Omit<import('./types').Task, 'id' | 'status' | 'createdAt' | 'resolutionEvidence'>): boolean {
  if (db.tasks.some((x) => x.dedupeKey === t.dedupeKey)) return false;
  db.tasks.unshift({ ...t, id: uid('task'), status: 'OPEN', createdAt: nowIso(ctx), resolutionEvidence: null });
  return true;
}

/** Đánh dấu cũ: bản nháp, approval, job chưa gửi, ảnh overlay giá, bài đã đăng. Trả số task tạo mới. */
export function markDependentsStale(db: DB, ctx: Ctx, p: Property, reason: string, priceChanged: boolean): number {
  let tasks = 0;
  const contentIds = new Set(db.contents.filter((c) => c.propertyId === p.id).map((c) => c.id));
  const staleVersionIds = new Set<string>();
  for (const v of db.versions) {
    if (!contentIds.has(v.contentId) || v.snapshotRevision === p.revision) continue;
    if (v.status === 'APPROVED') { v.status = 'SUPERSEDED'; v.stale = true; staleVersionIds.add(v.id); }
    else if (v.status === 'DRAFT' || v.status === 'REVIEW_PENDING') { v.stale = true; if (v.status === 'REVIEW_PENDING') v.status = 'DRAFT'; staleVersionIds.add(v.id); }
  }
  for (const a of db.approvals) if (a.status === 'ACTIVE' && staleVersionIds.has(a.contentVersionId)) { a.status = 'REVOKED'; a.revokedReason = 'PROPERTY_STALE'; }
  for (const j of db.jobs) {
    if (j.propertyId !== p.id) continue;
    if (['PLANNED', 'READY', 'QUEUED', 'MANUAL_PENDING'].includes(j.state)) {
      j.state = 'HOLD'; j.holdReason = `PROPERTY_STALE: ${reason}`; j.updatedAt = nowIso(ctx);
    } else if (j.state === 'RUNNING') {
      if (addTask(db, ctx, { entityType: 'job', entityId: j.id, type: 'RECONCILE', title: `Job ${j.code} đang gửi khi dữ liệu nhà đổi – cần đối soát`, priority: 'HIGH', dueAt: nowIso(ctx), dedupeKey: `RECONCILE:${j.id}:r${p.revision}` })) tasks++;
    }
  }
  for (const a of db.assets) {
    if (a.propertyId === p.id && a.snapshotRevision !== null && a.snapshotRevision < p.revision && a.status !== 'STALE' && a.status !== 'REJECTED') {
      a.status = 'STALE';
    }
  }
  for (const post of db.posts) {
    if (post.propertyId !== p.id) continue;
    if (['ACTIVE', 'UPDATED', 'PENDING_EVIDENCE'].includes(post.status)) {
      post.status = 'NEEDS_UPDATE';
      post.events.push({ at: nowIso(ctx), type: 'NEEDS_UPDATE', detail: reason, actor: 'system' });
      if (addTask(db, ctx, { entityType: 'post', entityId: post.id, type: 'PRICE_CHANGE', title: `${priceChanged ? 'Giá' : 'Dữ liệu'} ${p.code} đổi – sửa/gỡ bài ${post.code}`, priority: 'HIGH', dueAt: addDays(nowIso(ctx), 1), dedupeKey: `PRICE_CHANGE:${post.id}:r${p.revision}` })) tasks++;
    }
  }
  if (tasks) notify(db, ctx, `${p.code}: ${reason}. ${tasks} việc cần xử lý.`, '/marketing/tasks/property-changes');
  return tasks;
}

// ---------------- Dừng quảng bá (FR-39) ----------------
export function stopMarketing(db: DB, ctx: Ctx, propertyId: string, reason: StopReason, note: string, confirm: boolean) {
  if (!confirm) throw new GateError('CONFIRM_REQUIRED', 'Cần xác nhận dừng quảng bá.', 400);
  const p = getProperty(db, propertyId);
  if (p.status === 'STOPPED') throw new GateError('ALREADY_STOPPED', 'Nhà đã dừng quảng bá trước đó.', 409);
  p.status = 'STOPPED'; p.stopReason = reason; p.revision += 1; p.updatedAt = nowIso(ctx);
  writeSnapshot(db, ctx, p);
  let cancelled = 0, removalTasks = 0, reconcile = 0;
  for (const j of db.jobs) {
    if (j.propertyId !== p.id) continue;
    if (['PLANNED', 'READY', 'QUEUED', 'HOLD', 'MANUAL_PENDING'].includes(j.state)) {
      j.state = 'CANCELLED'; j.cancelReason = `Nhà ${stopLabel(reason)}`; j.updatedAt = nowIso(ctx); cancelled++;
    } else if (j.state === 'RUNNING' || j.state === 'UNKNOWN') {
      if (addTask(db, ctx, { entityType: 'job', entityId: j.id, type: 'RECONCILE', title: `Job ${j.code} đang gửi/không rõ khi nhà ${stopLabel(reason)} – đối soát`, priority: 'HIGH', dueAt: nowIso(ctx), dedupeKey: `RECONCILE:${j.id}:stop` })) reconcile++;
    }
  }
  const contentIds = new Set(db.contents.filter((c) => c.propertyId === p.id).map((c) => c.id));
  for (const c of db.contents) if (contentIds.has(c.id)) c.locked = true;
  const versionIds = new Set<string>();
  for (const v of db.versions) {
    if (!contentIds.has(v.contentId)) continue;
    if (v.status === 'APPROVED') { v.status = 'SUPERSEDED'; versionIds.add(v.id); }
    else if (v.status === 'DRAFT' || v.status === 'REVIEW_PENDING') { v.status = 'ARCHIVED'; versionIds.add(v.id); }
  }
  for (const a of db.approvals) if (a.status === 'ACTIVE' && versionIds.has(a.contentVersionId)) { a.status = 'REVOKED'; a.revokedReason = 'PROPERTY_STOPPED'; }
  for (const post of db.posts) {
    if (post.propertyId !== p.id) continue;
    if (['ACTIVE', 'NEEDS_UPDATE', 'UPDATED', 'PENDING_EVIDENCE', 'UNKNOWN'].includes(post.status)) {
      post.status = 'NEEDS_REMOVAL';
      post.events.push({ at: nowIso(ctx), type: 'NEEDS_REMOVAL', detail: `Nhà ${stopLabel(reason)}${note ? ': ' + note : ''}`, actor: db.user.name });
      if (addTask(db, ctx, { entityType: 'post', entityId: post.id, type: 'STOP', title: `Gỡ/đính chính bài ${post.code} (${p.code} ${stopLabel(reason)})`, priority: 'HIGH', dueAt: addDays(nowIso(ctx), 1), dedupeKey: `STOP:${post.id}` })) removalTasks++;
    }
  }
  audit(db, ctx, 'property.stop', p.code, `${reason}: hủy ${cancelled} job, ${removalTasks} task gỡ bài`);
  outbox(db, ctx, 'property.stopped', p.id, p.revision, { reason });
  notify(db, ctx, `${p.code} ${stopLabel(reason)}: hủy ${cancelled} lịch, ${removalTasks} bài cần gỡ/đính chính.`, '/marketing/tasks/property-changes');
  return { cancelled, removalTasks, reconcile };
}

// ---------------- Hết hạn xác minh (FR-38) ----------------
export function runExpiryCheck(db: DB, ctx: Ctx) {
  let created = 0, held = 0;
  for (const p of db.properties) {
    if (p.status === 'STOPPED' || p.status === 'ARCHIVED') continue;
    const vs = verificationStatus(db, p, ctx.now);
    const expired = vs.items.filter((i) => i.state === 'EXPIRED');
    for (const it of expired) {
      if (addTask(db, ctx, { entityType: 'property', entityId: p.id, type: 'EXPIRED', title: `Tái xác minh ${p.code}: ${it.label}`, priority: 'HIGH', dueAt: nowIso(ctx), dedupeKey: `EXPIRED:${p.id}:${it.key}:${it.record?.id}` })) created++;
    }
    if (!vs.eligible) {
      for (const j of db.jobs) {
        if (j.propertyId === p.id && ['PLANNED', 'READY', 'QUEUED', 'MANUAL_PENDING'].includes(j.state)) {
          j.state = 'HOLD'; j.holdReason = 'VERIFICATION_INVALID: ' + vs.blockingReasons[0]; j.updatedAt = nowIso(ctx); held++;
        }
      }
    }
    recomputeStatus(db, p, ctx.now);
  }
  if (created) notify(db, ctx, `${created} mục xác minh đã hết hạn – cần tái xác minh.`, '/marketing/tasks/property-changes');
  return { created, held };
}

// ---------------- Lọc nhà (FR-04) ----------------
export function queryProperties(db: DB, q: PropertyQuery) {
  const text = q.text ? norm(q.text) : '';
  const base = db.properties.filter((p) => {
    if (p.status === 'ARCHIVED' && q.status !== 'ARCHIVED') return false;
    if (text) {
      const hay = norm([p.code, p.title, p.area, p.publicLocation, p.propertyType, p.tags.join(' '), p.crmPropertyId ?? ''].join(' '));
      if (!text.split(' ').every((w) => hay.includes(w))) return false;
    }
    if (q.areas?.length && !q.areas.some((a) => norm(p.area).includes(norm(a)))) return false;
    if (q.types?.length && !q.types.includes(p.propertyType)) return false;
    if (q.status && p.status !== q.status) return false;
    if (q.tag && !p.tags.map(norm).includes(norm(q.tag))) return false;
    if (q.alleyMin != null && (p.alleyMinM === null || p.alleyMinM < q.alleyMin)) return false;
    if (q.landMin != null && (p.landM2 === null || p.landM2 < q.landMin)) return false;
    return true;
  });
  const hasPrice = q.priceMin != null || q.priceMax != null;
  const matches = base.filter((p) => {
    if (!hasPrice) return true;
    if (p.priceVnd === null) return false;
    if (q.priceMin != null && p.priceVnd < q.priceMin) return false;
    if (q.priceMax != null && p.priceVnd > q.priceMax) return false;
    return true;
  });
  const unknownPrice = hasPrice ? base.filter((p) => p.priceVnd === null) : [];
  return { matches, unknownPrice };
}

// ---------------- Chấm điểm ưu tiên (FR-07) ----------------
export interface PriorityCriterion { key: string; label: string; score: number | null; max: number; explain: string }
export function computePriority(db: DB, now: Date) {
  const w = db.brand.priorityWeights;
  const ranked: { property: Property; total: number; criteria: PriorityCriterion[]; missing: string[] }[] = [];
  const excluded: { property: Property; reasons: string[] }[] = [];
  for (const p of db.properties) {
    if (p.status === 'ARCHIVED' || p.mergedInto) continue;
    const vs = verificationStatus(db, p, now);
    if (!vs.eligible) { excluded.push({ property: p, reasons: vs.blockingReasons.slice(0, 3) }); continue; }
    const criteria: PriorityCriterion[] = [];
    // phân khúc
    if (p.priceVnd === null) criteria.push({ key: 'segment', label: 'Giá trong phân khúc lõi', score: null, max: w.segment, explain: 'Thiếu giá' });
    else {
      const inSeg = p.priceVnd >= SEGMENT.min && p.priceVnd <= SEGMENT.max;
      criteria.push({ key: 'segment', label: 'Giá trong phân khúc lõi', score: inSeg ? w.segment : 0, max: w.segment, explain: inSeg ? `${formatTy(p.priceVnd)} trong 3,8–6,5 tỷ` : `${formatTy(p.priceVnd)} ngoài phân khúc lõi` });
    }
    // độ mới xác minh
    const passed = vs.items.map((i) => i.record?.verifiedAt).filter(Boolean) as string[];
    const latest = passed.sort().at(-1);
    if (!latest) criteria.push({ key: 'freshness', label: 'Mới xác minh', score: null, max: w.freshness, explain: 'Thiếu ngày xác minh' });
    else {
      const days = (now.getTime() - new Date(latest).getTime()) / 86400000;
      const s = Math.max(0, Math.round(w.freshness * (1 - Math.min(days, 30) / 30)));
      criteria.push({ key: 'freshness', label: 'Mới xác minh', score: s, max: w.freshness, explain: `Xác minh gần nhất ${Math.round(days)} ngày trước` });
    }
    // nhu cầu phù hợp
    const fit = db.leads.filter((l) => l.budgetVnd !== null && p.priceVnd !== null && l.budgetVnd >= p.priceVnd * 0.9 && (!l.areaWanted || norm(p.area).includes(norm(l.areaWanted)) || norm(l.areaWanted).includes(norm(p.area))) && !['CLOSED', 'LOST'].includes(l.stage));
    const demandLeads = db.leads.filter((l) => l.budgetVnd !== null);
    if (!demandLeads.length) criteria.push({ key: 'demand', label: 'Phù hợp nhu cầu khách', score: null, max: w.demand, explain: 'Chưa có dữ liệu nhu cầu khách' });
    else criteria.push({ key: 'demand', label: 'Phù hợp nhu cầu khách', score: Math.min(w.demand, fit.length * Math.ceil(w.demand / 2)), max: w.demand, explain: `${fit.length} khách có ngân sách/khu vực phù hợp` });
    // ảnh đủ
    const photos = db.assets.filter((a) => a.propertyId === p.id && a.type === 'IMAGE' && a.status === 'APPROVED' && !a.parentId).length;
    criteria.push({ key: 'photos', label: 'Ảnh thực đã duyệt', score: Math.round(w.photos * Math.min(photos, 5) / 5), max: w.photos, explain: `${photos}/5 ảnh gốc đã duyệt` });
    // sẵn sàng
    const approved = db.versions.some((v) => v.status === 'APPROVED' && db.contents.find((c) => c.id === v.contentId)?.propertyId === p.id);
    criteria.push({ key: 'readiness', label: 'Mức độ sẵn sàng', score: approved ? w.readiness : Math.round(w.readiness / 2), max: w.readiness, explain: approved ? 'Đã có bài được duyệt' : 'Đủ cổng xác minh, chưa có bài duyệt' });
    const total = criteria.reduce((s, c) => s + (c.score ?? 0), 0);
    ranked.push({ property: p, total, criteria, missing: criteria.filter((c) => c.score === null).map((c) => c.label) });
  }
  ranked.sort((a, b) => b.total - a.total || b.property.updatedAt.localeCompare(a.property.updatedAt));
  return { ranked, excluded };
}

// ---------------- Trùng nhà (FR-05) ----------------
export function similarity(a: Property, b: Property, db: DB): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  if (a.crmPropertyId && a.crmPropertyId === b.crmPropertyId) { score += 100; reasons.push('Cùng CRM ID'); }
  if (a.area && norm(a.area) === norm(b.area)) { score += 20; reasons.push('Cùng khu vực'); }
  if (a.landM2 !== null && b.landM2 !== null && Math.abs(a.landM2 - b.landM2) <= 2) { score += 30; reasons.push(`Diện tích gần bằng (${a.landM2} / ${b.landM2} m²)`); }
  if (a.priceVnd !== null && b.priceVnd !== null && Math.abs(a.priceVnd - b.priceVnd) / Math.max(a.priceVnd, b.priceVnd) <= 0.05) { score += 25; reasons.push(`Giá chênh ≤5% (${formatTy(a.priceVnd)} / ${formatTy(b.priceVnd)})`); }
  if (a.alleyMinM !== null && a.alleyMinM === b.alleyMinM) { score += 5; reasons.push('Cùng độ rộng hẻm'); }
  const ha = new Set(db.assets.filter((x) => x.propertyId === a.id).map((x) => x.sha256));
  if (db.assets.some((x) => x.propertyId === b.id && ha.has(x.sha256))) { score += 40; reasons.push('Có ảnh trùng hash'); }
  const pa = db.privates.find((x) => x.propertyId === a.id)?.exactAddress, pb = db.privates.find((x) => x.propertyId === b.id)?.exactAddress;
  if (pa && pb && norm(pa) === norm(pb)) { score += 50; reasons.push('Trùng vị trí nội bộ'); }
  return { score, reasons };
}

export function detectDuplicates(db: DB, ctx: Ctx, p: Property): DuplicateCase[] {
  const out: DuplicateCase[] = [];
  for (const o of db.properties) {
    if (o.id === p.id || o.status === 'ARCHIVED' || o.mergedInto) continue;
    const { score, reasons } = similarity(p, o, db);
    if (score >= 70) {
      const exists = db.duplicates.some((d) => (d.candidateA === o.id && d.candidateB === p.id) || (d.candidateA === p.id && d.candidateB === o.id));
      if (exists) continue;
      const dc: DuplicateCase = { id: uid('dup'), candidateA: o.id, candidateB: p.id, score, reasons, decision: 'PENDING', createdAt: nowIso(ctx) };
      db.duplicates.unshift(dc);
      out.push(dc);
    }
  }
  if (out.length) notify(db, ctx, `${p.code}: phát hiện ${out.length} ứng viên trùng cần duyệt thủ công.`, '/marketing/duplicates');
  return out;
}

export function resolveDuplicate(db: DB, ctx: Ctx, caseId: string, decision: 'MERGED' | 'NOT_DUPLICATE', keepId?: string) {
  const dc = db.duplicates.find((d) => d.id === caseId);
  if (!dc) throw new GateError('NOT_FOUND', 'Không tìm thấy hồ sơ trùng.', 404);
  if (dc.decision !== 'PENDING') throw new GateError('ALREADY_DECIDED', 'Hồ sơ trùng đã được xử lý.', 409);
  dc.decision = decision; dc.decidedAt = nowIso(ctx);
  if (decision === 'MERGED') {
    const keep = getProperty(db, keepId ?? dc.candidateA);
    const drop = getProperty(db, keep.id === dc.candidateA ? dc.candidateB : dc.candidateA);
    // giữ liên kết bài đăng/nội dung/ảnh/lead
    for (const x of db.contents) if (x.propertyId === drop.id) x.propertyId = keep.id;
    for (const x of db.posts) if (x.propertyId === drop.id) x.propertyId = keep.id;
    for (const x of db.jobs) if (x.propertyId === drop.id) x.propertyId = keep.id;
    for (const x of db.assets) if (x.propertyId === drop.id) x.propertyId = keep.id;
    for (const x of db.leads) if (x.propertyId === drop.id) x.propertyId = keep.id;
    drop.mergedInto = keep.id; drop.status = 'ARCHIVED'; drop.updatedAt = nowIso(ctx);
    audit(db, ctx, 'duplicate.merge', `${drop.code}→${keep.code}`, dc.reasons.join('; '));
  } else {
    audit(db, ctx, 'duplicate.not_duplicate', dc.id, dc.reasons.join('; '));
  }
  return dc;
}

// ---------------- Nhập tin nguồn (FR-02) ----------------
export const IMPORT_FIELDS: { key: string; label: string; hints: string[] }[] = [
  { key: 'code', label: 'Mã nhà', hints: ['ma', 'ma nha', 'code', 'ma can'] },
  { key: 'crmPropertyId', label: 'CRM ID', hints: ['crm', 'crm id', 'crm_id', 'property_id'] },
  { key: 'title', label: 'Tiêu đề', hints: ['tieu de', 'title', 'ten'] },
  { key: 'area', label: 'Khu vực', hints: ['khu vuc', 'phuong', 'area', 'dia ban'] },
  { key: 'propertyType', label: 'Loại nhà', hints: ['loai', 'loai nha', 'type'] },
  { key: 'price', label: 'Giá', hints: ['gia', 'price', 'gia ban', 'gia chao'] },
  { key: 'landM2', label: 'Diện tích (m²)', hints: ['dien tich', 'dt', 'm2', 'area_m2', 'dien tich dat'] },
  { key: 'bedrooms', label: 'Phòng ngủ', hints: ['pn', 'phong ngu', 'bedrooms'] },
  { key: 'floors', label: 'Số tầng', hints: ['tang', 'so tang', 'floors'] },
  { key: 'alleyMinM', label: 'Hẻm (m)', hints: ['hem', 'hem (m)', 'alley', 'do rong hem'] },
  { key: 'condition', label: 'Tình trạng', hints: ['tinh trang', 'hien trang', 'condition', 'status'] },
  { key: 'source', label: 'Nguồn', hints: ['nguon', 'source'] },
  { key: 'drawbacks', label: 'Nhược điểm', hints: ['nhuoc diem', 'khuyet diem', 'drawbacks'] },
  { key: 'legalSummary', label: 'Pháp lý', hints: ['phap ly', 'legal', 'so'] },
];

export function guessMapping(headers: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  headers.forEach((h) => {
    const n = norm(h);
    const f = IMPORT_FIELDS.find((f) => f.hints.includes(n)) ?? IMPORT_FIELDS.find((f) => f.hints.some((x) => x.length > 2 && n.includes(x)));
    if (f && !Object.values(map).includes(f.key)) map[h] = f.key;
  });
  return map;
}

function normalizeRow(raw: Record<string, string>, mapping: Record<string, string>, rowNumber: number): ImportRow {
  const get = (key: string) => {
    const h = Object.keys(mapping).find((x) => mapping[x] === key);
    return h ? (raw[h] ?? '').trim() : '';
  };
  const errors: string[] = [];
  const priceRaw = get('price');
  const price = priceRaw ? parsePriceVnd(priceRaw) : null;
  if (priceRaw && price === null) errors.push(`Giá không hợp lệ: "${priceRaw}" (cần dạng 4,85 tỷ / 4850 triệu / 4.850.000.000)`);
  const landRaw = get('landM2');
  const land = landRaw ? parseNum(landRaw) : null;
  if (landRaw && (land === null || land <= 0)) errors.push(`Diện tích không hợp lệ: "${landRaw}"`);
  const area = get('area');
  if (!area) errors.push('Thiếu khu vực');
  const intOrNull = (k: string, label: string) => {
    const r = get(k);
    if (!r) return null;
    const v = parseNum(r);
    if (v === null || v < 0 || !Number.isInteger(v)) { errors.push(`${label} không hợp lệ: "${r}"`); return null; }
    return v;
  };
  const bedrooms = intOrNull('bedrooms', 'Số phòng ngủ');
  const floors = intOrNull('floors', 'Số tầng');
  const alleyRaw = get('alleyMinM');
  const alley = alleyRaw ? parseNum(alleyRaw) : null;
  if (alleyRaw && alley === null) errors.push(`Độ rộng hẻm không hợp lệ: "${alleyRaw}"`);
  const normalized: Partial<Property> = {
    code: get('code').toUpperCase() || undefined, crmPropertyId: get('crmPropertyId') || null, title: get('title') || undefined,
    area, propertyType: get('propertyType') || 'Nhà phố hẻm', priceVnd: price, landM2: land, bedrooms, floors, alleyMinM: alley,
    condition: get('condition'), drawbacks: get('drawbacks'), legalSummary: get('legalSummary'),
    tags: get('source') ? [`nguồn:${get('source')}`] : [],
  };
  return { rowNumber, raw, normalized: errors.length ? null : normalized, errors };
}

export function previewImport(db: DB, ctx: Ctx, input: { sourceType: ImportBatch['sourceType']; filename: string; table: string[][]; mapping?: Record<string, string> }): ImportBatch {
  if (input.table.length < 2) throw new GateError('EMPTY_IMPORT', 'Tệp cần có dòng tiêu đề và ít nhất 1 dòng dữ liệu.', 400);
  if (input.table.length > 5001) throw new GateError('IMPORT_TOO_LARGE', 'Tối đa 5.000 dòng mỗi lần nhập.', 400);
  const headers = input.table[0].map((h, i) => h || `Cột ${i + 1}`);
  const mapping = input.mapping ?? guessMapping(headers);
  const rows = input.table.slice(1).map((r, i) => {
    const raw: Record<string, string> = {};
    headers.forEach((h, j) => (raw[h] = r[j] ?? ''));
    const row = normalizeRow(raw, mapping, i + 2); // số dòng theo tệp (dòng 1 là tiêu đề)
    if (row.normalized) {
      const ex = db.properties.find((p) => p.status !== 'ARCHIVED' && ((row.normalized!.crmPropertyId && p.crmPropertyId === row.normalized!.crmPropertyId) || (row.normalized!.code && p.code === row.normalized!.code)));
      if (ex) row.duplicateOf = ex.id;
    }
    return row;
  });
  const batch: ImportBatch = { id: uid('imp'), sourceType: input.sourceType, filename: input.filename, mapping, headers, rows, status: 'PREVIEW', createdAt: nowIso(ctx) };
  db.imports.unshift(batch);
  if (db.imports.length > 30) db.imports.length = 30;
  return batch;
}

export function remapImport(db: DB, batchId: string, mapping: Record<string, string>) {
  const b = db.imports.find((x) => x.id === batchId);
  if (!b || b.status !== 'PREVIEW') throw new GateError('NOT_FOUND', 'Không tìm thấy lô nhập đang xem trước.', 404);
  b.mapping = mapping;
  b.rows = b.rows.map((r) => {
    const n = normalizeRow(r.raw, mapping, r.rowNumber);
    if (n.normalized) {
      const ex = db.properties.find((p) => p.status !== 'ARCHIVED' && ((n.normalized!.crmPropertyId && p.crmPropertyId === n.normalized!.crmPropertyId) || (n.normalized!.code && p.code === n.normalized!.code)));
      if (ex) n.duplicateOf = ex.id;
    }
    return n;
  });
  return b;
}

export function commitImport(db: DB, ctx: Ctx, batchId: string) {
  const b = db.imports.find((x) => x.id === batchId);
  if (!b) throw new GateError('NOT_FOUND', 'Không tìm thấy lô nhập.', 404);
  if (b.status === 'COMMITTED') throw new GateError('ALREADY_COMMITTED', 'Lô nhập đã được ghi trước đó (idempotent).', 409);
  let created = 0, updated = 0, dupCases = 0;
  for (const r of b.rows) {
    if (!r.normalized) continue;
    const n = r.normalized;
    const ex = r.duplicateOf ? db.properties.find((p) => p.id === r.duplicateOf) : undefined;
    if (ex) {
      const res = applyPropertyChange(db, ctx, ex.id, {
        title: n.title ?? ex.title, area: n.area, propertyType: n.propertyType, priceVnd: n.priceVnd ?? ex.priceVnd, landM2: n.landM2 ?? ex.landM2,
        bedrooms: n.bedrooms ?? ex.bedrooms, floors: n.floors ?? ex.floors, alleyMinM: n.alleyMinM ?? ex.alleyMinM,
        condition: n.condition || ex.condition, drawbacks: n.drawbacks || ex.drawbacks, legalSummary: n.legalSummary || ex.legalSummary,
      }, { source: 'IMPORT', reason: `nhập ${b.filename} dòng ${r.rowNumber}` });
      if (res.changedFields.length) updated++;
    } else {
      const res = createProperty(db, ctx, { ...(n as any), source: 'IMPORT', status: 'STAGING' });
      created++; dupCases += res.duplicateCases.length;
    }
  }
  const errors = b.rows.filter((r) => r.errors.length).length;
  b.status = 'COMMITTED'; b.committedAt = nowIso(ctx); b.result = { created, updated, errors, duplicateCases: dupCases };
  audit(db, ctx, 'import.commit', b.filename, `tạo ${created}, cập nhật ${updated}, lỗi ${errors}, nghi trùng ${dupCases}`);
  return b.result;
}

// ---------------- Đồng bộ CRM (FR-01) ----------------
export interface SyncItem { crm: CrmSourceRecord; existingId: string | null; action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'STOP' | 'OLD_REVISION'; changedFields: string[] }
function crmToFacts(c: CrmSourceRecord): Partial<PublicFacts> {
  return { title: c.title, area: c.area, propertyType: c.propertyType, priceVnd: c.priceVnd, landM2: c.landM2, bedrooms: c.bedrooms, bathrooms: c.bathrooms, floors: c.floors, alleyMinM: c.alleyMinM, condition: c.condition, drawbacks: c.drawbacks, legalSummary: c.legalSummary, publicLocation: c.publicLocation };
}
export function previewSync(db: DB) {
  const items: SyncItem[] = db.crmSource.map((c) => {
    const ex = db.properties.find((p) => p.crmPropertyId === c.crmPropertyId && p.status !== 'ARCHIVED');
    if (!ex) return { crm: c, existingId: null, action: c.availability === 'AVAILABLE' ? 'CREATE' : 'STOP', changedFields: [] };
    if (c.availability !== 'AVAILABLE' && ex.status !== 'STOPPED') return { crm: c, existingId: ex.id, action: 'STOP', changedFields: ['availability'] };
    if (c.revision < ex.crmRevision) return { crm: c, existingId: ex.id, action: 'OLD_REVISION', changedFields: [] };
    const f = crmToFacts(c);
    const changed = Object.keys(f).filter((k) => (f as any)[k] !== (ex as any)[k]);
    if (c.revision === ex.crmRevision || !changed.length) return { crm: c, existingId: ex.id, action: 'UNCHANGED', changedFields: [] };
    return { crm: c, existingId: ex.id, action: 'UPDATE', changedFields: changed };
  });
  const hash = hashStr(JSON.stringify(db.crmSource.map((c) => [c.crmPropertyId, c.revision, c.availability])));
  return { items, hash };
}

export function applySync(db: DB, ctx: Ctx, expectedHash: string) {
  const { items, hash } = previewSync(db);
  if (hash !== expectedHash) throw new GateError('SYNC_PREVIEW_OUTDATED', 'Dữ liệu CRM đã thay đổi sau khi xem trước. Hãy xem trước lại.', 409);
  let created = 0, updated = 0, stopped = 0;
  for (const it of items) {
    if (it.action === 'CREATE') {
      const { property } = createProperty(db, ctx, { ...crmToFacts(it.crm), crmPropertyId: it.crm.crmPropertyId, code: db.properties.some((p) => p.code === it.crm.code) ? undefined : it.crm.code, source: 'CRM', status: 'PENDING_VERIFICATION' }, { skipDuplicateCheck: false });
      property.crmRevision = it.crm.revision;
      created++;
    } else if (it.action === 'UPDATE' && it.existingId) {
      const p = getProperty(db, it.existingId);
      applyPropertyChange(db, ctx, p.id, crmToFacts(it.crm), { source: 'CRM', newRevision: Math.max(p.revision + 1, it.crm.revision) });
      p.crmRevision = it.crm.revision;
      updated++;
    } else if (it.action === 'STOP' && it.existingId) {
      const p = getProperty(db, it.existingId);
      if (p.status !== 'STOPPED') { stopMarketing(db, ctx, p.id, it.crm.availability === 'SOLD' ? 'SOLD' : 'DEPOSITED', 'Đồng bộ từ CRM', true); stopped++; }
    }
  }
  audit(db, ctx, 'crm.sync.apply', 'CRM demo adapter', `tạo ${created}, cập nhật ${updated}, dừng ${stopped}`);
  return { created, updated, stopped };
}

/** Giả lập CRM đổi dữ liệu (tăng revision bên nguồn). */
export function simulateCrmChange(db: DB, crmPropertyId: string, patch: Partial<CrmSourceRecord>) {
  const c = db.crmSource.find((x) => x.crmPropertyId === crmPropertyId);
  if (!c) throw new GateError('NOT_FOUND', 'Không có bản ghi CRM.', 404);
  Object.assign(c, patch);
  c.revision += 1;
  return c;
}

// ---------------- Trích xuất AI (FR-03) – bộ trích xuất mẫu có bằng chứng ----------------
export interface ExtractField<T = unknown> { value: T | null; confidence: number; evidence: string | null }
export interface ExtractResult {
  fields: {
    area: ExtractField<string>; propertyType: ExtractField<string>; priceVnd: ExtractField<number>; landM2: ExtractField<number>;
    bedrooms: ExtractField<number>; bathrooms: ExtractField<number>; floors: ExtractField<number>; alleyMinM: ExtractField<number>;
    legalSummary: ExtractField<string>; drawbacks: ExtractField<string>; condition: ExtractField<string>;
  };
  removedPII: string[];
  injectionWarnings: string[];
  missingFields: string[];
}

export function extractFromText(text: string): ExtractResult {
  const src = text.slice(0, 20000);
  const n = norm(src);
  const none = <T,>(): ExtractField<T> => ({ value: null, confidence: 0, evidence: null });
  const ev = (m: RegExpMatchArray | null) => (m ? src.substr(m.index ?? 0, m[0].length) : null);
  // So khớp trên bản bỏ dấu nhưng lấy evidence trên văn bản gốc cùng vị trí (độ dài bỏ dấu NFC giữ nguyên số ký tự).
  const nn = stripKeepLength(src);
  const f: ExtractResult['fields'] = {
    area: none(), propertyType: none(), priceVnd: none(), landM2: none(), bedrooms: none(), bathrooms: none(), floors: none(), alleyMinM: none(), legalSummary: none(), drawbacks: none(), condition: none(),
  };
  let m = nn.match(/(\d+(?:[.,]\d+)?)\s*(?:ty|ti)\b(?:\s*(\d{1,3})(?![\d.,]|\s*(?:m|pn|phong|tang|lau|wc)))?/);
  if (m) {
    const v = m[2] && /^\d+$/.test(m[1]) ?Number(m[1]) * 1e9 + Number(m[2].padEnd(3, '0')) * 1e6 : Math.round(parseFloat(m[1].replace(',', '.')) * 1e9);
    f.priceVnd = { value: v, confidence: 0.9, evidence: ev(m) };
  } else if ((m = nn.match(/(\d{3,5})\s*trieu/))) {
    f.priceVnd = { value: Number(m[1]) * 1e6, confidence: 0.75, evidence: ev(m) };
  }
  m = nn.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|m vuong)/);
  if (m) f.landM2 = { value: parseFloat(m[1].replace(',', '.')), confidence: 0.85, evidence: ev(m) };
  else if ((m = nn.match(/(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)\s*m?\b/))) {
    f.landM2 = { value: Math.round(parseFloat(m[1].replace(',', '.')) * parseFloat(m[2].replace(',', '.')) * 100) / 100, confidence: 0.6, evidence: ev(m) };
  }
  m = nn.match(/(\d+)\s*(?:pn\b|phong ngu)/);
  if (m) f.bedrooms = { value: Number(m[1]), confidence: 0.9, evidence: ev(m) };
  m = nn.match(/(\d+)\s*(?:wc\b|toilet|phong tam|vs\b)/);
  if (m) f.bathrooms = { value: Number(m[1]), confidence: 0.85, evidence: ev(m) };
  m = nn.match(/1\s*tret\s*(\d+)\s*(?:lau|tang)/);
  if (m) f.floors = { value: Number(m[1]) + 1, confidence: 0.85, evidence: ev(m) };
  else if ((m = nn.match(/(\d+)\s*tang\b/))) f.floors = { value: Number(m[1]), confidence: 0.75, evidence: ev(m) };
  m = nn.match(/hem\s*(?:xe hoi|ba gac|xe ba gac)?\s*(?:rong|nho nhat|hep nhat)?\s*(\d+(?:[.,]\d+)?)\s*m\b/);
  if (m) f.alleyMinM = { value: parseFloat(m[1].replace(',', '.')), confidence: 0.7, evidence: ev(m) };
  for (const a of AREAS) {
    const i = nn.indexOf(norm(a));
    if (i >= 0) { f.area = { value: a, confidence: 0.85, evidence: src.substr(i, a.length) }; break; }
  }
  const types: [RegExp, string][] = [[/mat tien/, 'Nhà mặt tiền'], [/hem xe hoi/, 'Nhà hẻm xe hơi'], [/dong tien|can ho dich vu|phong tro/, 'Nhà dòng tiền'], [/\bdat\b.*tho cu|dat tho cu/, 'Đất thổ cư'], [/nha pho|nha hem|\bnha\b/, 'Nhà phố hẻm']];
  for (const [re, label] of types) { const mm = nn.match(re); if (mm) { f.propertyType = { value: label, confidence: 0.7, evidence: ev(mm) }; break; } }
  const legal: [RegExp, string][] = [[/so hong rieng|shr\b/, 'Sổ hồng riêng'], [/so chung/, 'Sổ chung (rủi ro)'], [/vi bang/, 'Vi bằng (không nhận)'], [/giay tay/, 'Giấy tay (không nhận)'], [/so hong|so do/, 'Có sổ (cần kiểm tra loại sổ)']];
  for (const [re, label] of legal) { const mm = nn.match(re); if (mm) { f.legalSummary = { value: label, confidence: 0.75, evidence: ev(mm) }; break; } }
  const drawbacks: string[] = []; const dEv: string[] = [];
  for (const [re, label] of [[/hem cut/, 'Hẻm cụt'], [/lo gioi/, 'Có lộ giới cần kiểm tra'], [/can sua|xuong cap|nha cu/, 'Nhà cần sửa'], [/top hau/, 'Tóp hậu'], [/dinh quy hoach/, 'Dính quy hoạch']] as [RegExp, string][]) {
    const mm = nn.match(re); if (mm) { drawbacks.push(label); dEv.push(ev(mm) ?? ''); }
  }
  if (drawbacks.length) f.drawbacks = { value: drawbacks.join('; '), confidence: 0.7, evidence: dEv.join(' · ') };
  const removedPII = Array.from(src.matchAll(/(\+?84|0)(\d[\s.-]?){8,10}\d/g)).map((x) => x[0]);
  const injectionWarnings: string[] = [];
  if (/ignore (all|previous)|bo qua (huong dan|chi dan)|system prompt|hay dang ngay|tu dong dang/.test(n)) injectionWarnings.push('Tin nguồn chứa câu giống chỉ dẫn cho AI – đã bỏ qua, chỉ xem là dữ liệu.');
  const missingFields = Object.entries(f).filter(([, v]) => v.value === null).map(([k]) => FACT_LABELS[k] ?? k);
  return { fields: f, removedPII, injectionWarnings, missingFields };
}

/** Bỏ dấu nhưng giữ nguyên độ dài chuỗi (mỗi ký tự → 1 ký tự) để map vị trí evidence. */
function stripKeepLength(s: string): string {
  let out = '';
  for (const ch of s) {
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let c = base.length ? base[0] : ch;
    if (c === 'đ') c = 'd'; if (c === 'Đ') c = 'D';
    out += ch.length === 2 ? c + ' ' : c;
  }
  return out.toLowerCase();
}

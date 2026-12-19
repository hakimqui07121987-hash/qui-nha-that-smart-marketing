import type {
  DB, Content, ContentVersion, PublicFacts, ChannelKind, ContentPurpose, ValidationIssue, ValidationResult, VideoScript, WebsiteMeta, BrandConfig, Approval, Property,
} from './types';
import { GateError, Ctx, nowIso, uid, audit, hashStr, norm, formatTy, parsePriceVnd, slugify, addDays, nextCode, stripDiacritics } from './util';
import { getProperty, verificationStatus, snapshotAt, currentSnapshot } from './property';

export const PROMPT_VERSION = 'qnt-content-v1.0 (mẫu DNA, fallback không gọi AI)';

export const CHANNEL_LABELS: Record<ChannelKind, string> = {
  facebook_page: 'Facebook Fanpage', facebook_group: 'Nhóm Facebook', facebook_personal: 'Facebook cá nhân',
  zalo_personal: 'Zalo nhật ký', zalo_group: 'Nhóm Zalo', zalo_oa: 'Zalo OA', tiktok: 'TikTok', youtube: 'YouTube', website: 'Website', classifieds: 'Trang rao vặt',
};
export const CHANNEL_LIMITS: Record<ChannelKind, number> = {
  facebook_page: 5000, facebook_group: 5000, facebook_personal: 5000, zalo_personal: 2000, zalo_group: 2000, zalo_oa: 2000,
  tiktok: 2200, youtube: 5000, website: 20000, classifieds: 3000,
};
export const STYLES: Record<string, string> = { chan_thanh: 'Chân thành, đầy đủ', ngan_gon: 'Ngắn gọn, thông số', ke_chuyen: 'Kể chuyện an cư' };

export const BANNED_PHRASES: { re: RegExp; label: string; raw?: boolean }[] = [
  { re: /giam soc/, label: 'giảm sốc' }, { re: /gia soc/, label: 'giá sốc' }, { re: /sieu pham/, label: 'siêu phẩm' },
  { re: /cat lo/, label: 'cắt lỗ' }, { re: /cam ket (tang gia|loi nhuan|sinh loi)/, label: 'cam kết tăng giá/lợi nhuận' },
  { re: /chac chan tang gia|dam bao tang gia|loi nhuan chac chan/, label: 'hứa tăng giá chắc chắn' },
  { re: /an toan tuyet doi|bao phap ly|bao ra so/, label: 'hứa an toàn tuyệt đối/“bao” pháp lý' },
  { re: /\bbao sổ\b|bao sổ/, label: '“bao sổ”', raw: true },
  { re: /ban gap trong ngay|nhanh tay keo lo|chi con 1 can|duy nhat hom nay/, label: 'ép quyết định/hối thúc' },
  { re: /re nhat thi truong|gia re nhat/, label: 'so sánh không kiểm chứng' },
];
const BANNED_HASHTAGS = ['#giasoc', '#catlo', '#sieupham', '#bangap', '#giamsoc', '#rechuaro', '#hot'];

// ---------------- Copywriter (mẫu DNA) ----------------
function fact(v: number | null | undefined, unit: string) { return v === null || v === undefined ? null : `${v.toLocaleString('vi-VN')}${unit}`; }
const cleanArea = (a: string) => a || 'TP. Thủ Đức';

export interface Draft { title: string; body: string; hashtags: string[]; headlines: string[]; usedFactIds: string[]; missingFields: string[]; warnings: string[] }

export function makeHashtags(f: Pick<PublicFacts, 'area' | 'propertyType' | 'legalSummary'> | { area: string; propertyType?: string; legalSummary?: string }, count: number): string[] {
  const camel = (s: string) => stripDiacritics(s).split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('');
  const tags = ['#QuiNhaThat', '#NhaThatGiaThat'];
  if (f.area) tags.push(`#NhaPho${camel(f.area)}`, `#${camel(f.area)}`);
  tags.push('#NhaPhoThuDuc', '#ThuDuc');
  if (f.propertyType && /xe hoi/.test(norm(f.propertyType))) tags.push('#NhaHemXeHoi');
  if (f.propertyType && /mat tien/.test(norm(f.propertyType))) tags.push('#NhaMatTien');
  if (f.legalSummary && /so hong rieng/.test(norm(f.legalSummary))) tags.push('#SoHongRieng');
  tags.push('#AnCuTronDoi', '#GiaChinhChu');
  return dedupeHashtags(tags).slice(0, Math.max(1, count));
}
export function dedupeHashtags(tags: string[]): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (let t of tags) {
    t = t.trim(); if (!t) continue;
    if (!t.startsWith('#')) t = '#' + t;
    t = '#' + stripDiacritics(t.slice(1)).replace(/[^A-Za-z0-9_]/g, '');
    if (t.length < 2) continue;
    const k = t.toLowerCase();
    if (seen.has(k) || BANNED_HASHTAGS.includes(k)) continue;
    seen.add(k); out.push(t);
  }
  return out;
}

export function verifiedPriceDrop(p: Property): { from: number; to: number } | null {
  const hist = p.priceHistory.filter((h) => h.verified && h.priceVnd !== null);
  if (hist.length < 2) return null;
  const last = hist[hist.length - 1], prev = hist[hist.length - 2];
  if (last.revision !== p.revision) return null;
  return prev.priceVnd! > last.priceVnd! ? { from: prev.priceVnd!, to: last.priceVnd! } : null;
}

export function makeHeadlines(f: PublicFacts, count = 4, drop: { from: number; to: number } | null = null): string[] {
  const price = formatTy(f.priceVnd);
  const area = cleanArea(f.area);
  const land = fact(f.landM2, ' m²');
  const pn = f.bedrooms !== null ? `${f.bedrooms} PN` : null;
  const alley = f.alleyMinM !== null ? `hẻm ${f.alleyMinM.toLocaleString('vi-VN')} m` : null;
  const list = [
    `Nhà thật ${area} – ${[land, pn].filter(Boolean).join(', ')} – giá chính chủ ${price}`,
    `${f.propertyType} ${area}${alley ? `, ${alley}` : ''} – ${price}`,
    `${area}: ${[land, pn].filter(Boolean).join(' · ')} – ${price}, nói rõ ưu nhược`,
    `[${f.code}] ${area} ${price} – hình thật, giá thật`,
    `An cư ${area}: ${land ?? 'nhà phố'} – ${price} (giá chủ đưa)`,
  ];
  if (drop) list.unshift(`${area}: chủ đã điều chỉnh giá ${formatTy(drop.from)} → ${formatTy(drop.to)} (đã xác minh)`);
  return list.map((s) => s.replace(/\s+–\s+–/g, ' –').replace(/\s{2,}/g, ' ')).slice(0, Math.min(5, Math.max(3, count)));
}

export function generateSaleDraft(f: PublicFacts, channel: ChannelKind, style: string, audience: string, brand: BrandConfig, drop: { from: number; to: number } | null = null): Draft {
  const used: string[] = []; const missing: string[] = []; const warnings: string[] = [];
  const use = (key: keyof PublicFacts, v: string | null) => { if (v === null || v === '') { missing.push(key); return null; } used.push(`${f.code}.${key}`); return v; };
  const price = use('priceVnd', f.priceVnd !== null ? formatTy(f.priceVnd) : null);
  const land = use('landM2', fact(f.landM2, ' m²'));
  const pn = use('bedrooms', f.bedrooms !== null ? `${f.bedrooms} PN` : null);
  const wc = use('bathrooms', f.bathrooms !== null ? `${f.bathrooms} WC` : null);
  const floors = use('floors', f.floors !== null ? `${f.floors} tầng` : null);
  const alley = use('alleyMinM', f.alleyMinM !== null ? `${f.alleyMinM.toLocaleString('vi-VN')} m (đo ở đoạn hẹp nhất)` : null);
  const legal = use('legalSummary', f.legalSummary || null);
  const cond = use('condition', f.condition || null);
  const drawbacks = use('drawbacks', f.drawbacks || null);
  const loc = use('publicLocation', f.publicLocation || null);
  use('area', f.area || null);
  const headlines = makeHeadlines(f, 4, drop);
  const title = headlines[0];
  const specs = [land, floors, pn, wc].filter(Boolean).join(' · ');
  const cta = `👉 Anh/chị cần xem nhà thật, liên hệ ${brand.name}: ${brand.publicPhone} (Zalo cùng số). Địa chỉ chi tiết gửi khi hẹn xem.`;
  const lines: string[] = [];
  const isZalo = channel.startsWith('zalo');
  if (style === 'ke_chuyen') {
    lines.push(`🏡 ${title}`, '', `Một căn ${f.propertyType.toLowerCase()} ở ${cleanArea(f.area)} dành cho gia đình muốn an cư, ở thật.`);
    if (specs) lines.push(`Căn nhà có ${specs}${alley ? `, hẻm rộng ${alley}` : ''}.`);
    if (cond) lines.push(`Hiện trạng: ${cond}.`);
    if (drawbacks) lines.push(`Quí nói trước điều cần cân nhắc: ${drawbacks}.`);
    if (legal) lines.push(`Pháp lý: ${legal} – đã rà soát sơ bộ, anh/chị nên kiểm tra lại cùng chuyên môn trước khi giao dịch.`);
    if (price) lines.push(`Giá chính chủ: ${price}, hai bên thương lượng trực tiếp, minh bạch.`);
  } else if (style === 'ngan_gon' || isZalo) {
    lines.push(`🏡 ${title}`);
    if (price) lines.push(`💰 Giá chính chủ: ${price}`);
    if (specs) lines.push(`📐 ${specs}`);
    if (alley) lines.push(`🛣️ Hẻm ${alley}`);
    if (legal) lines.push(`📄 ${legal} (đã rà soát sơ bộ)`);
    if (drawbacks) lines.push(`⚠️ Lưu ý thật: ${drawbacks}`);
    if (loc) lines.push(`📍 ${loc}`);
  } else {
    lines.push(`🏡 ${title}`, '');
    if (price) lines.push(`💰 Giá chính chủ: ${price} (giá chủ đưa, hai bên thương lượng trực tiếp)`);
    if (specs) lines.push(`📐 Thông số: ${specs}`);
    if (alley) lines.push(`🛣️ Hẻm ${alley}`);
    if (legal) lines.push(`📄 Pháp lý: ${legal} – đã rà soát sơ bộ, khuyến nghị kiểm tra lại cùng chuyên môn`);
    if (cond) lines.push(`✅ Ưu điểm/hiện trạng: ${cond}`);
    if (drawbacks) lines.push(`⚠️ Nói thật nhược điểm: ${drawbacks}`);
    if (loc) lines.push(`📍 Khu vực: ${loc}`);
    lines.push('', 'Nhà thật – hình thật – giá chính chủ. Quí không kê giá, không hứa tăng giá; nhà có sao nói vậy.');
  }
  if (audience) lines.push(`Phù hợp: ${audience}.`);
  lines.push('', cta);
  if (!f.drawbacks) warnings.push('Chưa ghi nhận nhược điểm – cần xác minh mục “nhược điểm quan trọng”.');
  if (missing.length) warnings.push(`Thiếu dữ kiện (để trống, không bịa): ${missing.map((m) => m).join(', ')}`);
  const hashtags = makeHashtags(f, brand.hashtagCount);
  return { title, body: lines.join('\n'), hashtags, headlines, usedFactIds: used, missingFields: missing, warnings };
}

export function generateOwnerDraft(area: string, wantedType: string, tone: string, brand: BrandConfig): Draft {
  const a = area || 'TP. Thủ Đức';
  const title = `Quí Nhà Thật nhận ký gửi ${wantedType.toLowerCase()} chính chủ tại ${a}`;
  const body = [
    `🤝 ${title}`, '',
    `Anh/chị là chủ nhà ${wantedType.toLowerCase()} khu ${a} đang có nhu cầu bán?`,
    tone === 'ngan_gon' ? 'Quí định giá sát giao dịch thật, không kê giá, kết nối khách mua có tài chính thật.' :
      'Quí làm việc theo nguyên tắc “Nhà thật – Giá thật”: định giá sát giao dịch thực tế, không kê giá, không ăn chênh, không làm phiền anh/chị bằng lượt xem ảo. Quí chỉ dẫn khách mua thiện chí, đã lọc nhu cầu ở thật.',
    'Ưu tiên: sổ hồng riêng, pháp lý rõ ràng, không tranh chấp/quy hoạch.',
    'Thông tin của anh/chị được bảo mật – Quí chỉ đăng thông tin công khai khi anh/chị đồng ý.', '',
    `📞 Liên hệ ${brand.name}: ${brand.publicPhone} (Zalo cùng số).`,
  ].join('\n');
  return { title, body, hashtags: dedupeHashtags(['#QuiNhaThat', '#KyGuiNhaPho', `#NhaPho${stripDiacritics(a).replace(/\W/g, '')}`, '#NhaThatGiaThat']), headlines: [title], usedFactIds: [], missingFields: [], warnings: [] };
}

export function generateWebsite(f: PublicFacts, draft: Draft, existingSlugs: string[]): WebsiteMeta {
  let slug = slugify(`${f.propertyType} ${f.area} ${f.landM2 ?? ''}m2 ${f.code}`);
  const metaTitle = `${f.propertyType} ${f.area} ${formatTy(f.priceVnd)} | Quí Nhà Thật`.slice(0, 65);
  const metaDescription = `${f.propertyType} ${f.area}, ${f.landM2 ?? '?'} m², ${f.bedrooms ?? '?'} PN, giá chính chủ ${formatTy(f.priceVnd)}. Nhà thật, hình thật, nói rõ ưu nhược.`.slice(0, 160);
  const md = [`# ${draft.title}`, '', ...draft.body.split('\n').filter((l) => !l.startsWith('🏡')).map((l) => l.trim() ? `- ${l.replace(/^[^\p{L}\p{N}]+/u, '')}` : ''), '', `*${draft.hashtags.join(' ')}*`].join('\n');
  return { slug: existingSlugs.includes(slug) ? slug : slug, metaTitle, metaDescription, markdown: md };
}

export function escapeHtml(s: string) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
/** Markdown tối giản → HTML an toàn (escape toàn bộ trước, không cho phép HTML thô). */
export function markdownToSafeHtml(md: string): string {
  const lines = escapeHtml(md).split('\n');
  const out: string[] = []; let inList = false;
  for (const l of lines) {
    if (l.startsWith('- ')) { if (!inList) { out.push('<ul>'); inList = true; } out.push(`<li>${l.slice(2)}</li>`); continue; }
    if (inList) { out.push('</ul>'); inList = false; }
    if (l.startsWith('# ')) out.push(`<h1>${l.slice(2)}</h1>`);
    else if (/^\*.*\*$/.test(l)) out.push(`<p><em>${l.slice(1, -1)}</em></p>`);
    else if (l.trim()) out.push(`<p>${l}</p>`);
  }
  if (inList) out.push('</ul>');
  return out.join('\n');
}

export function generateScript(f: PublicFacts, kind: VideoScript['kind'], durationSec: number, hasVideo: boolean, brand: BrandConfig): VideoScript {
  const price = formatTy(f.priceVnd);
  const alley = f.alleyMinM !== null ? `${f.alleyMinM.toLocaleString('vi-VN')} m ở đoạn hẹp nhất` : 'độ rộng hẻm (cần đo đoạn hẹp nhất)';
  const st = hasVideo ? 'CO_SAN' : 'CAN_QUAY';
  const d = Math.max(15, durationSec);
  const cut = (r: number) => Math.round(d * r);
  const scenes = [
    { title: 'Hook', start: 0, end: cut(0.08), shot: 'Cận mặt tiền nhà thật, không filter', voiceover: `Nhà ${f.area} ${f.landM2 ?? ''} m², giá chính chủ ${price} – xem thật trước khi quyết định.`, subtitle: `${f.area} · ${price}`, footageStatus: st },
    { title: 'Đường vào & hẻm', start: cut(0.08), end: cut(0.25), shot: 'Quay từ đầu hẻm vào nhà, lia đoạn hẹp nhất, đặt thước đo', voiceover: `Hẻm rộng ${alley}. Quí quay nguyên đoạn đường vào để anh/chị thấy rõ.`, subtitle: `Hẻm ${alley}`, footageStatus: st },
    { title: 'Công năng', start: cut(0.25), end: cut(0.6), shot: 'Phòng khách → bếp → cầu thang → các phòng ngủ → WC (quay liền mạch)', voiceover: `${f.floors ?? '?'} tầng, ${f.bedrooms ?? '?'} phòng ngủ, ${f.bathrooms ?? '?'} WC. ${f.condition || ''}`.trim(), subtitle: `${f.bedrooms ?? '?'} PN · ${f.bathrooms ?? '?'} WC`, footageStatus: st },
    { title: 'Hạn chế cần biết', start: cut(0.6), end: cut(0.78), shot: 'Quay thẳng vào điểm hạn chế, không né góc', voiceover: f.drawbacks ? `Nói thật điểm cần cân nhắc: ${f.drawbacks}.` : 'Điểm hạn chế: (cần xác minh trước khi quay – không bỏ qua).', subtitle: f.drawbacks ? `Lưu ý: ${f.drawbacks}` : 'Lưu ý: cần xác minh', footageStatus: st },
    { title: 'Giá & pháp lý', start: cut(0.78), end: cut(0.92), shot: 'Quí nói trước ống kính (không quay giấy tờ)', voiceover: `Giá chính chủ ${price}. ${f.legalSummary ? `Pháp lý: ${f.legalSummary}, đã rà soát sơ bộ.` : 'Pháp lý cần xác minh.'}`, subtitle: `Giá chính chủ ${price}`, footageStatus: st },
    { title: 'CTA', start: cut(0.92), end: d, shot: 'Logo/tên thương hiệu + số liên hệ công khai', voiceover: `Cần xem nhà thật, nhắn ${brand.name} – ${brand.publicPhone}.`, subtitle: `${brand.name} · ${brand.publicPhone}`, footageStatus: st },
  ] as VideoScript['scenes'];
  const requiredFootage = hasVideo ? [] : ['Mặt tiền nhà (ban ngày)', 'Toàn bộ đường hẻm từ đầu hẻm, có thước đo đoạn hẹp nhất', 'Phòng khách, bếp, từng phòng ngủ, WC', 'Cận cảnh điểm hạn chế', 'Quí nói giá trước ống kính'];
  const script: VideoScript = {
    kind, durationSec: d, hook: scenes[0].voiceover, scenes, cta: scenes[5].voiceover, requiredFootage,
    checks: ['Giá, diện tích, số PN khớp snapshot', 'Không quay giấy tờ, biển số, mặt người khi chưa đồng ý', 'Không dùng cảnh nhà khác', hasVideo ? 'Đối chiếu video đúng căn' : 'Chưa có video – không nói “đã quay”'],
  };
  if (kind === 'youtube_long') {
    script.chapters = scenes.map((s) => ({ at: `${String(Math.floor(s.start / 60)).padStart(2, '0')}:${String(s.start % 60).padStart(2, '0')}`, title: s.title }));
    script.description = `${f.propertyType} ${f.area} – ${f.landM2 ?? '?'} m², ${f.bedrooms ?? '?'} PN, giá chính chủ ${price}.\nNhà thật, hình thật, nói rõ ưu nhược điểm.\n\nChương:\n${script.chapters.map((c) => `${c.at} ${c.title}`).join('\n')}\n\nLiên hệ ${brand.name}: ${brand.publicPhone}\n${makeHashtags(f, 5).join(' ')}`;
  }
  return script;
}

// ---------------- Nội dung & phiên bản ----------------
export function versionHash(v: Pick<ContentVersion, 'title' | 'body' | 'hashtags' | 'script' | 'website' | 'assetIds' | 'coverAssetId'>) {
  return hashStr(JSON.stringify([v.title, v.body, v.hashtags, v.script, v.website, v.assetIds, v.coverAssetId]));
}
export function latestVersion(db: DB, contentId: string): ContentVersion {
  const vs = db.versions.filter((v) => v.contentId === contentId).sort((a, b) => b.versionNo - a.versionNo);
  if (!vs.length) throw new GateError('NOT_FOUND', 'Không tìm thấy phiên bản.', 404);
  return vs[0];
}
export function getVersion(db: DB, id: string) {
  const v = db.versions.find((x) => x.id === id);
  if (!v) throw new GateError('NOT_FOUND', 'Không tìm thấy phiên bản nội dung.', 404);
  return v;
}
export function getContent(db: DB, id: string): Content {
  const c = db.contents.find((x) => x.id === id || x.code === id);
  if (!c) throw new GateError('NOT_FOUND', 'Không tìm thấy nội dung.', 404);
  return c;
}

function recordAiRun(db: DB, ctx: Ctx, kind: string, input: unknown, flags: string[] = []) {
  const run = { id: uid('ai'), kind, provider: 'TEMPLATE_FALLBACK' as const, promptVersion: PROMPT_VERSION, inputDigest: hashStr(JSON.stringify(input)), safetyFlags: flags, latencyMs: 5 + Math.round(Math.random() * 20), createdAt: nowIso(ctx) };
  db.aiRuns.unshift(run);
  if (db.aiRuns.length > 300) db.aiRuns.length = 300;
  return run;
}

export interface CreateContentInput {
  purpose: ContentPurpose; propertyId: string | null; channelKind: ChannelKind; audience?: string; style?: string;
  ownerArea?: string; ownerType?: string; scriptKind?: VideoScript['kind']; durationSec?: number; variantOf?: string | null;
  draft?: Partial<Draft>; assetIds?: string[];
}

export function createContent(db: DB, ctx: Ctx, input: CreateContentInput): { content: Content; version: ContentVersion } {
  const t = nowIso(ctx);
  let draft: Draft; let snapshotRevision: number | null = null; let script: VideoScript | null = null; let website: WebsiteMeta | null = null;
  const style = input.style ?? 'chan_thanh';
  if (input.purpose === 'SALE') {
    if (!input.propertyId) throw new GateError('PROPERTY_REQUIRED', 'Bài bán nhà cần chọn căn.', 400);
    const p = getProperty(db, input.propertyId);
    if (p.status === 'STOPPED') throw new GateError('PROPERTY_STOPPED', `Nhà ${p.code} đã dừng quảng bá – chỉ xem lịch sử.`, 422);
    const snap = currentSnapshot(db, p);
    if (!snap) throw new GateError('SNAPSHOT_MISSING', 'Thiếu snapshot dữ liệu nhà.', 500);
    snapshotRevision = p.revision;
    draft = generateSaleDraft(snap.facts, input.channelKind, style, input.audience ?? '', db.brand, verifiedPriceDrop(p));
    if (input.channelKind === 'tiktok' || input.channelKind === 'youtube') {
      const hasVideo = db.assets.some((a) => a.propertyId === p.id && a.type === 'VIDEO' && a.status === 'APPROVED' && ['OWNED', 'OWNER_CONSENT'].includes(a.rightsStatus));
      script = generateScript(snap.facts, input.scriptKind ?? (input.channelKind === 'tiktok' ? 'tiktok' : 'youtube_shorts'), input.durationSec ?? (input.channelKind === 'tiktok' ? 40 : 60), hasVideo, db.brand);
      if (script.description) draft.body = script.description;
    }
    if (input.channelKind === 'website') {
      const slugs = db.versions.filter((v) => v.website).map((v) => v.website!.slug);
      website = generateWebsite(snap.facts, draft, slugs);
    }
    if (input.draft) draft = { ...draft, ...input.draft } as Draft;
  } else if (input.purpose === 'OWNER_ACQUISITION') {
    draft = generateOwnerDraft(input.ownerArea ?? '', input.ownerType ?? 'Nhà phố hẻm', style, db.brand);
    if (input.draft) draft = { ...draft, ...input.draft } as Draft;
  } else {
    draft = { title: input.draft?.title ?? 'Kiến thức nhà phố', body: input.draft?.body ?? '', hashtags: input.draft?.hashtags ?? ['#QuiNhaThat'], headlines: [], usedFactIds: [], missingFields: [], warnings: [] };
  }
  const run = recordAiRun(db, ctx, `generate:${input.purpose}:${input.channelKind}`, { p: input.propertyId, rev: snapshotRevision, style });
  const content: Content = {
    id: uid('cnt'), code: nextCode(db, 'BAI'), purpose: input.purpose, propertyId: input.propertyId, channelKind: input.channelKind,
    audience: input.audience ?? '', variantOf: input.variantOf ?? null, variantStyle: style, locked: false, createdAt: t, updatedAt: t,
  };
  const assetIds = input.assetIds ?? [];
  const version: ContentVersion = {
    id: uid('ver'), contentId: content.id, versionNo: 1, snapshotRevision, title: draft.title, body: draft.body, hashtags: draft.hashtags,
    headlines: draft.headlines, script, website, assetIds, coverAssetId: assetIds[0] ?? null, usedFactIds: draft.usedFactIds,
    missingFields: draft.missingFields, warnings: draft.warnings, status: 'DRAFT', stale: false, contentHash: '', aiRunId: run.id, createdAt: t,
  };
  version.contentHash = versionHash(version);
  db.contents.unshift(content);
  db.versions.push(version);
  audit(db, ctx, 'content.create', content.code, `${input.purpose} ${CHANNEL_LABELS[input.channelKind]} v1`);
  return { content, version };
}

/** FR-11: Fanpage và nhóm có 2 bản nháp riêng. */
export function createFacebookPair(db: DB, ctx: Ctx, propertyId: string, style: string, audience: string, assetIds: string[] = []) {
  const a = createContent(db, ctx, { purpose: 'SALE', propertyId, channelKind: 'facebook_page', style, audience, assetIds });
  const b = createContent(db, ctx, { purpose: 'SALE', propertyId, channelKind: 'facebook_group', style: style === 'chan_thanh' ? 'ngan_gon' : style, audience, assetIds });
  return [a, b];
}

/** FR-10: biến thể giữ fact_id + snapshot revision, mỗi biến thể là nội dung độc lập. */
export function createVariants(db: DB, ctx: Ctx, contentId: string, styles: string[]) {
  const base = getContent(db, contentId);
  const bv = latestVersion(db, base.id);
  if (base.purpose !== 'SALE' || !base.propertyId) throw new GateError('VARIANT_UNSUPPORTED', 'Chỉ tạo biến thể cho bài bán nhà.', 400);
  const snap = snapshotAt(db, base.propertyId, bv.snapshotRevision);
  if (!snap) throw new GateError('SNAPSHOT_MISSING', 'Thiếu snapshot.', 500);
  return styles.map((style) => {
    const d = generateSaleDraft(snap.facts, base.channelKind, style, base.audience, db.brand);
    const res = createContent(db, ctx, { purpose: 'SALE', propertyId: base.propertyId, channelKind: base.channelKind, audience: base.audience, style, variantOf: base.id, assetIds: bv.assetIds });
    // đảm bảo cùng snapshot với bản gốc (kể cả khi nhà đã đổi revision sau đó)
    Object.assign(res.version, { snapshotRevision: bv.snapshotRevision, title: d.title, body: d.body, usedFactIds: d.usedFactIds, hashtags: bv.hashtags.length ? [...bv.hashtags] : d.hashtags });
    res.version.contentHash = versionHash(res.version);
    return res;
  });
}

export interface VersionPatch { title?: string; body?: string; hashtags?: string[]; assetIds?: string[]; coverAssetId?: string | null; script?: VideoScript | null; website?: WebsiteMeta | null; headlines?: string[] }

/** Sửa nội dung: bản nháp sửa tại chỗ; bản đã duyệt/đã gửi duyệt → tạo phiên bản mới, bản duyệt cũ mất hiệu lực. */
export function editContent(db: DB, ctx: Ctx, contentId: string, patch: VersionPatch, expectedVersionId?: string): ContentVersion {
  const c = getContent(db, contentId);
  if (c.locked) throw new GateError('CONTENT_LOCKED', 'Nội dung đã khóa vì nhà dừng quảng bá.', 422);
  const cur = latestVersion(db, c.id);
  if (expectedVersionId && cur.id !== expectedVersionId) throw new GateError('VERSION_CONFLICT', 'Nội dung đã có phiên bản mới hơn. Tải lại trước khi sửa.', 409);
  if (cur.status === 'DRAFT' && !cur.stale) {
    Object.assign(cur, patch);
    cur.contentHash = versionHash(cur);
    c.updatedAt = nowIso(ctx);
    audit(db, ctx, 'content.edit', `${c.code} v${cur.versionNo}`, 'sửa bản nháp');
    return cur;
  }
  if (cur.status === 'APPROVED') {
    cur.status = 'SUPERSEDED';
    revokeApprovalsFor(db, ctx, cur.id, 'EDITED_AFTER_APPROVAL');
  }
  let snapshotRevision = cur.snapshotRevision;
  if (c.propertyId && cur.stale) snapshotRevision = getProperty(db, c.propertyId).revision;
  const nv: ContentVersion = {
    ...cur, ...patch, id: uid('ver'), versionNo: cur.versionNo + 1, status: 'DRAFT', stale: false, snapshotRevision,
    rejectReason: undefined, createdAt: nowIso(ctx), aiRunId: cur.aiRunId,
  };
  nv.contentHash = versionHash(nv);
  db.versions.push(nv);
  c.updatedAt = nowIso(ctx);
  audit(db, ctx, 'content.new_version', `${c.code} v${nv.versionNo}`, `từ v${cur.versionNo} (${cur.status})`);
  return nv;
}

/** Tạo lại bản nháp theo snapshot hiện tại (khi dữ liệu nhà đổi). Phê duyệt cũ không áp dụng. */
export function regenerateFromCurrent(db: DB, ctx: Ctx, contentId: string): ContentVersion {
  const c = getContent(db, contentId);
  if (c.purpose !== 'SALE' || !c.propertyId) throw new GateError('UNSUPPORTED', 'Chỉ áp dụng cho bài bán nhà.', 400);
  const p = getProperty(db, c.propertyId);
  if (p.status === 'STOPPED') throw new GateError('PROPERTY_STOPPED', 'Nhà đã dừng quảng bá.', 422);
  const snap = currentSnapshot(db, p)!;
  const d = generateSaleDraft(snap.facts, c.channelKind, c.variantStyle, c.audience, db.brand, verifiedPriceDrop(p));
  const cur = latestVersion(db, c.id);
  if (cur.status === 'APPROVED') { cur.status = 'SUPERSEDED'; revokeApprovalsFor(db, ctx, cur.id, 'REGENERATED'); }
  recordAiRun(db, ctx, 'regenerate', { c: c.id, rev: p.revision });
  const nv: ContentVersion = {
    ...cur, id: uid('ver'), versionNo: cur.versionNo + 1, snapshotRevision: p.revision, title: d.title, body: d.body, headlines: d.headlines,
    usedFactIds: d.usedFactIds, missingFields: d.missingFields, warnings: d.warnings, status: 'DRAFT', stale: false, createdAt: nowIso(ctx), rejectReason: undefined,
    assetIds: cur.assetIds.filter((id) => db.assets.find((a) => a.id === id)?.status !== 'STALE'),
  };
  if (cur.script) nv.script = generateScript(snap.facts, cur.script.kind, cur.script.durationSec, cur.script.requiredFootage.length === 0, db.brand);
  if (cur.website) nv.website = generateWebsite(snap.facts, d, []);
  nv.coverAssetId = nv.assetIds.includes(cur.coverAssetId ?? '') ? cur.coverAssetId : nv.assetIds[0] ?? null;
  nv.contentHash = versionHash(nv);
  db.versions.push(nv);
  audit(db, ctx, 'content.regenerate', `${c.code} v${nv.versionNo}`, `snapshot r${p.revision}`);
  return nv;
}

export function revokeApprovalsFor(db: DB, ctx: Ctx, versionId: string, reason: string) {
  for (const a of db.approvals) {
    if (a.contentVersionId === versionId && a.status === 'ACTIVE') {
      a.status = 'REVOKED'; a.revokedReason = reason;
      for (const j of db.jobs) if (j.approvalId === a.id && ['PLANNED', 'READY', 'QUEUED', 'MANUAL_PENDING'].includes(j.state)) { j.state = 'HOLD'; j.holdReason = `APPROVAL_REVOKED: ${reason}`; j.updatedAt = nowIso(ctx); }
    }
  }
}

// ---------------- Kiểm duyệt (FR-18) ----------------
const PRICE_RE = /(\d+(?:[.,]\d+)?)\s*(?:ty|ti)\b(?:\s*(\d{1,3})(?![\d.,]|\s*(?:m|pn|phong|tang|lau|wc)))?|(\d{3,5})\s*trieu\b|\b\d{1,3}(?:\.\d{3}){3}\b/g;
export function findPrices(text: string): { raw: string; value: number | null }[] {
  const n = norm(text);
  const out: { raw: string; value: number | null }[] = [];
  for (const m of n.matchAll(PRICE_RE)) {
    let v: number | null = null;
    if (m[1] !== undefined) v = m[2] && /^\d+$/.test(m[1]) ? Number(m[1]) * 1e9 + Number(m[2].padEnd(3, '0')) * 1e6 : Math.round(parseFloat(m[1].replace(',', '.')) * 1e9);
    else if (m[3] !== undefined) v = Number(m[3]) * 1e6;
    else v = parsePriceVnd(m[0]);
    out.push({ raw: m[0], value: v });
  }
  return out;
}

export function validateVersion(db: DB, versionId: string, now: Date, scopeTargetIds: string[] = []): ValidationResult {
  const v = getVersion(db, versionId);
  const c = getContent(db, v.contentId);
  const issues: ValidationIssue[] = [];
  const block = (code: string, field: string, reason: string, expected?: string, actual?: string) => issues.push({ severity: 'BLOCK', code, field, reason, expected, actual });
  const warn = (code: string, field: string, reason: string) => issues.push({ severity: 'WARN', code, field, reason });
  const text = `${v.title}\n${v.body}\n${v.script ? v.script.scenes.map((s) => s.voiceover + ' ' + s.subtitle).join('\n') : ''}\n${v.website ? v.website.metaTitle + ' ' + v.website.metaDescription : ''}`;
  const n = norm(text);

  if (!v.title.trim()) block('TITLE_REQUIRED', 'title', 'Thiếu tiêu đề.');
  if (!v.body.trim() && !v.script) block('BODY_REQUIRED', 'body', 'Thiếu nội dung.');
  if (c.locked) block('CONTENT_LOCKED', 'content', 'Nội dung đã khóa (nhà dừng quảng bá).');
  if (v.stale) block('PROPERTY_STALE', 'snapshot', 'Dữ liệu nhà đã thay đổi sau khi soạn. Cần tạo lại/duyệt lại theo dữ liệu mới.');

  const lower = text.toLowerCase();
  for (const b of BANNED_PHRASES) if (b.re.test(b.raw ? lower : n)) block('BANNED_PHRASE', 'body', `Cụm từ vi phạm nguyên tắc: “${b.label}”.`);
  for (const h of v.hashtags) if (BANNED_HASHTAGS.includes(h.toLowerCase())) block('BANNED_HASHTAG', 'hashtags', `Hashtag gây hiểu nhầm: ${h}`);

  // PII
  const phones = Array.from(text.matchAll(/(\+?84|0)(\d[\s.-]?){8,10}\d/g)).map((m) => m[0].replace(/\D/g, '').replace(/^84/, '0'));
  const brandPhone = db.brand.publicPhone.replace(/\D/g, '');
  for (const ph of phones) if (ph !== brandPhone) block('PII_PHONE', 'body', 'Có số điện thoại không phải số công khai của thương hiệu (số chủ/khách bị cấm).', db.brand.publicPhone, ph.slice(0, 3) + '•••' + ph.slice(-2));
  if (/\b\d{12}\b/.test(text)) block('PII_ID', 'body', 'Có dãy số giống CCCD/giấy tờ.');

  if (c.purpose === 'SALE') {
    if (!c.propertyId) block('PROPERTY_REQUIRED', 'property', 'Thiếu căn nhà.');
    else {
      const p = getProperty(db, c.propertyId);
      const priv = db.privates.find((x) => x.propertyId === p.id);
      if (p.status === 'STOPPED') block('PROPERTY_STOPPED', 'property', `Nhà ${p.code} đã dừng quảng bá.`);
      const vs = verificationStatus(db, p, now);
      for (const r of vs.blockingReasons) if (!r.startsWith('Nhà đã dừng')) block('VERIFICATION_GATE', 'verification', r);
      if (v.snapshotRevision !== p.revision && !v.stale) block('PROPERTY_STALE', 'snapshot', `Bản nội dung theo r${v.snapshotRevision}, dữ liệu hiện tại r${p.revision}.`, `r${p.revision}`, `r${v.snapshotRevision}`);
      const snap = snapshotAt(db, p.id, v.snapshotRevision);
      const f = snap?.facts;
      if (f) {
        const prices = findPrices(text);
        for (const pr of prices) {
          if (f.priceVnd !== null && pr.value !== null && pr.value !== f.priceVnd) {
            const drop = verifiedPriceDrop(p);
            if (!(drop && pr.value === drop.from)) block('PRICE_MISMATCH', 'price', `Giá trong nội dung khác giá chính chủ đã xác minh.`, formatTy(f.priceVnd), formatTy(pr.value));
          }
        }
        if (f.priceVnd !== null && !prices.some((x) => x.value === f.priceVnd) && !v.script) warn('PRICE_NOT_SHOWN', 'price', 'Nội dung chưa nêu giá chính chủ.');
        for (const m of n.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²)/g)) {
          const val = parseFloat(m[1].replace(',', '.'));
          if (![f.landM2, f.floorM2].includes(val)) block('AREA_MISMATCH', 'landM2', 'Diện tích trong nội dung khác snapshot.', `${f.landM2 ?? '?'} m²`, `${val} m²`);
        }
        for (const m of n.matchAll(/(\d+)\s*(?:pn\b|phong ngu)/g)) {
          if (f.bedrooms === null || Number(m[1]) !== f.bedrooms) block('BEDROOM_MISMATCH', 'bedrooms', 'Số phòng ngủ khác snapshot (không bịa PN).', f.bedrooms === null ? 'chưa có dữ liệu' : `${f.bedrooms} PN`, `${m[1]} PN`);
        }
        if (/\bgiam\b|ha gia|dieu chinh gia/.test(n) && !verifiedPriceDrop(p)) block('UNVERIFIED_PRICE_DROP', 'price', 'Nói “giảm/hạ giá” khi chưa có lịch sử giá đã xác minh.');
        if (f.drawbacks) {
          const key = norm(f.drawbacks).split(/[;,.]/)[0].trim().slice(0, 18);
          if (key && !n.includes(key)) block('DRAWBACKS_MISSING', 'drawbacks', `Chưa nêu nhược điểm quan trọng: “${f.drawbacks}”.`);
        }
      }
      if (priv?.exactAddress && norm(priv.exactAddress).length > 5 && n.includes(norm(priv.exactAddress))) block('PII_ADDRESS', 'body', 'Có địa chỉ chi tiết (chỉ gửi riêng khi hẹn xem).');
      if (priv?.ownerRef && norm(priv.ownerRef).length > 3 && n.includes(norm(priv.ownerRef))) block('PII_OWNER', 'body', 'Có thông tin chủ nhà.');
      if (priv?.internalPriceVnd && findPrices(text).some((x) => x.value === priv.internalPriceVnd && x.value !== p.priceVnd)) block('INTERNAL_PRICE', 'price', 'Có giá nội bộ.');
      // Media
      if (!v.assetIds.length) warn('NO_MEDIA', 'assets', 'Chưa gắn ảnh thực đã duyệt.');
      for (const id of v.assetIds) {
        const a = db.assets.find((x) => x.id === id);
        if (!a) { block('ASSET_MISSING', 'assets', 'Ảnh/video không tồn tại.'); continue; }
        if (a.propertyId !== p.id) block('ASSET_WRONG_PROPERTY', 'assets', `${a.filename} thuộc căn khác – không dùng ảnh nhà khác.`);
        if (a.status === 'STALE') block('ASSET_STALE', 'assets', `${a.filename} chứa dữ kiện cũ – xuất và duyệt lại.`);
        else if (a.status !== 'APPROVED') block('ASSET_NOT_APPROVED', 'assets', `${a.filename} chưa được duyệt (${a.status}).`);
        if (!['OWNED', 'OWNER_CONSENT'].includes(a.rightsStatus)) block('ASSET_RIGHTS', 'assets', `${a.filename} chưa có quyền sử dụng/không phải ảnh thật (${a.rightsStatus}).`);
        if (a.privacyFlags.length && !a.privacyReviewed) block('ASSET_PRIVACY', 'assets', `${a.filename} có cảnh báo riêng tư chưa xử lý: ${a.privacyFlags.join(', ')}.`);
        if (a.sampleFlag) warn('ASSET_SAMPLE_FLAG', 'assets', `${a.filename} dùng chữ thương hiệu tạm (chưa có logo duyệt).`);
      }
      if (v.script && v.script.requiredFootage.length && /\bda quay\b/.test(n)) block('FOOTAGE_CLAIM', 'script', 'Nói “đã quay” khi chưa có video.');
    }
  }
  if (c.purpose === 'OWNER_ACQUISITION') {
    if (/qnt-\d+/.test(n)) block('OWNER_NO_LISTING', 'body', 'Bài tìm chính chủ không gắn mã căn/không giả tin bán.');
    if (findPrices(text).length) block('OWNER_NO_PRICE', 'body', 'Bài tìm chính chủ không nêu giá căn cụ thể.');
  }
  if (v.website) {
    const dup = db.versions.find((o) => o.website && o.website.slug === v.website!.slug && o.contentId !== v.contentId && ['APPROVED', 'REVIEW_PENDING', 'DRAFT'].includes(o.status));
    if (dup) block('SLUG_DUPLICATE', 'website.slug', `Slug “${v.website.slug}” đã dùng ở nội dung khác.`);
    if (!/^[a-z0-9-]+$/.test(v.website.slug)) block('SLUG_INVALID', 'website.slug', 'Slug chỉ gồm a-z, 0-9 và dấu “-”.');
    if (/<\s*script|javascript:|on\w+\s*=/.test(v.website.markdown + v.body)) block('UNSAFE_HTML', 'website', 'Nội dung chứa mã/HTML không an toàn.');
  }
  if (!text.includes(db.brand.publicPhone) && !n.includes(norm(db.brand.name))) warn('CTA_MISSING', 'body', 'Chưa có CTA thương hiệu/số công khai.');
  const limit = CHANNEL_LIMITS[c.channelKind];
  if (v.body.length > limit) warn('LENGTH_LIMIT', 'body', `Dài ${v.body.length} ký tự, vượt giới hạn cấu hình ${limit} của ${CHANNEL_LABELS[c.channelKind]}.`);
  for (const tid of scopeTargetIds) {
    const t = db.targets.find((x) => x.id === tid);
    if (!t) block('TARGET_MISSING', 'scope', 'Đích đăng không tồn tại.');
    else if (!t.active) block('TARGET_INACTIVE', 'scope', `${t.displayName} đang tắt.`);
  }
  const digest = hashStr(v.contentHash + '|' + JSON.stringify(issues.map((i) => i.code + i.field + (i.actual ?? ''))) + '|' + (v.snapshotRevision ?? ''));
  return { ok: !issues.some((i) => i.severity === 'BLOCK'), issues, digest, checkedAt: now.toISOString() };
}

export function submitForReview(db: DB, ctx: Ctx, versionId: string) {
  const v = getVersion(db, versionId);
  if (v.status !== 'DRAFT') throw new GateError('INVALID_STATE', `Chỉ gửi duyệt bản nháp (hiện: ${v.status}).`, 409);
  if (v.stale) throw new GateError('PROPERTY_STALE', 'Dữ liệu nhà đã đổi – tạo lại nội dung theo dữ liệu mới trước.', 422);
  v.status = 'REVIEW_PENDING';
  audit(db, ctx, 'content.submit', versionId, '');
  return v;
}

export function approveVersion(db: DB, ctx: Ctx, versionId: string, input: { validationDigest: string; scopeTargetIds: string[]; confirm: boolean }): Approval {
  if (!input.confirm) throw new GateError('CONFIRM_REQUIRED', 'Cần xác nhận phê duyệt.', 400);
  const v = getVersion(db, versionId);
  const c = getContent(db, v.contentId);
  if (!['DRAFT', 'REVIEW_PENDING'].includes(v.status)) throw new GateError('INVALID_STATE', `Không thể duyệt phiên bản ở trạng thái ${v.status}.`, 409);
  const latest = latestVersion(db, c.id);
  if (latest.id !== v.id) throw new GateError('VERSION_CONFLICT', 'Đã có phiên bản mới hơn – duyệt đúng phiên bản mới nhất.', 409);
  const val = validateVersion(db, versionId, ctx.now, input.scopeTargetIds);
  if (val.digest !== input.validationDigest) throw new GateError('VALIDATION_OUTDATED', 'Kết quả kiểm duyệt đã thay đổi. Chạy kiểm duyệt lại trước khi duyệt.', 409);
  if (!val.ok) {
    const first = val.issues.find((i) => i.severity === 'BLOCK')!;
    throw new GateError(first.code, `Bị chặn: ${first.reason}`, 422, { issues: val.issues.filter((i) => i.severity === 'BLOCK').length });
  }
  for (const o of db.versions) if (o.contentId === c.id && o.status === 'APPROVED') { o.status = 'SUPERSEDED'; revokeApprovalsFor(db, ctx, o.id, 'NEW_VERSION_APPROVED'); }
  v.status = 'APPROVED';
  const ap: Approval = {
    id: uid('apv'), contentVersionId: v.id, contentHash: v.contentHash, snapshotRevision: v.snapshotRevision, assetIds: [...v.assetIds],
    scopeTargetIds: [...input.scopeTargetIds], validationDigest: val.digest, status: 'ACTIVE', decidedAt: nowIso(ctx), actor: db.user.name, expiresAt: addDays(nowIso(ctx), 30),
  };
  db.approvals.push(ap);
  audit(db, ctx, 'content.approve', `${c.code} v${v.versionNo}`, `phạm vi ${input.scopeTargetIds.length} đích, hash ${v.contentHash.slice(0, 8)}`);
  return ap;
}

export function rejectVersion(db: DB, ctx: Ctx, versionId: string, reason: string) {
  const v = getVersion(db, versionId);
  if (!['DRAFT', 'REVIEW_PENDING'].includes(v.status)) throw new GateError('INVALID_STATE', 'Chỉ từ chối bản nháp/chờ duyệt.', 409);
  if (!reason.trim()) throw new GateError('REASON_REQUIRED', 'Cần ghi lý do từ chối.', 400);
  v.status = 'REJECTED'; v.rejectReason = reason;
  const nv: ContentVersion = { ...v, id: uid('ver'), versionNo: v.versionNo + 1, status: 'DRAFT', rejectReason: undefined, createdAt: nowIso(ctx) };
  db.versions.push(nv);
  audit(db, ctx, 'content.reject', versionId, reason);
  return nv;
}

export function archiveContent(db: DB, ctx: Ctx, contentId: string) {
  const c = getContent(db, contentId);
  for (const v of db.versions) if (v.contentId === c.id && ['DRAFT', 'REVIEW_PENDING', 'REJECTED'].includes(v.status)) v.status = 'ARCHIVED';
  audit(db, ctx, 'content.archive', c.code, '');
}

export function activeApprovalFor(db: DB, versionId: string) {
  return db.approvals.find((a) => a.contentVersionId === versionId && a.status === 'ACTIVE');
}

import type { DB } from './types';

/** Lỗi cổng nghiệp vụ: code cho log, message tiếng Việt cho UI. status gợi ý HTTP (409/422/429...). */
export class GateError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;
  constructor(code: string, message: string, status = 422, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface Ctx { now: Date; actor?: string }
export const nowIso = (ctx: Ctx) => ctx.now.toISOString();

let uidCounter = 0;
export function uid(prefix = 'id'): string {
  uidCounter = (uidCounter + 1) % 1e6;
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${uidCounter.toString(36)}${rnd}`;
}

export function nextCode(db: DB, prefix: string, pad = 3): string {
  const n = (db.counters[prefix] ?? 0) + 1;
  db.counters[prefix] = n;
  return `${prefix}-${String(n).padStart(pad, '0')}`;
}

export function audit(db: DB, ctx: Ctx, action: string, resource: string, detail = '') {
  db.audit.unshift({
    id: uid('aud'),
    at: nowIso(ctx),
    actor: ctx.actor ?? db.user.name,
    action,
    resource,
    detail: redactPII(detail),
    correlationId: uid('corr'),
  });
  if (db.audit.length > 2000) db.audit.length = 2000;
}

export function outbox(db: DB, ctx: Ctx, type: string, aggregateId: string, revision: number | null, payload: Record<string, unknown>) {
  db.outbox.unshift({ id: uid('evt'), type, aggregateId, revision, payload, createdAt: nowIso(ctx), publishedAt: null });
  if (db.outbox.length > 1000) db.outbox.length = 1000;
}

export function notify(db: DB, ctx: Ctx, text: string, link: string) {
  db.notifications.unshift({ id: uid('ntf'), at: nowIso(ctx), text, link, read: false });
  if (db.notifications.length > 200) db.notifications.length = 200;
}

/** Không ghi PII vào log: che số điện thoại và dãy số dài. */
export function redactPII(s: string): string {
  return s.replace(/(\+?84|0)(\d[\s.-]?){8,10}\d/g, '[SĐT đã ẩn]').replace(/\b\d{12}\b/g, '[số giấy tờ đã ẩn]');
}

// ---------- Chuỗi tiếng Việt ----------
export function stripDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}
export function norm(s: string): string {
  return stripDiacritics(s).toLowerCase().replace(/\s+/g, ' ').trim();
}
export function slugify(s: string): string {
  return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

// ---------- Hash đồng bộ (FNV-1a 64-bit dạng hex) cho content hash / dedupe ----------
export function hashStr(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

// ---------- Tiền VND ----------
/** Chuẩn hóa giá: "4,85 tỷ", "4.85ty", "4 tỷ 850", "4850 triệu", "4.850.000.000", "4850000000" → số VND. Trả null nếu không hiểu. */
export function parsePriceVnd(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) && input > 0 ? Math.round(input) : null;
  const s = norm(String(input)).replace(/vnd|vnđ|đ|dong/g, '').trim();
  if (!s) return null;
  // "4 ty 850" / "4 ty 850 trieu"
  let m = s.match(/^(\d+)\s*(?:ty|t)\s*(\d{1,3})(?:\s*(?:trieu|tr))?$/);
  if (m) {
    const frac = m[2].padEnd(3, '0');
    return Number(m[1]) * 1e9 + Number(frac) * 1e6;
  }
  m = s.match(/^(\d+(?:[.,]\d+)?)\s*(ty|ti|ty dong|t)$/);
  if (m) return Math.round(parseFloat(m[1].replace(',', '.')) * 1e9);
  m = s.match(/^(\d+(?:[.,]\d+)?)\s*(trieu|tr)$/);
  if (m) return Math.round(parseFloat(m[1].replace(',', '.')) * 1e6);
  // số có dấu phân cách hàng nghìn
  if (/^\d{1,3}([.,\s]\d{3})+$/.test(s)) {
    const v = Number(s.replace(/[.,\s]/g, ''));
    return v >= 1e8 ? v : null;
  }
  if (/^\d+$/.test(s)) {
    const v = Number(s);
    if (v >= 1e8) return v; // VND đầy đủ
    return null;
  }
  // "4,85" không đơn vị → mơ hồ
  return null;
}

export function formatVnd(v: number | null | undefined): string {
  if (v === null || v === undefined) return 'Chưa có giá';
  return new Intl.NumberFormat('vi-VN').format(v) + 'đ';
}
/** 4850000000 → "4,85 tỷ" */
export function formatTy(v: number | null | undefined): string {
  if (v === null || v === undefined) return 'Chưa có giá';
  if (v >= 1e9) {
    const t = v / 1e9;
    return `${t.toLocaleString('vi-VN', { maximumFractionDigits: 3 })} tỷ`;
  }
  return `${(v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} triệu`;
}

export function parseNum(s: string | number | null | undefined): number | null {
  if (s === null || s === undefined || s === '') return null;
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  const m = String(s).replace(/m2|m²|m\b/gi, '').trim().replace(',', '.').match(/^-?\d+(\.\d+)?$/);
  return m ? Number(m[0]) : null;
}

// ---------- Thời gian Asia/Ho_Chi_Minh (UTC+7, không DST) ----------
export const VN_OFFSET_MS = 7 * 3600 * 1000;
/** "2026-12-20T19:00" (giờ VN) → ISO UTC */
export function vnLocalToIso(local: string): string {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) throw new GateError('INVALID_TIME', 'Thời gian không hợp lệ.', 400);
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - VN_OFFSET_MS;
  return new Date(utc).toISOString();
}
/** ISO UTC → "2026-12-20T19:00" giờ VN (cho input datetime-local) */
export function isoToVnLocal(iso: string): string {
  const d = new Date(new Date(iso).getTime() + VN_OFFSET_MS);
  return d.toISOString().slice(0, 16);
}
export function vnParts(iso: string) {
  const d = new Date(new Date(iso).getTime() + VN_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), dow: d.getUTCDay() };
}
export function vnDateKey(iso: string): string {
  return isoToVnLocal(iso).slice(0, 10);
}
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const p = vnParts(iso);
  return `${String(p.d).padStart(2, '0')}/${String(p.m).padStart(2, '0')}/${p.y} ${String(p.h).padStart(2, '0')}:${String(p.min).padStart(2, '0')}`;
}
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const p = vnParts(iso);
  return `${String(p.d).padStart(2, '0')}/${String(p.m).padStart(2, '0')}/${p.y}`;
}
export const addMinutes = (iso: string, min: number) => new Date(new Date(iso).getTime() + min * 60000).toISOString();
export const addDays = (iso: string, d: number) => addMinutes(iso, d * 1440);

// ---------- URL an toàn ----------
export const ALLOWED_POST_HOSTS: Record<string, string[]> = {
  facebook_page: ['facebook.com', 'fb.com', 'fb.watch'],
  facebook_group: ['facebook.com', 'fb.com'],
  facebook_personal: ['facebook.com', 'fb.com'],
  zalo_personal: ['zalo.me', 'chat.zalo.me'],
  zalo_group: ['zalo.me', 'chat.zalo.me'],
  zalo_oa: ['zalo.me', 'oa.zalo.me'],
  tiktok: ['tiktok.com', 'vt.tiktok.com'],
  youtube: ['youtube.com', 'youtu.be'],
  website: [],
  classifieds: ['batdongsan.com.vn', 'nhatot.com', 'chotot.com', 'muaban.net'],
};

export function checkSafeUrl(raw: string, allowHosts: string[] | null): { ok: true; url: string } | { ok: false; reason: string } {
  const s = raw.trim();
  let u: URL;
  try { u = new URL(s); } catch { return { ok: false, reason: 'URL không hợp lệ.' }; }
  if (u.protocol !== 'https:') return { ok: false, reason: `Chỉ chấp nhận https:// (bị từ chối: ${u.protocol}).` };
  if (u.username || u.password) return { ok: false, reason: 'URL không được chứa thông tin đăng nhập.' };
  const host = u.hostname.toLowerCase();
  if (allowHosts && allowHosts.length) {
    const okHost = allowHosts.some((h) => host === h || host.endsWith('.' + h));
    if (!okHost) return { ok: false, reason: `Tên miền ${host} không thuộc danh sách cho phép (${allowHosts.join(', ')}).` };
  }
  return { ok: true, url: u.toString() };
}

export function escapeCsvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // chống CSV formula injection
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}
export function toCsv(rows: Record<string, unknown>[], headers?: string[]): string {
  const hs = headers ?? Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  return '\uFEFF' + [hs.map(escapeCsvCell).join(','), ...rows.map((r) => hs.map((h) => escapeCsvCell(r[h])).join(','))].join('\n');
}

export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const firstLine = t.split(/\r?\n/)[0] ?? '';
  const delim = firstLine.includes('\t') ? '\t' : (firstLine.split(';').length > firstLine.split(',').length ? ';' : ',');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((x) => x.trim()));
}

export function obfuscate(s: string): string {
  // DEMO: mã hóa nhẹ để không lưu plain text; bản LIVE dùng mã hóa server-side.
  return 'enc:' + btoa(unescape(encodeURIComponent(s.split('').reverse().join(''))));
}
export function deobfuscate(s: string | null): string {
  if (!s || !s.startsWith('enc:')) return '';
  return decodeURIComponent(escape(atob(s.slice(4)))).split('').reverse().join('');
}
export function maskContact(s: string): string {
  if (s.length <= 4) return '••••';
  return s.slice(0, 2) + '•'.repeat(Math.max(3, s.length - 5)) + s.slice(-3);
}

import type { DB, Asset, RightsStatus, VideoJob } from './types';
import { GateError, Ctx, nowIso, uid, audit } from './util';
import { getProperty } from './property';

export const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
export const VIDEO_MIMES = ['video/mp4', 'video/quicktime'];
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
export const RATIOS: Record<string, { w: number; h: number; label: string }> = {
  '1:1': { w: 1080, h: 1080, label: 'Vuông 1:1 (1080×1080)' },
  '4:5': { w: 1080, h: 1350, label: 'Dọc 4:5 (1080×1350)' },
  '3:4': { w: 1080, h: 1440, label: 'Dọc 3:4 (1080×1440)' },
  '9:16': { w: 1080, h: 1920, label: 'Story/Reels 9:16 (1080×1920)' },
  '16:9': { w: 1920, h: 1080, label: 'Ngang 16:9 (1920×1080)' },
};
export const RIGHTS_LABELS: Record<RightsStatus, string> = { OWNED: 'Quí tự chụp/quay', OWNER_CONSENT: 'Chủ nhà đồng ý', DEMO_SAMPLE: 'Ảnh mẫu demo (không dùng đăng)', UNKNOWN: 'Chưa rõ quyền', NO_RIGHTS: 'Không có quyền' };
export const PRIVACY_CHECKLIST = ['CCCD/giấy tờ tùy thân', 'Sổ hồng/giấy tờ nhà', 'Tên/số điện thoại cá nhân', 'Mặt người', 'Biển số xe', 'Số nhà/địa chỉ chi tiết'];

/** Kiểm MIME thực bằng magic bytes – không tin đuôi file hay MIME khai báo. */
export function sniffMime(b: Uint8Array): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  if (b.length >= 12 && String.fromCharCode(...b.slice(4, 8)) === 'ftyp') {
    const brand = String.fromCharCode(...b.slice(8, 12));
    return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  return null;
}

export interface RegisterInput {
  propertyId: string; type: 'IMAGE' | 'VIDEO' | 'LOGO'; declaredMime: string; sniffedMime: string | null; sha256: string; bytes: number;
  width: number | null; height: number | null; durationMs: number | null; filename: string; source: string; capturedAt: string | null;
  rightsStatus: RightsStatus; privacyFlags: string[]; blobKey: string | null; thumbDataUrl?: string;
}

export function registerAsset(db: DB, ctx: Ctx, input: RegisterInput): { asset: Asset; existing: boolean; warnings: string[] } {
  const warnings: string[] = [];
  if (input.type !== 'LOGO') getProperty(db, input.propertyId);
  const allowed = input.type === 'VIDEO' ? VIDEO_MIMES : IMAGE_MIMES;
  if (!input.sniffedMime || !allowed.includes(input.sniffedMime)) {
    audit(db, ctx, 'asset.reject_mime', input.filename, `khai báo ${input.declaredMime}, thực tế ${input.sniffedMime ?? 'không xác định'}`);
    throw new GateError('MIME_MISMATCH', `Tệp “${input.filename}” không phải ${input.type === 'VIDEO' ? 'video MP4/MOV' : 'ảnh JPEG/PNG/WebP'} thật (MIME thực: ${input.sniffedMime ?? 'không xác định'}). Đã chặn.`, 400);
  }
  if (input.declaredMime && input.declaredMime !== input.sniffedMime && !(input.declaredMime === 'image/jpg' && input.sniffedMime === 'image/jpeg')) {
    audit(db, ctx, 'asset.reject_mime', input.filename, `khai báo ${input.declaredMime} ≠ thực tế ${input.sniffedMime}`);
    throw new GateError('MIME_SPOOF', `Đuôi/MIME khai báo (${input.declaredMime}) khác nội dung thực (${input.sniffedMime}). Đã chặn.`, 400);
  }
  const max = input.type === 'VIDEO' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (input.bytes > max) throw new GateError('FILE_TOO_LARGE', `Tệp vượt giới hạn ${Math.round(max / 1048576)} MB.`, 400);
  const same = db.assets.find((a) => a.sha256 === input.sha256 && a.propertyId === input.propertyId && !a.parentId);
  if (same) return { asset: same, existing: true, warnings: ['Tệp đã tồn tại (checksum trùng) – không tạo bản sao.'] };
  const other = db.assets.find((a) => a.sha256 === input.sha256 && a.propertyId !== input.propertyId);
  if (other) warnings.push(`Ảnh trùng checksum với căn khác (${db.properties.find((p) => p.id === other.propertyId)?.code}) – kiểm tra nguồn ảnh / nghi trùng nhà.`);
  const a: Asset = {
    id: uid('ast'), propertyId: input.propertyId, type: input.type, blobKey: input.blobKey, sha256: input.sha256, mime: input.sniffedMime, width: input.width, height: input.height,
    bytes: input.bytes, durationMs: input.durationMs, filename: input.filename.slice(0, 120), source: input.source, capturedAt: input.capturedAt, rightsStatus: input.rightsStatus,
    realPhotoProof: 'UNVERIFIED', privacyFlags: input.privacyFlags, privacyReviewed: false, status: 'REVIEW_REQUIRED', parentId: null, transform: null, snapshotRevision: null,
    order: db.assets.filter((x) => x.propertyId === input.propertyId && !x.parentId).length, thumbDataUrl: input.thumbDataUrl, createdAt: nowIso(ctx),
  };
  db.assets.push(a);
  audit(db, ctx, 'asset.upload', a.filename, `${a.type} ${a.mime} ${Math.round(a.bytes / 1024)}KB sha ${a.sha256.slice(0, 10)}`);
  return { asset: a, existing: false, warnings };
}

export function getAsset(db: DB, id: string): Asset {
  const a = db.assets.find((x) => x.id === id);
  if (!a) throw new GateError('NOT_FOUND', 'Không tìm thấy tệp.', 404);
  return a;
}

export function reviewAsset(db: DB, ctx: Ctx, id: string, input: { decision: 'APPROVED' | 'REJECTED'; realPhotoProof?: boolean; privacyReviewed?: boolean; rightsStatus?: RightsStatus; note?: string }) {
  const a = getAsset(db, id);
  if (input.rightsStatus) a.rightsStatus = input.rightsStatus;
  if (input.decision === 'APPROVED') {
    if (a.status === 'STALE') throw new GateError('ASSET_STALE', 'Ảnh chứa dữ kiện cũ – xuất bản mới theo dữ liệu hiện tại.', 422);
    if (a.type !== 'LOGO' && !['OWNED', 'OWNER_CONSENT'].includes(a.rightsStatus)) throw new GateError('ASSET_RIGHTS', `Chưa có quyền sử dụng (${RIGHTS_LABELS[a.rightsStatus]}). Không duyệt để đăng.`, 422);
    if (a.type !== 'LOGO' && !input.realPhotoProof && a.realPhotoProof !== 'VERIFIED') throw new GateError('REAL_PHOTO_PROOF', 'Cần xác nhận đây là ảnh/video thực tế đúng căn.', 422);
    if (a.privacyFlags.length && !input.privacyReviewed) throw new GateError('ASSET_PRIVACY', `Có cảnh báo riêng tư (${a.privacyFlags.join(', ')}). Tạo bản đã che rồi duyệt bản che, hoặc xác nhận đã kiểm tra.`, 422);
    if (a.privacyFlags.length && !a.parentId) throw new GateError('ASSET_PRIVACY', 'Ảnh gốc có thông tin riêng tư – chỉ duyệt bản dẫn xuất đã che.', 422);
    a.realPhotoProof = 'VERIFIED'; a.privacyReviewed = true; a.status = 'APPROVED';
  } else {
    a.status = 'REJECTED';
  }
  audit(db, ctx, `asset.${input.decision.toLowerCase()}`, a.filename, input.note ?? '');
  return a;
}

/** AC-19: ảnh của căn khác chỉ chuyển sang căn này khi xác minh liên kết. */
export function relinkAsset(db: DB, ctx: Ctx, assetId: string, propertyId: string, verifiedLink: boolean) {
  const a = getAsset(db, assetId);
  if (!verifiedLink) throw new GateError('LINK_NOT_VERIFIED', 'Ảnh thuộc căn khác – cần xác minh liên kết (đúng là cùng một căn) trước khi chuyển.', 422);
  const from = a.propertyId;
  a.propertyId = propertyId; a.status = 'REVIEW_REQUIRED';
  audit(db, ctx, 'asset.relink', a.filename, `${from} → ${propertyId} (đã xác minh liên kết)`);
  return a;
}

export function setCover(db: DB, ctx: Ctx, propertyId: string, assetId: string) {
  const p = getProperty(db, propertyId);
  const a = getAsset(db, assetId);
  if (a.propertyId !== p.id) throw new GateError('ASSET_WRONG_PROPERTY', 'Ảnh không thuộc căn này.', 422);
  if (a.status !== 'APPROVED' || a.type !== 'IMAGE') throw new GateError('ASSET_NOT_APPROVED', 'Chỉ chọn ảnh đã duyệt làm ảnh đại diện.', 422);
  p.coverAssetId = a.id; p.updatedAt = nowIso(ctx);
  audit(db, ctx, 'property.cover', p.code, a.filename);
  return p;
}

export function reorderAssets(db: DB, ctx: Ctx, propertyId: string, orderedIds: string[]) {
  orderedIds.forEach((id, i) => { const a = db.assets.find((x) => x.id === id && x.propertyId === propertyId); if (a) a.order = i; });
  audit(db, ctx, 'asset.reorder', propertyId, `${orderedIds.length} ảnh`);
}

export function suggestCover(db: DB, propertyId: string): Asset | null {
  const imgs = db.assets.filter((a) => a.propertyId === propertyId && a.type === 'IMAGE' && a.status === 'APPROVED' && !a.parentId);
  // gợi ý: ưu tiên ảnh ngang, độ phân giải cao nhất
  return imgs.sort((a, b) => ((b.width ?? 0) * (b.height ?? 0) * ((b.width ?? 0) >= (b.height ?? 0) ? 1.2 : 1)) - ((a.width ?? 0) * (a.height ?? 0) * ((a.width ?? 0) >= (a.height ?? 0) ? 1.2 : 1)))[0] ?? null;
}

export interface DerivativeInput { kind: 'crop' | 'watermark' | 'cover' | 'redact'; ratio?: string; width: number; height: number; detail: string; snapshotRevision?: number | null; sampleFlag?: boolean; sha256: string; bytes: number; blobKey: string; thumbDataUrl?: string; clearsPrivacy?: boolean }
export function registerDerivative(db: DB, ctx: Ctx, parentId: string, d: DerivativeInput): Asset {
  const parent = getAsset(db, parentId);
  if (parent.type !== 'IMAGE') throw new GateError('UNSUPPORTED', 'Chỉ tạo dẫn xuất cho ảnh.', 400);
  if (parent.status === 'REJECTED') throw new GateError('ASSET_REJECTED', 'Ảnh gốc đã bị từ chối.', 422);
  const a: Asset = {
    ...parent, id: uid('ast'), parentId: parent.id, blobKey: d.blobKey, sha256: d.sha256, bytes: d.bytes, width: d.width, height: d.height, mime: 'image/jpeg',
    filename: `${parent.filename.replace(/\.\w+$/, '')}_${d.kind}${d.ratio ? '_' + d.ratio.replace(':', 'x') : ''}.jpg`, status: 'REVIEW_REQUIRED',
    transform: { kind: d.kind, ratio: d.ratio, width: d.width, height: d.height, detail: d.detail }, snapshotRevision: d.snapshotRevision ?? parent.snapshotRevision ?? null,
    privacyFlags: d.clearsPrivacy ? [] : parent.privacyFlags, privacyReviewed: false, sampleFlag: d.sampleFlag || parent.sampleFlag, thumbDataUrl: d.thumbDataUrl, createdAt: nowIso(ctx),
    realPhotoProof: parent.realPhotoProof,
  };
  if (d.clearsPrivacy) a.privacyFlags = [];
  db.assets.push(a);
  audit(db, ctx, `asset.derivative.${d.kind}`, a.filename, `${d.width}×${d.height} ${d.detail}; gốc giữ nguyên, EXIF loại bỏ`);
  return a;
}

export function deleteDerivative(db: DB, ctx: Ctx, id: string) {
  const a = getAsset(db, id);
  if (!a.parentId) throw new GateError('ORIGINAL_PROTECTED', 'Không xóa ảnh gốc ở đây – chỉ xóa bản dẫn xuất.', 422);
  if (db.approvals.some((ap) => ap.status === 'ACTIVE' && ap.assetIds.includes(id))) throw new GateError('IN_USE', 'Bản dẫn xuất đang nằm trong bài đã duyệt.', 409);
  db.assets = db.assets.filter((x) => x.id !== id);
  audit(db, ctx, 'asset.derivative.delete', a.filename, '');
}

// ---------------- Video AI job (FR-25, P3) ----------------
export function createVideoJob(db: DB, ctx: Ctx, input: { assetId: string; storyboard: string; trimStart: number; trimEnd: number; subtitles: VideoJob['subtitles']; retryOf?: string | null }) {
  const a = getAsset(db, input.assetId);
  if (a.type !== 'VIDEO') throw new GateError('UNSUPPORTED', 'Chỉ áp dụng cho video.', 400);
  if (!['OWNED', 'OWNER_CONSENT'].includes(a.rightsStatus)) throw new GateError('ASSET_RIGHTS', 'Video chưa có quyền sử dụng.', 422);
  const dur = (a.durationMs ?? 0) / 1000;
  if (input.trimStart < 0 || input.trimEnd <= input.trimStart || (dur && input.trimEnd > dur + 0.01)) throw new GateError('INVALID_TRIM', 'Đoạn cắt không hợp lệ.', 400);
  const j: VideoJob = { id: uid('vjob'), assetId: a.id, storyboard: input.storyboard, trimStart: input.trimStart, trimEnd: input.trimEnd, subtitles: input.subtitles, state: 'QUEUED', subtitlesConfirmed: false, retryOf: input.retryOf ?? null, error: null, createdAt: nowIso(ctx) };
  db.videoJobs.unshift(j);
  audit(db, ctx, 'video_job.create', j.id, `${input.trimStart}s–${input.trimEnd}s, ${input.subtitles.length} phụ đề`);
  return j;
}
export function advanceVideoJob(db: DB, ctx: Ctx, id: string, simulateFail = false) {
  const j = db.videoJobs.find((x) => x.id === id);
  if (!j) throw new GateError('NOT_FOUND', 'Không tìm thấy job video.', 404);
  if (j.state === 'QUEUED') j.state = 'RUNNING';
  else if (j.state === 'RUNNING') { if (simulateFail) { j.state = 'FAILED'; j.error = 'Worker dựng video lỗi (giả lập) – video gốc giữ nguyên.'; } else j.state = 'PREVIEW_READY'; }
  else throw new GateError('INVALID_STATE', `Job ở trạng thái ${j.state}.`, 409);
  audit(db, ctx, 'video_job.advance', j.id, j.state);
  return j;
}
export function retryVideoJob(db: DB, ctx: Ctx, id: string) {
  const j = db.videoJobs.find((x) => x.id === id);
  if (!j || j.state !== 'FAILED') throw new GateError('INVALID_STATE', 'Chỉ thử lại job lỗi.', 409);
  return createVideoJob(db, ctx, { assetId: j.assetId, storyboard: j.storyboard, trimStart: j.trimStart, trimEnd: j.trimEnd, subtitles: j.subtitles, retryOf: j.id });
}
export function cancelVideoJob(db: DB, ctx: Ctx, id: string) {
  const j = db.videoJobs.find((x) => x.id === id);
  if (!j || !['QUEUED', 'RUNNING'].includes(j.state)) throw new GateError('INVALID_STATE', 'Chỉ hủy job đang chờ/đang chạy.', 409);
  j.state = 'CANCELLED';
  audit(db, ctx, 'video_job.cancel', j.id, '');
  return j;
}
export function confirmSubtitles(db: DB, ctx: Ctx, id: string) {
  const j = db.videoJobs.find((x) => x.id === id);
  if (!j || j.state !== 'PREVIEW_READY') throw new GateError('INVALID_STATE', 'Cần bản xem trước trước khi xác nhận phụ đề.', 409);
  j.subtitlesConfirmed = true;
  audit(db, ctx, 'video_job.confirm_subtitles', j.id, '');
  return j;
}

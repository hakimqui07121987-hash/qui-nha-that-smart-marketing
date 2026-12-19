// Dữ liệu mẫu chuẩn theo mục 8 của đặc tả. Mọi nhà, ảnh, khách, số KPI đều là GIẢ LẬP. Không seed số điện thoại cá nhân.
import type { DB, CrmSourceRecord, ChannelKind, Lead, Followup } from './types';
import { Ctx, addDays, addMinutes, vnLocalToIso, isoToVnLocal } from './util';
import { createProperty, submitVerification, VERIFICATION_ITEMS, stopMarketing } from './property';
import { createContent, validateVersion, approveVersion, submitForReview, createFacebookPair, rejectVersion } from './content';
import { upsertTarget, connectMockTarget, createSchedule, runWorkerTick, manualConfirm, resolvePostAction } from './schedule';
import { createLead } from './leads';
import { recordMetric } from './analytics';

export const SCHEMA_VERSION = 4;

export function emptyDb(): DB {
  return {
    schemaVersion: SCHEMA_VERSION,
    workspace: { id: 'ws_demo', name: 'Quí Nhà Thật – DEMO', mode: 'DEMO', timezone: 'Asia/Ho_Chi_Minh' },
    user: { id: 'usr_owner', name: 'CEO Quí', role: 'OWNER' },
    properties: [], snapshots: [], privates: [], verifications: [], imports: [], duplicates: [], assets: [], contents: [], versions: [], approvals: [],
    targets: [], jobs: [], posts: [], tasks: [], leads: [], followups: [], metrics: [], costs: [], aiRuns: [], audit: [], outbox: [], processedEvents: [],
    notifications: [], crmSource: [], savedFilters: [], videoJobs: [], counters: {},
    brand: {
      name: 'Quí Nhà Thật', slogan: 'Nhà thật, giá trị thật, an cư trọn đời.', publicPhone: '0985925315', publicEmail: '', approvedLogoAssetId: null,
      watermarkPosition: 'BOTTOM_RIGHT', watermarkOpacity: 0.7, watermarkScale: 0.18, verificationDays: 30, monthlyBudgetVnd: 2_000_000, hashtagCount: 6,
      priorityWeights: { segment: 30, freshness: 20, demand: 20, photos: 15, readiness: 15 },
    },
  };
}

const SAMPLE = [
  { crm: 'CRM-001', code: 'QNT-001', title: 'Nhà 1 trệt 2 lầu hẻm 5m Tam Bình', area: 'Tam Bình', type: 'Nhà phố hẻm', price: 4_850_000_000, land: 65, bed: 3, bath: 3, floors: 3, alley: 5, cond: 'Kết cấu chắc, sân trước để 2 xe máy, phòng ngủ có cửa sổ', draw: 'Hẻm cụt cuối hẻm; mặt tiền cần sơn lại', legal: 'Sổ hồng riêng, hoàn công đủ', loc: 'Gần chợ Tam Bình, TP. Thủ Đức' },
  { crm: 'CRM-002', code: 'QNT-002', title: 'Nhà 4 phòng ngủ Tam Phú', area: 'Tam Phú', type: 'Nhà hẻm xe hơi', price: 5_700_000_000, land: 72, bed: 4, bath: 4, floors: 3, alley: 4.5, cond: 'Xây 2020, hẻm xe hơi vào tận nhà', draw: 'Hướng Tây nắng chiều', legal: 'Sổ hồng riêng', loc: 'Khu dân cư Tam Phú, TP. Thủ Đức' },
  { crm: 'CRM-003', code: 'QNT-003', title: 'Nhà nhỏ hẻm 3m Bình Chiểu', area: 'Bình Chiểu', type: 'Nhà phố hẻm', price: 3_900_000_000, land: 54, bed: 2, bath: 2, floors: 2, alley: 3, cond: 'Nhà 1 trệt 1 lầu, ở ngay', draw: 'Hẻm 3m chỉ ba gác; nhà cũ cần sửa bếp', legal: 'Sổ hồng riêng', loc: 'Gần Tỉnh lộ 43, Bình Chiểu' },
  { crm: 'CRM-004', code: 'QNT-004', title: 'Nhà Hiệp Bình (chưa xác minh)', area: 'Hiệp Bình', type: 'Nhà hẻm xe hơi', price: 6_200_000_000, land: 80, bed: 3, bath: 3, floors: 3, alley: 5, cond: 'Chủ báo nhà mới sơn', draw: '', legal: 'Chủ báo sổ hồng riêng – chưa rà soát', loc: 'Hiệp Bình, TP. Thủ Đức' },
  { crm: 'CRM-005', code: 'QNT-005', title: 'Nhà hẻm Linh Đông gần Phạm Văn Đồng', area: 'Linh Đông', type: 'Nhà phố hẻm', price: 4_400_000_000, land: 58, bed: 3, bath: 2, floors: 3, alley: 3.5, cond: 'Đường vào thông, gần trục Phạm Văn Đồng', draw: 'Có lộ giới phía trước cần kiểm tra khi xin phép xây mới', legal: 'Sổ hồng riêng', loc: 'Linh Đông, TP. Thủ Đức' },
  { crm: 'CRM-006', code: 'QNT-006', title: 'Nhà Tam Bình 5,15 tỷ', area: 'Tam Bình', type: 'Nhà phố hẻm', price: 5_150_000_000, land: 70, bed: 4, bath: 3, floors: 3, alley: 4, cond: 'Nhà đẹp, nội thất cơ bản', draw: 'Tóp hậu nhẹ', legal: 'Sổ hồng riêng', loc: 'Tam Bình, TP. Thủ Đức' },
];

export function crmSeed(): CrmSourceRecord[] {
  const base: CrmSourceRecord[] = SAMPLE.map((s) => ({
    crmPropertyId: s.crm, revision: 1, code: s.code, title: s.title, area: s.area, propertyType: s.type, priceVnd: s.price, landM2: s.land, bedrooms: s.bed, bathrooms: s.bath,
    floors: s.floors, alleyMinM: s.alley, condition: s.cond, drawbacks: s.draw, legalSummary: s.legal, publicLocation: s.loc, availability: s.code === 'QNT-006' ? 'DEPOSITED' : 'AVAILABLE',
  }));
  base.push({ crmPropertyId: 'CRM-007', revision: 1, code: 'QNT-007', title: 'Nhà mới nhận Tam Phú (từ CRM)', area: 'Tam Phú', propertyType: 'Nhà phố hẻm', priceVnd: 4_200_000_000, landM2: 50, bedrooms: 2, bathrooms: 2, floors: 2, alleyMinM: 3.5, condition: 'Chủ mới ký gửi', drawbacks: 'Chưa khảo sát', legalSummary: 'Chủ báo sổ hồng riêng', publicLocation: 'Tam Phú, TP. Thủ Đức', availability: 'AVAILABLE' });
  return base;
}

/** Ảnh minh họa (không phải ảnh thật của căn) – luôn gắn nhãn, bị chặn khi đăng vì quyền DEMO_SAMPLE. */
const ILLUSTRATIONS: Record<string, string[]> = {
  'QNT-001': ['house-01', 'house-02-living', 'house-03-kitchen', 'house-04-bedroom', 'house-05-stairs', 'house-06-balcony'],
  'QNT-002': ['facade-a', 'house-02-living'],
  'QNT-003': ['facade-b', 'house-03-kitchen'],
  'QNT-004': ['facade-a'],
  'QNT-005': ['facade-b', 'house-04-bedroom'],
  'QNT-006': ['house-01'],
};

function addIllustrations(db: DB, propertyId: string, code: string, at: string) {
  (ILLUSTRATIONS[code] ?? []).forEach((file, i) => {
    db.assets.push({
      id: `ast_${code.toLowerCase().replace('-', '')}_${i + 1}`, propertyId, type: 'IMAGE', blobKey: null, sha256: `minh-hoa-${code}-${i + 1}`, mime: 'image/jpeg', width: 680, height: 620,
      bytes: 40_000, durationMs: null, filename: `${code}_0${i + 1}.jpg`, source: 'Ảnh minh họa', capturedAt: null, rightsStatus: 'DEMO_SAMPLE', realPhotoProof: 'UNVERIFIED',
      privacyFlags: [], privacyReviewed: false, status: 'REVIEW_REQUIRED', parentId: null, transform: null, snapshotRevision: null, sampleFlag: false, order: i,
      thumbDataUrl: `/demo/${file}.jpg`, createdAt: at,
    });
  });
}

/** Khách mẫu: bí danh, không có số điện thoại/email. */
const LEADS: { name: string; ch: 'fb' | 'zalo' | 'tiktok' | 'web'; area: string; budget: number; bed: number; heat: 'HOT' | 'WARM' | 'COLD'; next: string; today?: boolean }[] = [
  { name: 'A', ch: 'fb', area: 'Tam Bình', budget: 5_000_000_000, bed: 3, heat: 'HOT', next: 'Hẹn tư vấn', today: true },
  { name: 'B', ch: 'tiktok', area: 'Linh Xuân', budget: 4_200_000_000, bed: 3, heat: 'WARM', next: 'Gửi thông tin nhà', today: true },
  { name: 'C', ch: 'web', area: 'Hiệp Bình', budget: 6_800_000_000, bed: 4, heat: 'COLD', next: 'Xác nhận nhu cầu' },
  { name: 'D', ch: 'zalo', area: 'Thủ Đức', budget: 7_000_000_000, bed: 4, heat: 'WARM', next: 'Gọi trao đổi' },
  { name: 'E', ch: 'fb', area: 'Bình Chiểu', budget: 5_500_000_000, bed: 3, heat: 'HOT', next: 'Hẹn xem nhà', today: true },
  { name: 'F', ch: 'zalo', area: 'Tam Phú', budget: 5_800_000_000, bed: 4, heat: 'WARM', next: 'Xác nhận nhu cầu', today: true },
  { name: 'G', ch: 'fb', area: 'Linh Đông', budget: 4_500_000_000, bed: 3, heat: 'WARM', next: 'Gọi trao đổi', today: true },
  { name: 'H', ch: 'fb', area: 'Tam Bình', budget: 4_900_000_000, bed: 3, heat: 'HOT', next: 'Hẹn xem nhà' },
  { name: 'I', ch: 'zalo', area: 'Hiệp Bình Chánh', budget: 6_000_000_000, bed: 3, heat: 'COLD', next: 'Gửi thông tin nhà' },
  { name: 'K', ch: 'fb', area: 'Bình Chiểu', budget: 3_900_000_000, bed: 2, heat: 'WARM', next: 'Gọi trao đổi' },
  { name: 'L', ch: 'tiktok', area: 'Tam Phú', budget: 5_200_000_000, bed: 3, heat: 'COLD', next: 'Xác nhận nhu cầu' },
  { name: 'M', ch: 'fb', area: 'Linh Đông', budget: 4_400_000_000, bed: 3, heat: 'HOT', next: 'Hẹn tư vấn' },
  { name: 'N', ch: 'zalo', area: 'Tam Bình', budget: 5_100_000_000, bed: 3, heat: 'WARM', next: 'Gửi thông tin nhà' },
  { name: 'O', ch: 'fb', area: 'Gò Vấp', budget: 6_500_000_000, bed: 4, heat: 'COLD', next: 'Xác nhận nhu cầu' },
  { name: 'P', ch: 'fb', area: 'Hiệp Bình Phước', budget: 5_600_000_000, bed: 3, heat: 'WARM', next: 'Gọi trao đổi' },
  { name: 'Q', ch: 'zalo', area: 'Linh Tây', budget: 4_100_000_000, bed: 2, heat: 'COLD', next: 'Gửi thông tin nhà' },
  { name: 'R', ch: 'fb', area: 'Tam Bình', budget: 4_850_000_000, bed: 3, heat: 'HOT', next: 'Hẹn xem nhà' },
  { name: 'S', ch: 'web', area: 'Tam Phú', budget: 5_700_000_000, bed: 4, heat: 'WARM', next: 'Hẹn tư vấn' },
  { name: 'T', ch: 'zalo', area: 'Bình Chiểu', budget: 3_800_000_000, bed: 2, heat: 'WARM', next: 'Gọi trao đổi' },
  { name: 'U', ch: 'fb', area: 'Linh Chiểu', budget: 4_600_000_000, bed: 3, heat: 'COLD', next: 'Xác nhận nhu cầu' },
  { name: 'V', ch: 'tiktok', area: 'Tam Bình', budget: 5_000_000_000, bed: 3, heat: 'HOT', next: 'Hẹn tư vấn' },
  { name: 'X', ch: 'fb', area: 'Bình Thạnh', budget: 6_300_000_000, bed: 3, heat: 'WARM', next: 'Gửi thông tin nhà' },
  { name: 'Y', ch: 'zalo', area: 'Hiệp Bình', budget: 6_100_000_000, bed: 3, heat: 'WARM', next: 'Gọi trao đổi' },
  { name: 'Z', ch: 'fb', area: 'Tam Phú', budget: 5_300_000_000, bed: 3, heat: 'COLD', next: 'Xác nhận nhu cầu' },
  { name: 'AA', ch: 'fb', area: 'Linh Đông', budget: 4_300_000_000, bed: 3, heat: 'HOT', next: 'Hẹn xem nhà' },
  { name: 'AB', ch: 'zalo', area: 'Tam Bình', budget: 4_700_000_000, bed: 3, heat: 'WARM', next: 'Gửi thông tin nhà' },
  { name: 'AC', ch: 'tiktok', area: 'Bình Chiểu', budget: 4_000_000_000, bed: 2, heat: 'WARM', next: 'Gọi trao đổi' },
  { name: 'AD', ch: 'fb', area: 'Hiệp Bình Chánh', budget: 6_400_000_000, bed: 4, heat: 'COLD', next: 'Xác nhận nhu cầu' },
  { name: 'AE', ch: 'fb', area: 'Tam Bình', budget: 5_000_000_000, bed: 3, heat: 'HOT', next: 'Hẹn tư vấn' },
  { name: 'AG', ch: 'zalo', area: 'Linh Xuân', budget: 4_200_000_000, bed: 3, heat: 'COLD', next: 'Gửi thông tin nhà' },
  { name: 'AH', ch: 'zalo', area: 'Tam Phú', budget: 5_900_000_000, bed: 4, heat: 'WARM', next: 'Gọi trao đổi' },
  { name: 'AK', ch: 'fb', area: 'Gò Vấp', budget: 6_900_000_000, bed: 4, heat: 'HOT', next: 'Hẹn xem nhà' },
];
const NEXT_TYPE: Record<string, Followup['type']> = { 'Hẹn tư vấn': 'CONSULT', 'Gửi thông tin nhà': 'OTHER', 'Xác nhận nhu cầu': 'CALL', 'Gọi trao đổi': 'CALL', 'Hẹn xem nhà': 'VIEWING' };
const HEAT_INPUT = {
  HOT: { readiness: 'READY_TO_VIEW', financeFit: 'YES', timeline: 'Trong tháng này' },
  WARM: { readiness: 'RESEARCHING', financeFit: 'YES', timeline: '1-3 tháng' },
  COLD: { readiness: 'JUST_BROWSING', financeFit: 'UNKNOWN', timeline: 'Chưa rõ' },
} as const;

export function createSeed(now: Date): DB {
  const db = emptyDb();
  db.crmSource = crmSeed();
  const t0 = new Date(now.getTime() - 12 * 86400000);
  const c0: Ctx = { now: t0, actor: 'seed' };
  const at = (days: number, minutes = 0): Ctx => ({ now: new Date(t0.getTime() + days * 86400000 + minutes * 60000), actor: 'seed' });
  const ids: Record<string, string> = {};
  for (const s of SAMPLE) {
    const { property } = createProperty(db, c0, {
      crmPropertyId: s.crm, code: s.code, title: s.title, area: s.area, propertyType: s.type, priceVnd: s.price, landM2: s.land, bedrooms: s.bed, bathrooms: s.bath, floors: s.floors,
      alleyMinM: s.alley, condition: s.cond, drawbacks: s.draw, legalSummary: s.legal, publicLocation: s.loc, source: 'SEED', status: 'PENDING_VERIFICATION', tags: ['demo'],
      exactAddress: `Địa chỉ giả lập ${s.code}`, ownerRef: `Chủ nhà giả lập ${s.code}`,
    }, { skipDuplicateCheck: true });
    ids[s.code] = property.id;
    addIllustrations(db, property.id, s.code, now.toISOString());
  }
  db.counters['QNT'] = 6;
  for (const code of ['QNT-001', 'QNT-002', 'QNT-005', 'QNT-006']) {
    submitVerification(db, c0, ids[code], VERIFICATION_ITEMS.map((it) => ({ key: it.key, result: 'PASS' as const, evidenceRef: `Hồ sơ nội bộ ${code}/${it.key} (demo)`, note: 'Dữ liệu giả lập' })), true);
  }
  // QNT-003 đạt cổng nhưng khảo sát sắp hết hạn → "Cần rà soát".
  submitVerification(db, c0, ids['QNT-003'], VERIFICATION_ITEMS.map((it) => ({ key: it.key, result: 'PASS' as const, evidenceRef: `Hồ sơ nội bộ QNT-003/${it.key} (demo)`, note: 'Dữ liệu giả lập', expiresAt: it.key === 'survey' ? addDays(now.toISOString(), 5) : undefined })), true);
  submitVerification(db, c0, ids['QNT-004'], [{ key: 'owner_consent', result: 'PASS', evidenceRef: 'Tin nhắn chủ đồng ý (demo)' }, { key: 'price', result: 'PENDING', note: 'Chờ chủ xác nhận giá' }], true);

  // Kênh mẫu: Fanpage/TikTok/Website thủ công; Zalo/YouTube/Tin BĐS mô phỏng (sandbox, không đăng thật).
  const fanpage = upsertTarget(db, c0, { platform: 'facebook_page', displayName: 'Facebook Fanpage mẫu', url: 'https://www.facebook.com/', maxPerDay: 3, cooldownMinutes: 240 });
  const zalo = upsertTarget(db, c0, { platform: 'zalo_personal', displayName: 'Zalo nhật ký mẫu', maxPerDay: 3, cooldownMinutes: 360, mode: 'MOCK' });
  connectMockTarget(db, c0, zalo.id);
  const tiktok = upsertTarget(db, c0, { platform: 'tiktok', displayName: 'TikTok mẫu', maxPerDay: 2, cooldownMinutes: 720 });
  const youtube = upsertTarget(db, c0, { platform: 'youtube', displayName: 'YouTube mẫu', maxPerDay: 5, cooldownMinutes: 60, mode: 'MOCK' });
  connectMockTarget(db, c0, youtube.id);
  const website = upsertTarget(db, c0, { platform: 'website', displayName: 'Website mẫu', maxPerDay: 5, cooldownMinutes: 0 });
  const bds = upsertTarget(db, c0, { platform: 'classifieds', displayName: 'Tin BĐS mẫu', maxPerDay: 3, cooldownMinutes: 1440, mode: 'MOCK' });
  connectMockTarget(db, c0, bds.id);
  const group = upsertTarget(db, c0, { platform: 'facebook_group', displayName: 'Nhóm Nhà phố Thủ Đức (mẫu)', url: 'https://www.facebook.com/groups/', area: 'TP. Thủ Đức', rules: 'Mỗi thành viên 1 tin/ngày, không spam, ghi rõ giá', maxPerDay: 1, cooldownMinutes: 1440 });
  const allTargets = [fanpage, zalo, tiktok, youtube, website, bds, group].map((t) => t.id);

  const approve = (code: string, channelKind: ChannelKind, scope: string[], style = 'chan_thanh') => {
    const r = createContent(db, c0, { purpose: 'SALE', propertyId: ids[code], channelKind, style, audience: 'Gia đình cần nhà ở thật' });
    const val = validateVersion(db, r.version.id, t0, scope);
    approveVersion(db, c0, r.version.id, { validationDigest: val.digest, scopeTargetIds: scope, confirm: true });
    return r;
  };

  // Nội dung QNT-001: cặp Fanpage + nhóm, bản Zalo và TikTok (đã duyệt)
  const [fbPage, fbGroup] = createFacebookPair(db, c0, ids['QNT-001'], 'chan_thanh', 'Gia đình trẻ cần nhà ở thật');
  for (const [r, scope] of [[fbPage, allTargets], [fbGroup, [group.id]]] as const) {
    const val = validateVersion(db, r.version.id, t0, [...scope]);
    approveVersion(db, c0, r.version.id, { validationDigest: val.digest, scopeTargetIds: [...scope], confirm: true });
  }
  const zalo1 = approve('QNT-001', 'zalo_personal', [zalo.id], 'ngan_gon');
  const tiktok1 = approve('QNT-001', 'tiktok', [tiktok.id]);
  const tiktok2 = approve('QNT-002', 'tiktok', [tiktok.id]);
  const web2 = approve('QNT-002', 'website', [website.id]);
  const fb3 = approve('QNT-003', 'facebook_page', [fanpage.id]);
  const zalo5 = approve('QNT-005', 'zalo_personal', [zalo.id], 'ngan_gon');
  const fb6 = approve('QNT-006', 'facebook_page', [fanpage.id]);
  // Bản nháp / chờ duyệt
  const zaloDraft = createContent(db, c0, { purpose: 'SALE', propertyId: ids['QNT-002'], channelKind: 'zalo_personal', style: 'ngan_gon' });
  submitForReview(db, c0, zaloDraft.version.id);
  createContent(db, c0, { purpose: 'SALE', propertyId: ids['QNT-005'], channelKind: 'tiktok', durationSec: 40 });

  // Lịch sử đăng (theo thứ tự POST-001…006)
  const sched = (ctx: Ctx, versionId: string, targetId: string, minutes: number) => createSchedule(db, c0, { versionId, targetId, scheduledAt: addMinutes(ctx.now.toISOString(), minutes) }).job;
  const j1 = sched(at(0), fbPage.version.id, fanpage.id, 60);
  const j2 = sched(at(0), tiktok2.version.id, tiktok.id, 120);
  const j3 = sched(at(1), fb3.version.id, fanpage.id, 60);
  const j4 = sched(at(2), zalo5.version.id, zalo.id, 60);
  const j5 = sched(at(3), fb6.version.id, fanpage.id, 60);
  const j6 = sched(at(3), web2.version.id, website.id, 90);
  runWorkerTick(db, at(0, 180));
  const p1 = manualConfirm(db, at(0, 185), j1.id, { externalUrl: 'https://www.facebook.com/quinhathat.demo/posts/demo-001', confirmedBySession: true }).post;
  const p2 = manualConfirm(db, at(0, 190), j2.id, { externalUrl: 'https://www.tiktok.com/@quinhathat.demo/video/demo-002', confirmedBySession: true }).post;
  runWorkerTick(db, at(1, 120));
  const p3 = manualConfirm(db, at(1, 125), j3.id, { externalUrl: 'https://www.facebook.com/quinhathat.demo/posts/demo-003', confirmedBySession: true }).post;
  runWorkerTick(db, at(2, 120));
  const p4 = db.posts.find((p) => p.jobId === j4.id)!;
  runWorkerTick(db, at(3, 180));
  const p5 = manualConfirm(db, at(3, 185), j5.id, { externalUrl: 'https://www.facebook.com/quinhathat.demo/posts/demo-005', confirmedBySession: true }).post;
  const p6 = manualConfirm(db, at(3, 190), j6.id, { externalUrl: 'https://quinhathat.example/nha/qnt-002', confirmedBySession: true }).post;
  resolvePostAction(db, at(6), p3.id, 'REMOVED', 'Gỡ bài mẫu để thay bằng bản ảnh mới (ghi chú demo)');

  // Số liệu MÔ PHỎNG (nguồn MOCK) – chỉ để minh họa biểu đồ, không tính là số liệu thực.
  const mock = (postId: string, views: number, inter: number) => {
    recordMetric(db, at(5), { postId, metric: 'views', kind: 'CUMULATIVE', value: views, observedAt: at(5).now.toISOString(), source: 'MOCK' });
    recordMetric(db, at(5), { postId, metric: 'interactions', kind: 'CUMULATIVE', value: inter, observedAt: at(5).now.toISOString(), source: 'MOCK' });
  };
  mock(p5.id, 168, 21); mock(p4.id, 112, 14); mock(p2.id, 96, 17); mock(p6.id, 64, 6);

  // 32 khách mẫu: Facebook 16 · Zalo 10 · TikTok 4 · Website 2
  const postFor = { fb: [p1, p5, p3], zalo: [p4], tiktok: [p2], web: [p6] };
  const counts = { fb: 0, zalo: 0, tiktok: 0, web: 0 };
  const src: Record<string, Lead['source']> = { fb: 'facebook_page', zalo: 'zalo_personal', tiktok: 'tiktok', web: 'website' };
  const todayVn = isoToVnLocal(now.toISOString()).slice(0, 10);
  LEADS.forEach((x, i) => {
    const posts = postFor[x.ch];
    const post = posts[counts[x.ch]++ % posts.length];
    const lctx: Ctx = { now: new Date(Math.min(t0.getTime() + 4 * 86400000 + i * 7 * 3600000, now.getTime() - 3600000)), actor: 'seed' };
    const { lead } = createLead(db, lctx, {
      alias: `Khách mẫu ${x.name}`, consent: false, consentSource: '', source: src[x.ch], postId: post.id, budgetVnd: x.budget, areaWanted: x.area, bedroomsWanted: x.bed,
      ...HEAT_INPUT[x.heat], note: 'Khách mẫu (dữ liệu giả lập)',
    });
    lead.code = `KH-M${String(i + 1).padStart(3, '0')}`;
    if (x.next === 'Hẹn xem nhà') lead.stage = 'VIEWING';
    else if (x.heat !== 'COLD') lead.stage = 'QUALIFIED';
    const fu = db.followups.find((f) => f.leadId === lead.id)!;
    fu.type = NEXT_TYPE[x.next]; fu.note = x.next;
    fu.dueAt = x.today ? vnLocalToIso(`${todayVn}T${['09:30', '10:30', '14:00', '15:30', '16:30'][i % 5]}`) : addDays(now.toISOString(), 1 + (i % 6));
  });

  // QNT-006 đã cọc → khóa lịch, bài cần gỡ
  stopMarketing(db, { now: new Date(now.getTime() - 2 * 86400000) }, ids['QNT-006'], 'DEPOSITED', 'Chủ báo khách đã cọc (demo)', true);

  // Bài QNT-001 r3 chờ duyệt: giá trong bài 4,5 tỷ ≠ giá CRM 4,85 tỷ → bị chặn, chờ chỉnh sửa.
  const rv = createContent(db, at(9), {
    purpose: 'SALE', propertyId: ids['QNT-001'], channelKind: 'facebook_page', style: 'ngan_gon',
    draft: {
      title: 'NHÀ PHỐ TAM BÌNH',
      body: 'Bán nhà phố tại Tam Bình, Thủ Đức. Diện tích 65 m², kết cấu 1 trệt 2 lầu, gồm 3 phòng ngủ, phòng khách thoáng, bếp rộng. Hẻm trước nhà 5m, xe hơi ra vào thoải mái, khu dân cư an ninh, gần chợ và trường học.\nNhược điểm cần biết: hẻm cụt cuối hẻm, mặt tiền cần sơn lại.\nGiá: 4,5 tỷ',
      hashtags: ['#QuiNhaThat', '#TamBinh'],
    },
  });
  submitForReview(db, at(9), rv.version.id);
  const v2 = rejectVersion(db, at(9, 30), rv.version.id, 'Bổ sung nhược điểm quan trọng của căn');
  submitForReview(db, at(10), v2.id);
  const v3 = rejectVersion(db, at(10, 30), v2.id, 'Ảnh chưa duyệt quyền sử dụng');
  submitForReview(db, at(11), v3.id);

  // Lịch hôm nay (07:00 Facebook · 09:00 Zalo · 11:30 TikTok · 19:00 Facebook) và các ngày tới
  const day = (d: number, hm: string) => vnLocalToIso(isoToVnLocal(addDays(now.toISOString(), d)).slice(0, 10) + 'T' + hm);
  const startToday: Ctx = { now: new Date(new Date(day(0, '00:00')).getTime() + 60000), actor: 'seed' };
  createSchedule(db, startToday, { versionId: fbPage.version.id, targetId: fanpage.id, scheduledAt: day(0, '07:00') });
  createSchedule(db, startToday, { versionId: zalo1.version.id, targetId: zalo.id, scheduledAt: day(0, '09:00') });
  createSchedule(db, startToday, { versionId: tiktok1.version.id, targetId: tiktok.id, scheduledAt: day(0, '11:30') });
  createSchedule(db, startToday, { versionId: fbPage.version.id, targetId: fanpage.id, scheduledAt: day(0, '19:00') });
  createSchedule(db, startToday, { versionId: fbGroup.version.id, targetId: group.id, scheduledAt: day(1, '19:00') });
  createSchedule(db, startToday, { versionId: fbPage.version.id, targetId: youtube.id, scheduledAt: day(1, '10:00') });
  createSchedule(db, startToday, { versionId: fbPage.version.id, targetId: fanpage.id, scheduledAt: day(2, '09:00') });
  createSchedule(db, startToday, { versionId: zalo1.version.id, targetId: zalo.id, scheduledAt: day(3, '20:00') });

  db.audit.unshift({ id: 'aud_seed', at: now.toISOString(), actor: 'system', action: 'seed.demo', resource: 'workspace DEMO', detail: 'Nạp dữ liệu mẫu giả lập (QNT-001…006, 7 đích mẫu, 6 tin, 32 khách mẫu bí danh)', correlationId: 'seed' });
  db.notifications = db.notifications.slice(0, 5);
  return db;
}

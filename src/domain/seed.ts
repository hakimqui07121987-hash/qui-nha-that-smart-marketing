// Dữ liệu mẫu chuẩn theo mục 8 của đặc tả. Mọi nhà, ảnh, khách, số KPI đều là GIẢ LẬP. Không seed số điện thoại cá nhân.
import type { DB, CrmSourceRecord } from './types';
import { Ctx, addDays, addMinutes, vnLocalToIso, isoToVnLocal } from './util';
import { createProperty, submitVerification, VERIFICATION_ITEMS, stopMarketing } from './property';
import { createContent, validateVersion, approveVersion, submitForReview, createFacebookPair } from './content';
import { upsertTarget, connectMockTarget, createSchedule, runWorkerTick, manualConfirm } from './schedule';
import { createLead } from './leads';
import { recordMetric, addCost } from './analytics';

export const SCHEMA_VERSION = 3;

export function emptyDb(): DB {
  return {
    schemaVersion: SCHEMA_VERSION,
    workspace: { id: 'ws_demo', name: 'Quí Nhà Thật – DEMO', mode: 'DEMO', timezone: 'Asia/Ho_Chi_Minh' },
    user: { id: 'usr_owner', name: 'CEO Quí (demo)', role: 'OWNER' },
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
  { crm: 'CRM-004', code: 'QNT-004', title: 'Nhà Hiệp Bình (chưa xác minh)', area: 'Hiệp Bình Chánh', type: 'Nhà hẻm xe hơi', price: 6_200_000_000, land: 68, bed: 3, bath: 3, floors: 3, alley: 5, cond: 'Chủ báo nhà mới sơn', draw: '', legal: 'Chủ báo sổ hồng riêng – chưa rà soát', loc: 'Hiệp Bình Chánh, TP. Thủ Đức' },
  { crm: 'CRM-005', code: 'QNT-005', title: 'Nhà hẻm Linh Đông gần Phạm Văn Đồng', area: 'Linh Đông', type: 'Nhà phố hẻm', price: 4_400_000_000, land: 52, bed: 3, bath: 2, floors: 3, alley: 3.5, cond: 'Đường vào thông, gần trục Phạm Văn Đồng', draw: 'Có lộ giới phía trước cần kiểm tra khi xin phép xây mới', legal: 'Sổ hồng riêng', loc: 'Linh Đông, TP. Thủ Đức' },
  { crm: 'CRM-006', code: 'QNT-006', title: 'Nhà Tam Bình 5,15 tỷ', area: 'Tam Bình', type: 'Nhà phố hẻm', price: 5_150_000_000, land: 60, bed: 3, bath: 3, floors: 3, alley: 4, cond: 'Nhà đẹp, nội thất cơ bản', draw: 'Tóp hậu nhẹ', legal: 'Sổ hồng riêng', loc: 'Tam Bình, TP. Thủ Đức' },
];

export function crmSeed(): CrmSourceRecord[] {
  const base: CrmSourceRecord[] = SAMPLE.map((s) => ({
    crmPropertyId: s.crm, revision: 1, code: s.code, title: s.title, area: s.area, propertyType: s.type, priceVnd: s.price, landM2: s.land, bedrooms: s.bed, bathrooms: s.bath,
    floors: s.floors, alleyMinM: s.alley, condition: s.cond, drawbacks: s.draw, legalSummary: s.legal, publicLocation: s.loc, availability: s.code === 'QNT-006' ? 'DEPOSITED' : 'AVAILABLE',
  }));
  base.push({ crmPropertyId: 'CRM-007', revision: 1, code: 'QNT-007', title: 'Nhà mới nhận Tam Phú (từ CRM)', area: 'Tam Phú', propertyType: 'Nhà phố hẻm', priceVnd: 4_200_000_000, landM2: 50, bedrooms: 2, bathrooms: 2, floors: 2, alleyMinM: 3.5, condition: 'Chủ mới ký gửi', drawbacks: 'Chưa khảo sát', legalSummary: 'Chủ báo sổ hồng riêng', publicLocation: 'Tam Phú, TP. Thủ Đức', availability: 'AVAILABLE' });
  return base;
}

function sampleSvg(label: string, hue: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360"><rect width="480" height="360" fill="hsl(${hue},35%,88%)"/><path d="M120 250 L240 140 L360 250 Z" fill="hsl(${hue},40%,60%)"/><rect x="160" y="250" width="160" height="70" fill="hsl(${hue},40%,45%)"/><rect x="0" y="0" width="480" height="48" fill="#0b2a4a"/><text x="240" y="31" font-family="Arial" font-size="18" fill="#fff" text-anchor="middle">ẢNH MẪU DEMO – KHÔNG DÙNG ĐĂNG BÁN</text><text x="240" y="345" font-family="Arial" font-size="16" fill="#0b2a4a" text-anchor="middle">${label}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function createSeed(now: Date): DB {
  const db = emptyDb();
  db.crmSource = crmSeed();
  const t0 = new Date(now.getTime() - 12 * 86400000);
  const c0: Ctx = { now: t0, actor: 'seed' };
  const ids: Record<string, string> = {};
  for (const s of SAMPLE) {
    const { property } = createProperty(db, c0, {
      crmPropertyId: s.crm, code: s.code, title: s.title, area: s.area, propertyType: s.type, priceVnd: s.price, landM2: s.land, bedrooms: s.bed, bathrooms: s.bath, floors: s.floors,
      alleyMinM: s.alley, condition: s.cond, drawbacks: s.draw, legalSummary: s.legal, publicLocation: s.loc, source: 'SEED', status: 'PENDING_VERIFICATION', tags: ['demo'],
      exactAddress: `Địa chỉ giả lập ${s.code}`, ownerRef: `Chủ nhà giả lập ${s.code}`,
    }, { skipDuplicateCheck: true });
    ids[s.code] = property.id;
  }
  db.counters['QNT'] = 6;
  for (const code of ['QNT-001', 'QNT-002', 'QNT-003', 'QNT-005', 'QNT-006']) {
    submitVerification(db, c0, ids[code], VERIFICATION_ITEMS.map((it) => ({ key: it.key, result: 'PASS' as const, evidenceRef: `Hồ sơ nội bộ ${code}/${it.key} (demo)`, note: 'Dữ liệu giả lập' })), true);
  }
  submitVerification(db, c0, ids['QNT-004'], [{ key: 'owner_consent', result: 'PASS', evidenceRef: 'Tin nhắn chủ đồng ý (demo)' }, { key: 'price', result: 'PENDING', note: 'Chờ chủ xác nhận giá' }], true);

  // Kênh: 5 đích manual/mock + website
  const fanpage = upsertTarget(db, c0, { platform: 'facebook_page', displayName: 'Fanpage Quí Nhà Thật', url: 'https://www.facebook.com/', maxPerDay: 3, cooldownMinutes: 240 });
  const group = upsertTarget(db, c0, { platform: 'facebook_group', displayName: 'Nhóm Nhà phố Thủ Đức (demo)', url: 'https://www.facebook.com/groups/', area: 'TP. Thủ Đức', rules: 'Mỗi thành viên 1 tin/ngày, không spam, ghi rõ giá', maxPerDay: 1, cooldownMinutes: 1440 });
  const zalo = upsertTarget(db, c0, { platform: 'zalo_personal', displayName: 'Zalo nhật ký Quí', maxPerDay: 2, cooldownMinutes: 360 });
  upsertTarget(db, c0, { platform: 'tiktok', displayName: 'TikTok Quí Nhà Thật', maxPerDay: 2, cooldownMinutes: 720 });
  const mockFp = upsertTarget(db, c0, { platform: 'facebook_page', displayName: 'Fanpage sandbox (MOCK)', maxPerDay: 5, cooldownMinutes: 60, mode: 'MOCK' });
  connectMockTarget(db, c0, mockFp.id);
  upsertTarget(db, c0, { platform: 'website', displayName: 'Website (xuất bản nháp)', maxPerDay: 5, cooldownMinutes: 0 });

  // Ảnh mẫu (bị chặn đăng vì là ảnh minh họa)
  ['Mặt tiền', 'Phòng khách', 'Hẻm'].forEach((label, i) => {
    db.assets.push({
      id: `ast_sample_${i}`, propertyId: ids['QNT-001'], type: 'IMAGE', blobKey: null, sha256: `sample${i}`, mime: 'image/svg+xml', width: 480, height: 360, bytes: 2000, durationMs: null,
      filename: `anh-mau-${i + 1}.svg`, source: 'Ảnh mẫu demo', capturedAt: null, rightsStatus: 'DEMO_SAMPLE', realPhotoProof: 'UNVERIFIED', privacyFlags: [], privacyReviewed: false,
      status: 'REVIEW_REQUIRED', parentId: null, transform: null, snapshotRevision: null, sampleFlag: true, order: i, thumbDataUrl: sampleSvg(`${label} – QNT-001`, 200 + i * 30), createdAt: t0.toISOString(),
    });
  });

  // 3 nội dung chính + bài cho QNT-006
  const [fbPage, fbGroup] = createFacebookPair(db, c0, ids['QNT-001'], 'chan_thanh', 'Gia đình trẻ cần nhà ở thật');
  const scope = [fanpage.id, group.id, mockFp.id, zalo.id];
  for (const r of [fbPage, fbGroup]) {
    const val = validateVersion(db, r.version.id, t0, scope);
    approveVersion(db, c0, r.version.id, { validationDigest: val.digest, scopeTargetIds: scope, confirm: true });
  }
  const zaloDraft = createContent(db, c0, { purpose: 'SALE', propertyId: ids['QNT-002'], channelKind: 'zalo_personal', style: 'ngan_gon' });
  submitForReview(db, c0, zaloDraft.version.id);
  createContent(db, c0, { purpose: 'SALE', propertyId: ids['QNT-005'], channelKind: 'tiktok', durationSec: 40 });
  const p6 = createContent(db, c0, { purpose: 'SALE', propertyId: ids['QNT-006'], channelKind: 'facebook_page' });
  const v6 = validateVersion(db, p6.version.id, t0, [fanpage.id]);
  approveVersion(db, c0, p6.version.id, { validationDigest: v6.digest, scopeTargetIds: [fanpage.id], confirm: true });

  // Lịch sử đăng
  const j1 = createSchedule(db, c0, { versionId: fbPage.version.id, targetId: fanpage.id, scheduledAt: addMinutes(t0.toISOString(), 60) }).job;
  createSchedule(db, c0, { versionId: fbPage.version.id, targetId: mockFp.id, scheduledAt: addMinutes(t0.toISOString(), 90) });
  const j6 = createSchedule(db, c0, { versionId: p6.version.id, targetId: fanpage.id, scheduledAt: addMinutes(t0.toISOString(), 300) }).job;
  const c1: Ctx = { now: new Date(t0.getTime() + 301 * 60000), actor: 'seed' };
  runWorkerTick(db, c1);
  const r1 = manualConfirm(db, c1, j1.id, { externalUrl: 'https://www.facebook.com/quinhathat.demo/posts/demo-001', confirmedBySession: true });
  manualConfirm(db, c1, j6.id, { externalUrl: 'https://www.facebook.com/quinhathat.demo/posts/demo-006', confirmedBySession: true });
  const mockPost = db.posts.find((p) => p.mode === 'MOCK');
  recordMetric(db, { now: addDaysDate(t0, 2) }, { postId: r1.post.id, metric: 'views', kind: 'CUMULATIVE', value: 100, observedAt: addDays(t0.toISOString(), 2), source: 'MANUAL' });
  recordMetric(db, { now: addDaysDate(t0, 5) }, { postId: r1.post.id, metric: 'views', kind: 'CUMULATIVE', value: 150, observedAt: addDays(t0.toISOString(), 5), source: 'MANUAL' });
  recordMetric(db, { now: addDaysDate(t0, 5) }, { postId: r1.post.id, metric: 'interactions', kind: 'CUMULATIVE', value: 18, observedAt: addDays(t0.toISOString(), 5), source: 'MANUAL' });
  if (mockPost) recordMetric(db, { now: addDaysDate(t0, 3) }, { postId: mockPost.id, metric: 'views', kind: 'CUMULATIVE', value: 80, observedAt: addDays(t0.toISOString(), 3), source: 'MOCK' });

  // Leads bí danh, không có số điện thoại
  createLead(db, { now: addDaysDate(t0, 1) }, { alias: 'Anh T. (Gò Vấp)', consent: false, consentSource: '', source: 'facebook_page', postId: r1.post.id, budgetVnd: 5_000_000_000, areaWanted: 'Tam Bình', bedroomsWanted: 3, readiness: 'READY_TO_VIEW', financeFit: 'YES', timeline: 'Trong tháng này', note: 'Hỏi qua inbox Fanpage (demo)' });
  createLead(db, { now: addDaysDate(t0, 4) }, { alias: 'Chị H. (Thủ Đức)', consent: false, consentSource: '', source: 'zalo_personal', budgetVnd: 4_000_000_000, areaWanted: 'Bình Chiểu', bedroomsWanted: 2, readiness: 'RESEARCHING', financeFit: 'UNKNOWN', timeline: '3-6 tháng', note: 'Demo' });
  addCost(db, { now: t0 }, { date: isoToVnLocal(now.toISOString()).slice(0, 10), channelKind: 'facebook_page', campaign: 'Thử nghiệm boost Fanpage (demo)', amountVnd: 300_000, receiptRef: 'HĐ-DEMO-01', source: 'Nhập tay', note: 'Số liệu giả lập' });

  // QNT-006 đã cọc → khóa lịch, bài cần gỡ
  stopMarketing(db, { now: new Date(now.getTime() - 2 * 86400000) }, ids['QNT-006'], 'DEPOSITED', 'Chủ báo khách đã cọc (demo)', true);

  // 4 lịch sắp tới / đang chờ
  const ctxNow: Ctx = { now, actor: 'seed' };
  const day = (d: number, hm: string) => vnLocalToIso(isoToVnLocal(addDays(now.toISOString(), d)).slice(0, 10) + 'T' + hm);
  createSchedule(db, ctxNow, { versionId: fbGroup.version.id, targetId: group.id, scheduledAt: day(1, '19:00') });
  createSchedule(db, ctxNow, { versionId: fbPage.version.id, targetId: fanpage.id, scheduledAt: day(2, '09:00') });
  createSchedule(db, ctxNow, { versionId: fbPage.version.id, targetId: zalo.id, scheduledAt: day(3, '20:00') });
  createSchedule(db, ctxNow, { versionId: fbPage.version.id, targetId: mockFp.id, scheduledAt: day(1, '10:00') });
  db.audit.unshift({ id: 'aud_seed', at: now.toISOString(), actor: 'system', action: 'seed.demo', resource: 'workspace DEMO', detail: 'Nạp dữ liệu mẫu giả lập (QNT-001…006, 6 đích, 5 nội dung, 2 lead bí danh)', correlationId: 'seed' });
  db.notifications = db.notifications.slice(0, 5);
  return db;
}

function addDaysDate(d: Date, n: number) { return new Date(d.getTime() + n * 86400000); }

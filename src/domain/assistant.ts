// Trợ lý "Tiểu Yêu Tinh": hỏi đáp + tổng kết số liệu.
// Bộ não ngoại tuyến: chỉ đọc dữ liệu trong trình duyệt, tính bằng các hàm domain có sẵn,
// không bịa số, không lộ liên hệ khách/chủ nhà. Khi bật AI (Worker có khóa API do chủ tự đặt),
// `buildContext` cung cấp bản tóm tắt số liệu không chứa thông tin cá nhân cho AI.
import type { DB, PublishJob } from './types';
import { addDays, formatTy, formatVnd, isoToVnLocal, norm, vnDateKey } from './util';
import { overview, channelComparison, costSummary } from './analytics';
import { verificationStatus, publicFacts, stopLabel } from './property';
import { overdueFollowups, STAGE_LABELS, TEMP_LABELS } from './leads';
import { BANNED_PHRASES, CHANNEL_LABELS } from './content';

export const ASSISTANT_NAME = 'Tiểu Yêu Tinh';

export interface AssistantLink { label: string; to: string }
export interface AssistantReply { intent: string; text: string; links: AssistantLink[] }

export const QUICK_ASKS = ['Tổng kết hôm nay', 'Khách nóng', 'Lịch đăng hôm nay', 'Tin chờ duyệt', 'Hiệu quả kênh', 'Tin cần cập nhật'];

const JOB_STATE_VN: Record<string, string> = {
  PLANNED: 'Đã lên lịch', READY: 'Sẵn sàng', QUEUED: 'Đang chờ chạy', RUNNING: 'Đang đăng', SUCCEEDED: 'Đã đăng',
  FAILED: 'Lỗi', UNKNOWN: 'Chưa rõ kết quả', HOLD: 'Tạm giữ', CANCELLED: 'Đã hủy', MANUAL_PENDING: 'Chờ đăng thủ công',
  MANUAL_CONFIRMED: 'Đã đăng thủ công', MOCK_SUCCEEDED: 'Giả lập xong',
};
const FOLLOWUP_VN: Record<string, string> = { CALL: 'Gọi lại', CONSULT: 'Tư vấn', VIEWING: 'Hẹn xem nhà', OTHER: 'Việc khác' };

const hhmm = (iso: string) => isoToVnLocal(iso).slice(11, 16);
const dmy = (iso: string) => { const d = isoToVnLocal(iso).slice(0, 10).split('-'); return `${d[2]}/${d[1]}`; };
const range30 = (now: Date) => ({ from: addDays(now.toISOString(), -30), to: addDays(now.toISOString(), 1) });
const cplText = (v: number | null | undefined, cost: number) => (cost <= 0 ? 'chưa nhập chi phí' : v === null || v === undefined ? 'N/A' : formatVnd(v));
const fmtNum = (n: number | null | undefined) => (n === null || n === undefined ? 'N/A' : n.toLocaleString('vi-VN'));

// ---------------- Các phép tính dùng chung ----------------
function todayKey(now: Date) { return vnDateKey(now.toISOString()); }

function jobLine(db: DB, j: PublishJob) {
  const t = db.targets.find((x) => x.id === j.targetId);
  const p = j.propertyId ? db.properties.find((x) => x.id === j.propertyId) : null;
  return `${hhmm(j.scheduledAt)} · ${t?.displayName ?? 'Kênh'}${p ? ` · ${p.code}` : ''} — ${JOB_STATE_VN[j.state] ?? j.state}`;
}

function todaysJobs(db: DB, now: Date) {
  const k = todayKey(now);
  return db.jobs.filter((j) => j.state !== 'CANCELLED' && vnDateKey(j.scheduledAt) === k).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

function upcomingJobs(db: DB, now: Date, days = 7) {
  const k = todayKey(now);
  const end = addDays(now.toISOString(), days);
  return db.jobs.filter((j) => j.state !== 'CANCELLED' && vnDateKey(j.scheduledAt) > k && j.scheduledAt <= end).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

function careToday(db: DB, now: Date) {
  const k = todayKey(now);
  return db.followups
    .filter((f) => f.status === 'OPEN' && (vnDateKey(f.dueAt) <= k))
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .map((f) => ({ f, lead: db.leads.find((l) => l.id === f.leadId) }));
}

function hotLeads(db: DB) {
  return db.leads.filter((l) => l.temperature === 'HOT' && l.stage !== 'CLOSED' && l.stage !== 'LOST');
}

function latestVersions(db: DB) {
  const latest = new Map<string, DB['versions'][number]>();
  for (const v of db.versions) { const cur = latest.get(v.contentId); if (!cur || cur.versionNo < v.versionNo) latest.set(v.contentId, v); }
  return Array.from(latest.values());
}

function pendingReview(db: DB) {
  return latestVersions(db).filter((v) => v.status === 'REVIEW_PENDING').map((v) => ({ v, c: db.contents.find((c) => c.id === v.contentId)! })).filter((x) => x.c);
}

function needsUpdate(db: DB, now: Date) {
  const posts = db.posts.filter((p) => p.status === 'NEEDS_UPDATE' || p.status === 'NEEDS_REMOVAL');
  const props = db.properties.filter((p) => p.status !== 'STOPPED' && p.status !== 'ARCHIVED');
  const stale = props.filter((p) => verificationStatus(db, p, now).items.some((i) => i.state === 'EXPIRED' || i.state === 'INVALIDATED'));
  const soon = props.filter((p) => !stale.includes(p) && verificationStatus(db, p, now).items.some((i) => i.state === 'PASS' && i.record && new Date(i.record.expiresAt).getTime() - now.getTime() < 7 * 86400000));
  const tasks = db.tasks.filter((t) => t.status === 'OPEN');
  return { posts, stale, soon, tasks };
}

function kpiMap(db: DB, now: Date) {
  const o = overview(db, now, range30(now));
  const m: Record<string, number | null> = {};
  for (const k of o.kpis) m[k.key] = k.value;
  return { m, alerts: o.alerts };
}

// ---------------- Từng loại câu trả lời ----------------
function rSummary(db: DB, now: Date): AssistantReply {
  const { m, alerts } = kpiMap(db, now);
  const jobs = todaysJobs(db, now);
  const care = careToday(db, now);
  const hot = hotLeads(db);
  const pr = pendingReview(db);
  const nu = needsUpdate(db, now);
  const cs = costSummary(db, now);
  const lines = [
    `**Tổng kết ngày ${dmy(now.toISOString())}** (số liệu 30 ngày gần nhất, dữ liệu demo trong máy):`,
    `• Nhà đang quảng bá: **${fmtNum(m.active_properties)} căn** · kho có ${db.properties.filter((p) => p.status !== 'ARCHIVED').length} căn`,
    `• Tin đã đăng có bằng chứng: **${fmtNum(m.posts_manual)}** thủ công · ${fmtNum(m.posts_mock)} giả lập · ${fmtNum(m.posts_api)} qua API`,
    `• Khách quan tâm: **${fmtNum(m.leads)} khách**, trong đó ${hot.length} khách nóng`,
    `• Lịch đăng hôm nay: **${jobs.length} tin**${jobs.length ? ` (${jobs.map((j) => hhmm(j.scheduledAt)).join(', ')})` : ''}`,
    `• Việc chăm sóc khách đến hạn: **${care.length}**${alerts.overdue ? ` (${alerts.overdue} việc đã quá giờ)` : ''}`,
    `• Tin chờ duyệt: **${pr.length}** · tin đăng cần sửa/gỡ: **${nu.posts.length}** · nhà quá hạn xác minh: ${nu.stale.length}`,
    `• Chi phí tháng ${cs.month.slice(5)}/${cs.month.slice(0, 4)}: ${formatVnd(cs.monthTotal)}${cs.budget ? ` / ngân sách ${formatVnd(cs.budget)}` : ''}${cs.alert ? ` — ⚠ ${cs.alert}` : ''} · CPL: ${cplText(m.cpl, cs.monthTotal)}`,
  ];
  const todo: string[] = [];
  if (care.length) todo.push(`gọi/chăm sóc ${care.length} khách đến hạn`);
  if (pr.length) todo.push(`duyệt ${pr.length} tin`);
  if (nu.posts.length) todo.push(`sửa ${nu.posts.length} tin sai lệch`);
  if (alerts.manualPending) todo.push(`đăng thủ công ${alerts.manualPending} tin đang chờ`);
  if (todo.length) lines.push('', `👉 Ưu tiên hôm nay: ${todo.join(', ')}.`);
  else lines.push('', '👉 Hôm nay chưa có việc gấp. Anh/chị có thể soạn thêm tin cho căn đã xác minh.');
  return { intent: 'summary', text: lines.join('\n'), links: [
    { label: 'Mở Tổng quan', to: '/marketing' }, { label: 'Báo cáo hiệu quả', to: '/marketing/analytics' },
  ] };
}

function rHotLeads(db: DB, now: Date): AssistantReply {
  const hot = hotLeads(db);
  const care = careToday(db, now);
  const lines = [`**Khách nóng: ${hot.length}** (đang theo dõi, chưa chốt):`];
  for (const l of hot.slice(0, 8)) {
    const p = l.propertyId ? db.properties.find((x) => x.id === l.propertyId) : null;
    lines.push(`• ${l.alias} — ${CHANNEL_LABELS[l.source as keyof typeof CHANNEL_LABELS] ?? l.source} · ${STAGE_LABELS[l.stage]}${p ? ` · quan tâm ${p.code}` : ''}${l.budgetVnd ? ` · ngân sách ~${formatTy(l.budgetVnd)}` : ''}`);
  }
  if (hot.length > 8) lines.push(`… và ${hot.length - 8} khách khác.`);
  if (!hot.length) lines.push('Hiện chưa có khách nào được đánh giá "Nóng".');
  lines.push('', `Việc chăm sóc đến hạn hôm nay: **${care.length}**.`);
  for (const { f, lead } of care.slice(0, 6)) lines.push(`• ${hhmm(f.dueAt)} ${FOLLOWUP_VN[f.type]} — ${lead?.alias ?? 'Khách'}${new Date(f.dueAt) < now ? ' (đã quá giờ)' : ''}`);
  lines.push('', 'Liên hệ của khách chỉ xem trong trang chi tiết khách, Tiểu Yêu Tinh không hiển thị ở đây.');
  return { intent: 'leads_hot', text: lines.join('\n'), links: [
    { label: 'Khách quan tâm', to: '/marketing/leads' }, { label: 'Việc chăm sóc', to: '/marketing/followups' },
  ] };
}

function rLeads(db: DB, now: Date): AssistantReply {
  const { m } = kpiMap(db, now);
  const bySource = new Map<string, number>();
  for (const l of db.leads) { const k = l.source.split('_')[0]; bySource.set(k, (bySource.get(k) ?? 0) + 1); }
  const byTemp = { HOT: 0, WARM: 0, COLD: 0, none: 0 } as Record<string, number>;
  for (const l of db.leads) byTemp[l.temperature ?? 'none']++;
  const lines = [
    `**Khách quan tâm:** tổng ${db.leads.length} khách (30 ngày gần nhất: ${fmtNum(m.leads)}).`,
    `• Theo kênh: ${Array.from(bySource.entries()).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k[0].toUpperCase() + k.slice(1)} ${v}`).join(' · ')}`,
    `• Mức độ: ${TEMP_LABELS.HOT} ${byTemp.HOT} · ${TEMP_LABELS.WARM} ${byTemp.WARM} · ${TEMP_LABELS.COLD} ${byTemp.COLD}${byTemp.none ? ` · chưa đánh giá ${byTemp.none}` : ''}`,
    `• Việc chăm sóc đến hạn hôm nay: ${careToday(db, now).length} · quá hạn: ${overdueFollowups(db, now).length}`,
  ];
  return { intent: 'leads', text: lines.join('\n'), links: [{ label: 'Khách quan tâm', to: '/marketing/leads' }] };
}

function rSchedule(db: DB, now: Date): AssistantReply {
  const jobs = todaysJobs(db, now);
  const next = upcomingJobs(db, now);
  const lines = [`**Lịch đăng hôm nay (${dmy(now.toISOString())}): ${jobs.length} tin**`];
  for (const j of jobs) lines.push(`• ${jobLine(db, j)}`);
  if (!jobs.length) lines.push('Hôm nay chưa có tin nào được lên lịch.');
  lines.push('', `7 ngày tới: **${next.length} tin** đã lên lịch.`);
  for (const j of next.slice(0, 5)) lines.push(`• ${dmy(j.scheduledAt)} ${jobLine(db, j)}`);
  const manual = db.jobs.filter((j) => j.state === 'MANUAL_PENDING').length;
  if (manual) lines.push('', `Có ${manual} tin chờ anh/chị đăng thủ công rồi dán link bài về.`);
  return { intent: 'schedule', text: lines.join('\n'), links: [
    { label: 'Lịch đăng', to: '/marketing/calendar' }, { label: 'Hàng đợi đăng', to: '/marketing/jobs' },
  ] };
}

function rReview(db: DB): AssistantReply {
  const pr = pendingReview(db);
  const lines = [`**Tin chờ duyệt: ${pr.length}**`];
  for (const { v, c } of pr.slice(0, 8)) {
    const p = c.propertyId ? db.properties.find((x) => x.id === c.propertyId) : null;
    lines.push(`• ${c.code} r${v.versionNo} — ${v.title || '(chưa có tiêu đề)'}${p ? ` · ${p.code}` : ''} · ${CHANNEL_LABELS[c.channelKind]}`);
  }
  if (!pr.length) lines.push('Không có tin nào đang chờ duyệt.');
  else lines.push('', 'Trang duyệt sẽ tự kiểm tra giá so với CRM, từ cấm và thông tin cá nhân trước khi cho phê duyệt.');
  return { intent: 'review', text: lines.join('\n'), links: pr.slice(0, 3).map(({ c }) => ({ label: `Duyệt ${c.code}`, to: `/marketing/review/${c.id}` })).concat([{ label: 'Soạn tin AI', to: '/marketing/composer' }]) };
}

function rUpdate(db: DB, now: Date): AssistantReply {
  const nu = needsUpdate(db, now);
  const lines = [`**Tin đăng cần sửa/gỡ: ${nu.posts.length}**`];
  for (const p of nu.posts.slice(0, 6)) {
    const pr = p.propertyId ? db.properties.find((x) => x.id === p.propertyId) : null;
    lines.push(`• ${p.code}${pr ? ` (${pr.code})` : ''} — ${p.status === 'NEEDS_REMOVAL' ? 'cần gỡ' : 'cần cập nhật'} ${pr && pr.priceVnd !== p.snapshot.priceVnd ? ` · giá lúc đăng ${formatTy(p.snapshot.priceVnd)} → hiện ${formatTy(pr.priceVnd)}` : ''}${pr?.status === 'STOPPED' ? ` · nhà ${stopLabel(pr.stopReason)}` : ''}`);
  }
  lines.push('', `Nhà quá hạn/mất hiệu lực xác minh: **${nu.stale.length}**${nu.stale.length ? ` (${nu.stale.map((p) => p.code).join(', ')})` : ''}`);
  if (nu.soon.length) lines.push(`Sắp hết hạn trong 7 ngày: ${nu.soon.map((p) => p.code).join(', ')}`);
  lines.push(`Việc đang mở: ${nu.tasks.length}`);
  return { intent: 'update', text: lines.join('\n'), links: [
    { label: 'Việc cập nhật tin', to: '/marketing/tasks/property-changes' }, { label: 'Kho nhà', to: '/marketing/properties' },
  ] };
}

function rChannels(db: DB, now: Date): AssistantReply {
  const rows = channelComparison(db, range30(now)).filter((r) => r.posts || r.leads);
  const lines = ['**Hiệu quả kênh (30 ngày gần nhất):**'];
  const sorted = [...rows].sort((a, b) => b.leads - a.leads);
  for (const r of sorted) lines.push(`• ${r.label}: ${r.posts} tin · ${r.leads} khách · lượt xem ${fmtNum(r.views)}${r.cost > 0 && r.cpl !== null ? ` · CPL ${formatVnd(r.cpl)}` : ''}${r.sources ? ` · nguồn số liệu: ${r.sources}` : ''}`);
  if (!rows.length) lines.push('Chưa có tin đăng hay khách nào trong kỳ.');
  else if (sorted[0].leads > 0) lines.push('', `Kênh mang về nhiều khách nhất: **${sorted[0].label}** (${sorted[0].leads} khách).`);
  lines.push('Lưu ý: lượt xem từ nguồn MOCK là số mô phỏng, không phải số thật trên mạng xã hội.');
  return { intent: 'channels', text: lines.join('\n'), links: [{ label: 'Báo cáo hiệu quả', to: '/marketing/analytics' }, { label: 'Kênh đăng tin', to: '/marketing/channels' }] };
}

function rCost(db: DB, now: Date): AssistantReply {
  const cs = costSummary(db, now);
  const { m } = kpiMap(db, now);
  const lines = [
    `**Chi phí tháng ${cs.month.slice(5)}/${cs.month.slice(0, 4)}:** ${formatVnd(cs.monthTotal)}${cs.budget ? ` / ngân sách ${formatVnd(cs.budget)} (${Math.round((cs.monthTotal / cs.budget) * 100)}%)` : ''}`,
    `• Chi phí trên mỗi khách (CPL, 30 ngày): ${cplText(m.cpl, cs.monthTotal)}`,
  ];
  for (const r of cs.rows.slice(0, 6)) lines.push(`• ${r.campaign} (${CHANNEL_LABELS[r.channel]}): ${formatVnd(r.amount)} · ${r.leads} khách · CPL ${r.cpl === null ? 'N/A' : formatVnd(r.cpl)}`);
  if (!cs.rows.length) lines.push('Chưa nhập khoản chi phí nào.');
  if (cs.alert) lines.push('', `⚠ ${cs.alert}`);
  return { intent: 'cost', text: lines.join('\n'), links: [{ label: 'Chi phí', to: '/marketing/costs' }] };
}

function rInventory(db: DB, now: Date): AssistantReply {
  const props = db.properties.filter((p) => p.status !== 'ARCHIVED' && !p.mergedInto);
  const lines = [`**Kho nhà: ${props.length} căn**`];
  for (const p of props) {
    const st = p.status === 'STOPPED' ? `dừng (${stopLabel(p.stopReason)})` : verificationStatus(db, p, now).eligible ? 'đủ điều kiện đăng' : 'chưa đủ xác minh';
    lines.push(`• ${p.code} — ${p.propertyType}, ${p.area} · ${formatTy(p.priceVnd)} · ${st}`);
  }
  lines.push('', 'Hỏi "QNT-001" (hoặc mã căn bất kỳ) để xem chi tiết từng căn.');
  return { intent: 'inventory', text: lines.join('\n'), links: [{ label: 'Kho nhà', to: '/marketing/properties' }, { label: 'Ưu tiên quảng bá', to: '/marketing/properties/priority' }] };
}

function rProperty(db: DB, now: Date, code: string): AssistantReply {
  const p = db.properties.find((x) => x.code.toUpperCase() === code.toUpperCase());
  if (!p) return { intent: 'property', text: `Không tìm thấy căn **${code}** trong kho nhà.`, links: [{ label: 'Kho nhà', to: '/marketing/properties' }] };
  const f = publicFacts(p);
  const vs = verificationStatus(db, p, now);
  const posts = db.posts.filter((x) => x.propertyId === p.id);
  const leads = db.leads.filter((l) => l.propertyId === p.id);
  const lines = [
    `**${p.code} — ${f.title}**`,
    `• ${f.propertyType} · ${f.area}${f.publicLocation ? ` (${f.publicLocation})` : ''}`,
    `• Giá chính chủ: **${formatTy(f.priceVnd)}** · đất ${f.landM2 ?? '?'} m² · ${f.floors ?? '?'} tầng · ${f.bedrooms ?? '?'} PN · ${f.bathrooms ?? '?'} WC`,
    `• Hẻm đoạn hẹp nhất: ${f.alleyMinM ?? '?'} m · pháp lý: ${f.legalSummary || 'chưa ghi'}`,
    `• Nhược điểm phải nói rõ: ${f.drawbacks || 'chưa ghi — cần bổ sung trước khi đăng'}`,
    `• Trạng thái: ${p.status === 'STOPPED' ? `dừng quảng bá (${stopLabel(p.stopReason)})` : vs.eligible ? 'đủ điều kiện đăng tin' : 'chưa đủ điều kiện đăng'}`,
  ];
  if (!vs.eligible) lines.push(...vs.blockingReasons.slice(0, 4).map((r) => `   – ${r}`));
  lines.push(`• Đã đăng ${posts.length} tin (${posts.filter((x) => x.status === 'ACTIVE').length} đang hiển thị) · ${leads.length} khách quan tâm`);
  return { intent: 'property', text: lines.join('\n'), links: [
    { label: `Mở ${p.code}`, to: `/marketing/properties/${p.id}` }, { label: 'Soạn tin cho căn này', to: '/marketing/composer' },
  ] };
}

function rHowTo(): AssistantReply {
  return { intent: 'howto', text: [
    '**Quy trình đăng một tin (bản demo):**',
    '1. **Kho nhà** → chọn căn đã xác minh đủ (sổ, quy hoạch, giá chính chủ, hiện trạng).',
    '2. **Soạn tin AI** → chọn căn, kênh, phong cách → "Lưu nháp" → "Gửi duyệt".',
    '3. **Kiểm duyệt** → hệ thống so giá với CRM, chặn từ cấm và số điện thoại cá nhân → "Phê duyệt".',
    '4. **Lên lịch** → chọn kênh và giờ; hệ thống kiểm tra số tin mỗi ngày và giãn cách.',
    '5. Đến giờ, tin thủ công vào **Hàng đợi đăng**: copy nội dung, tải ảnh, tự đăng rồi dán link bài về để xác nhận.',
    '6. Có khách nhắn hỏi → thêm vào **Khách quan tâm** và đặt lịch chăm sóc.',
  ].join('\n'), links: [{ label: 'Soạn tin AI', to: '/marketing/composer' }, { label: 'Hướng dẫn', to: '/marketing/help' }] };
}

function rBrand(db: DB): AssistantReply {
  const b = db.brand;
  return { intent: 'brand', text: [
    `**DNA ${b.name}** — "${b.slogan}"`,
    `• Số điện thoại công khai duy nhất trong tin: **${b.publicPhone}** (Zalo cùng số).`,
    '• Không đăng SĐT, CCCD, địa chỉ chính xác hay giá nội bộ của chủ nhà.',
    '• Luôn nói rõ nhược điểm (hẻm cụt, lộ giới, nhà cần sửa…); đo hẻm ở đoạn hẹp nhất.',
    `• Từ cấm trong tin: ${BANNED_PHRASES.map((x) => x.label).join(', ')}.`,
    '• Ảnh mẫu phải ghi "Ảnh minh họa"; không dùng ảnh mạng hay ảnh căn khác.',
  ].join('\n'), links: [{ label: 'Cấu hình thương hiệu', to: '/marketing/settings' }] };
}

function rHelp(db: DB): AssistantReply {
  return { intent: 'help', text: [
    `Chào ${db.user.name}! Em là **${ASSISTANT_NAME}**, trợ lý của ${db.brand.name}. Em có thể:`,
    '• Tổng kết số liệu: "tổng kết hôm nay", "hiệu quả kênh", "chi phí tháng này"',
    '• Báo việc cần làm: "khách nóng", "lịch đăng hôm nay", "tin chờ duyệt", "tin cần cập nhật"',
    '• Tra cứu căn: gõ mã như "QNT-001", hoặc "kho nhà"',
    '• Hướng dẫn: "cách đăng tin", "quy tắc DNA"',
    'Số liệu em đọc trực tiếp từ dữ liệu trong phần mềm, không tự bịa.',
  ].join('\n'), links: [] };
}

// ---------------- Nhận diện ý định ----------------
const has = (q: string, ...words: string[]) => words.some((w) => q.includes(w));

export function detectIntent(question: string): { intent: string; code?: string } {
  const q = ' ' + norm(question) + ' ';
  const code = q.match(/qnt[\s-]?(\d{1,4})/);
  if (code) return { intent: 'property', code: `QNT-${code[1].padStart(3, '0')}` };
  if (has(q, 'cach ', 'lam sao', 'quy trinh', 'the nao de', 'huong dan dang', 'cac buoc')) return { intent: 'howto' };
  if (has(q, 'tong ket', 'tong quan', 'tom tat', 'bao cao ngay', 'tinh hinh', 'so lieu hom nay', 'hom nay the nao', 'tong hop')) return { intent: 'summary' };
  if (has(q, 'nong', ' hot ', 'cham soc', 'goi lai', 'hen xem', 'follow')) return { intent: 'leads_hot' };
  if (has(q, 'duyet')) return { intent: 'review' };
  if (has(q, 'lich', 'sap dang', 'hang doi', 'gio dang')) return { intent: 'schedule' };
  if (has(q, 'cap nhat', 'sai gia', 'chua khop', 'go tin', 'het han', 'xac minh', 'can sua', 'loi thoi')) return { intent: 'update' };
  if (has(q, 'chi phi', 'cpl', 'ngan sach', 'tien quang cao')) return { intent: 'cost' };
  if (has(q, 'kenh', 'facebook', 'zalo', 'tiktok', 'youtube', 'website', 'hieu qua', 'luot xem', 'tuong tac')) return { intent: 'channels' };
  if (has(q, 'khach', 'lead')) return { intent: 'leads' };
  if (has(q, 'dna', 'tu cam', 'quy tac', 'nguyen tac', 'thuong hieu', 'slogan', 'so dien thoai', 'sdt')) return { intent: 'brand' };
  if (has(q, 'kho nha', 'bao nhieu can', 'danh sach nha', 'cac can', ' nha ', ' can ')) return { intent: 'inventory' };
  if (has(q, 'xin chao', 'chao', 'hello', ' hi ', 'giup', 'lam duoc gi', 'ban la ai', 'em la ai', 'help')) return { intent: 'help' };
  return { intent: 'unknown' };
}

/** Trả lời ngoại tuyến từ dữ liệu trong máy. */
export function answer(db: DB, now: Date, question: string): AssistantReply {
  const { intent, code } = detectIntent(question);
  switch (intent) {
    case 'property': return rProperty(db, now, code!);
    case 'howto': return rHowTo();
    case 'summary': return rSummary(db, now);
    case 'leads_hot': return rHotLeads(db, now);
    case 'review': return rReview(db);
    case 'schedule': return rSchedule(db, now);
    case 'update': return rUpdate(db, now);
    case 'cost': return rCost(db, now);
    case 'channels': return rChannels(db, now);
    case 'leads': return rLeads(db, now);
    case 'brand': return rBrand(db);
    case 'inventory': return rInventory(db, now);
    case 'help': return rHelp(db);
    default: return { intent: 'unknown', text: [
      'Em chưa hiểu câu này. Ở chế độ ngoại tuyến em trả lời được các chủ đề sau:',
      '• "tổng kết hôm nay" · "khách nóng" · "lịch đăng hôm nay"',
      '• "tin chờ duyệt" · "tin cần cập nhật" · "hiệu quả kênh" · "chi phí"',
      '• mã căn như "QNT-002" · "cách đăng tin" · "quy tắc DNA"',
    ].join('\n'), links: [] };
  }
}

/**
 * Bản tóm tắt số liệu gửi cho AI (khi bật). Không chứa liên hệ, ghi chú khách, dữ liệu riêng của chủ nhà.
 * Chỉ gồm các con số và thông tin công khai của căn nhà.
 */
export function buildContext(db: DB, now: Date): string {
  const parts = [rSummary(db, now), rSchedule(db, now), rHotLeads(db, now), rReview(db), rUpdate(db, now), rChannels(db, now), rCost(db, now), rInventory(db, now), rBrand(db)];
  const text = [`Thời điểm: ${isoToVnLocal(now.toISOString()).replace('T', ' ')} (giờ Việt Nam). Chế độ: ${db.workspace.mode} – dữ liệu giả lập.`, ...parts.map((p) => p.text.replace(/\*\*/g, ''))].join('\n\n');
  return text.slice(0, 12000);
}

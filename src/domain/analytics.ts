import type { DB, MetricSnapshot, Cost, ChannelKind } from './types';
import { GateError, Ctx, nowIso, uid, audit, addDays, formatVnd, vnDateKey } from './util';
import { verificationStatus, addTask } from './property';
import { overdueFollowups } from './leads';
import { CHANNEL_LABELS } from './content';

export interface Range { from: string; to: string }
const inRange = (iso: string, r: Range) => iso >= r.from && iso <= r.to;

export interface Kpi { key: string; label: string; value: number | null; unit: string; source: string; definition: string; link?: string }

/** FR-46: KPI có định nghĩa, tách MANUAL / MOCK / API; workspace DEMO không tính vào live. */
export function overview(db: DB, now: Date, r: Range) {
  const posts = db.posts.filter((p) => inRange(p.confirmedAt, r));
  const evidence = (p: typeof posts[number]) => p.confirmationType !== 'MANUAL' || !!(p.url || p.remoteId);
  const manual = posts.filter((p) => p.confirmationType === 'MANUAL' && evidence(p)).length;
  const mock = posts.filter((p) => p.confirmationType === 'MOCK').length;
  const api = posts.filter((p) => p.confirmationType === 'API').length;
  const pendingEvidence = posts.filter((p) => p.status === 'PENDING_EVIDENCE').length;
  const activeProps = new Set(db.posts.filter((p) => p.status === 'ACTIVE' && p.mode !== 'MOCK' && p.propertyId).map((p) => p.propertyId)).size;
  const latestByContent = new Map<string, string>();
  for (const v of db.versions) { const cur = latestByContent.get(v.contentId); if (!cur || db.versions.find((x) => x.id === cur)!.versionNo < v.versionNo) latestByContent.set(v.contentId, v.id); }
  const pendingReview = Array.from(latestByContent.values()).filter((id) => db.versions.find((v) => v.id === id)?.status === 'REVIEW_PENDING').length;
  const leads = db.leads.filter((l) => inRange(l.firstTouchAt, r) && (l.consentAt || !l.contactCipher)).length;
  const stale = db.properties.filter((p) => p.status !== 'STOPPED' && p.status !== 'ARCHIVED' && verificationStatus(db, p, now).items.some((i) => i.state === 'EXPIRED' || i.state === 'INVALIDATED')).length;
  const openTasks = db.tasks.filter((t) => t.status === 'OPEN').length;
  const unknownJobs = db.jobs.filter((j) => j.state === 'UNKNOWN').length;
  const failedJobs = db.jobs.filter((j) => j.state === 'FAILED' || j.state === 'HOLD').length;
  const manualPending = db.jobs.filter((j) => j.state === 'MANUAL_PENDING').length;
  const costs = db.costs.filter((c) => c.date >= r.from.slice(0, 10) && c.date <= r.to.slice(0, 10)).reduce((s, c) => s + c.amountVnd, 0);
  const channel = channelComparison(db, r);
  const totViews = channel.reduce((s, c) => s + (c.views ?? 0), 0);
  const totInter = channel.reduce((s, c) => s + (c.interactions ?? 0), 0);
  const viewsKnown = channel.some((c) => c.views !== null);
  const kpis: Kpi[] = [
    { key: 'active_properties', label: 'Nhà đang quảng bá', value: activeProps, unit: 'căn', source: db.workspace.mode === 'DEMO' ? 'DEMO (không gồm mock)' : 'LIVE', definition: 'Số căn khác nhau có bài ACTIVE, loại bài mock.', link: '/marketing/posts' },
    { key: 'posts_manual', label: 'Tin đã đăng (thủ công có bằng chứng)', value: manual, unit: 'tin', source: 'MANUAL', definition: 'Bài có URL/ID xác nhận thủ công trong kỳ.', link: '/marketing/posts' },
    { key: 'posts_mock', label: 'Tin giả lập (mock)', value: mock, unit: 'tin', source: 'MOCK', definition: 'Chỉ chạy kiểm thử connector giả lập; không tính là đăng thật.', link: '/marketing/posts' },
    { key: 'posts_api', label: 'Tin đăng qua API live', value: api, unit: 'tin', source: 'API', definition: 'Bài có remote ID từ API chính thức. Bản demo: live tắt.', link: '/marketing/posts' },
    { key: 'pending_review', label: 'Tin chờ duyệt', value: pendingReview, unit: 'bản', source: 'Nội bộ', definition: 'Phiên bản mới nhất ở trạng thái REVIEW_PENDING.', link: '/marketing/composer' },
    { key: 'leads', label: 'Khách quan tâm', value: leads, unit: 'khách', source: 'Nội bộ', definition: 'Lead khác nhau theo lần chạm đầu trong kỳ, đã dedupe, có consent nếu lưu liên hệ.', link: '/marketing/leads' },
    { key: 'engagement', label: 'Tỷ lệ tương tác', value: viewsKnown && totViews > 0 ? Math.round((totInter / totViews) * 10000) / 100 : null, unit: '%', source: 'Số liệu nhập/mock', definition: 'Tương tác / lượt xem khi cả hai có dữ liệu; N/A nếu thiếu hoặc views = 0.', link: '/marketing/analytics' },
    { key: 'cpl', label: 'Chi phí / lead (CPL)', value: leads > 0 ? Math.round(costs / leads) : null, unit: 'đ', source: 'Chi phí nhập tay', definition: 'Tổng chi phí trong kỳ / số lead hợp lệ; 0 lead = N/A.', link: '/marketing/costs' },
  ];
  return { kpis, alerts: { stale, openTasks, unknownJobs, failedJobs, manualPending, pendingEvidence, overdue: overdueFollowups(db, now).length } };
}

// ---------------- Metrics (FR-47) ----------------
export function recordMetric(db: DB, ctx: Ctx, input: Omit<MetricSnapshot, 'id'>) {
  if (!db.posts.some((p) => p.id === input.postId)) throw new GateError('NOT_FOUND', 'Không tìm thấy bài đăng.', 404);
  if (!Number.isFinite(input.value) || input.value < 0 || !Number.isInteger(input.value)) throw new GateError('INVALID_VALUE', 'Giá trị phải là số nguyên ≥ 0.', 400);
  if (db.metrics.some((m) => m.postId === input.postId && m.metric === input.metric && m.observedAt === input.observedAt && m.source === input.source)) throw new GateError('DUPLICATE_OBSERVATION', 'Đã có số liệu tại thời điểm này.', 409);
  if (input.kind === 'CUMULATIVE') {
    const prev = db.metrics.filter((m) => m.postId === input.postId && m.metric === input.metric && m.kind === 'CUMULATIVE' && m.observedAt < input.observedAt).sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0];
    if (prev && input.value < prev.value) throw new GateError('CUMULATIVE_DECREASE', `Số lũy kế không thể giảm (trước đó ${prev.value}).`, 422);
  }
  const m: MetricSnapshot = { ...input, id: uid('met') };
  db.metrics.push(m);
  audit(db, ctx, 'metric.record', input.postId, `${input.metric}=${input.value} (${input.kind}, ${input.source})`);
  return m;
}

/** Giá trị metric của 1 bài trong kỳ: lũy kế lấy snapshot mới nhất (không cộng dồn), delta = mới nhất − mốc trước kỳ (hoặc đầu kỳ). */
export function postMetric(db: DB, postId: string, metric: MetricSnapshot['metric'], r: Range): { latest: number | null; delta: number | null; observations: number; source: string | null } {
  const all = db.metrics.filter((m) => m.postId === postId && m.metric === metric);
  if (!all.length) return { latest: null, delta: null, observations: 0, source: null };
  const cum = all.filter((m) => m.kind === 'CUMULATIVE').sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const deltas = all.filter((m) => m.kind === 'PERIOD_DELTA' && inRange(m.observedAt, r));
  const inPeriod = cum.filter((m) => inRange(m.observedAt, r));
  let latest: number | null = null, delta: number | null = null;
  if (inPeriod.length) {
    latest = inPeriod[inPeriod.length - 1].value;
    const before = cum.filter((m) => m.observedAt < r.from).at(-1);
    const base = before ? before.value : inPeriod.length > 1 ? inPeriod[0].value : null;
    delta = base === null ? null : latest - base;
  }
  if (deltas.length) delta = (delta ?? 0) + deltas.reduce((s, m) => s + m.value, 0);
  const src = Array.from(new Set(all.map((m) => m.source))).join('+');
  return { latest, delta, observations: all.length, source: src };
}

// ---------------- So sánh kênh (FR-48) ----------------
export interface ChannelRow { channel: ChannelKind; label: string; posts: number; views: number | null; interactions: number | null; viewsCoverage: string; leads: number; cost: number; cpl: number | null; leadPerPost: number | null; interactionRate: number | null; sources: string }
export function channelComparison(db: DB, r: Range): ChannelRow[] {
  const rows: ChannelRow[] = [];
  const kinds = Array.from(new Set([...db.targets.map((t) => t.platform), ...db.costs.map((c) => c.channelKind)]));
  for (const k of kinds) {
    const targetIds = new Set(db.targets.filter((t) => t.platform === k).map((t) => t.id));
    const posts = db.posts.filter((p) => targetIds.has(p.targetId) && p.confirmedAt <= r.to);
    let views: number | null = null, inter: number | null = null, covered = 0; const srcs = new Set<string>();
    for (const p of posts) {
      const v = postMetric(db, p.id, 'views', r), it = postMetric(db, p.id, 'interactions', r);
      if (v.latest !== null) { views = (views ?? 0) + v.latest; covered++; if (v.source) srcs.add(v.source); }
      if (it.latest !== null) inter = (inter ?? 0) + it.latest;
    }
    const postIds = new Set(posts.map((p) => p.id));
    const leads = db.leads.filter((l) => inRange(l.firstTouchAt, r) && ((l.postId && postIds.has(l.postId)) || (!l.postId && l.source === k))).length;
    const cost = db.costs.filter((c) => c.channelKind === k && c.date >= r.from.slice(0, 10) && c.date <= r.to.slice(0, 10)).reduce((s, c) => s + c.amountVnd, 0);
    rows.push({
      channel: k, label: CHANNEL_LABELS[k], posts: posts.length, views, interactions: inter, viewsCoverage: `${covered}/${posts.length} bài có lượt xem`,
      leads, cost, cpl: leads > 0 ? Math.round(cost / leads) : null, leadPerPost: posts.length ? Math.round((leads / posts.length) * 100) / 100 : null,
      interactionRate: views && views > 0 && inter !== null ? Math.round((inter / views) * 10000) / 100 : null, sources: Array.from(srcs).join(', ') || 'Không có dữ liệu',
    });
  }
  return rows.sort((a, b) => b.leads - a.leads || b.posts - a.posts);
}

// ---------------- Chi phí (FR-49) ----------------
export function addCost(db: DB, ctx: Ctx, input: Omit<Cost, 'id' | 'createdAt'>) {
  if (!Number.isInteger(input.amountVnd) || input.amountVnd < 0) throw new GateError('INVALID_AMOUNT', 'Số tiền phải là số nguyên VND ≥ 0.', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new GateError('INVALID_DATE', 'Ngày không hợp lệ.', 400);
  const c: Cost = { ...input, id: uid('cost'), createdAt: nowIso(ctx) };
  db.costs.unshift(c);
  audit(db, ctx, 'cost.add', input.campaign || CHANNEL_LABELS[input.channelKind], formatVnd(input.amountVnd));
  return c;
}
export function deleteCost(db: DB, ctx: Ctx, id: string) {
  const c = db.costs.find((x) => x.id === id);
  if (!c) throw new GateError('NOT_FOUND', 'Không tìm thấy khoản chi.', 404);
  db.costs = db.costs.filter((x) => x.id !== id);
  audit(db, ctx, 'cost.delete', c.campaign, formatVnd(c.amountVnd));
}
export function cpl(cost: number, validLeads: number): number | null { return validLeads > 0 ? Math.round(cost / validLeads) : null; }
export function costSummary(db: DB, now: Date) {
  const month = vnDateKey(now.toISOString()).slice(0, 7);
  const monthTotal = db.costs.filter((c) => c.date.startsWith(month)).reduce((s, c) => s + c.amountVnd, 0);
  const budget = db.brand.monthlyBudgetVnd;
  const byCampaign = new Map<string, { campaign: string; channel: ChannelKind; amount: number; leads: number }>();
  for (const c of db.costs) {
    const k = `${c.channelKind}|${c.campaign}`;
    const row = byCampaign.get(k) ?? { campaign: c.campaign || '(không tên)', channel: c.channelKind, amount: 0, leads: 0 };
    row.amount += c.amountVnd; byCampaign.set(k, row);
  }
  for (const row of byCampaign.values()) {
    const targetIds = new Set(db.targets.filter((t) => t.platform === row.channel).map((t) => t.id));
    row.leads = db.leads.filter((l) => (l.postId && targetIds.has(db.posts.find((p) => p.id === l.postId)?.targetId ?? '')) || (!l.postId && l.source === row.channel)).length;
  }
  return { month, monthTotal, budget, alert: budget > 0 && monthTotal >= budget * 0.8 ? (monthTotal > budget ? 'VƯỢT NGÂN SÁCH' : 'ĐẠT 80% NGÂN SÁCH') : null, rows: Array.from(byCampaign.values()).map((r) => ({ ...r, cpl: cpl(r.amount, r.leads) })) };
}

// ---------------- Trợ lý chiến lược (FR-50) ----------------
export interface Recommendation { id: string; title: string; reason: string; evidence: string; period: string; confidence: 'THẤP' | 'TRUNG BÌNH' | 'CAO'; action: string }
export function strategyRecommendations(db: DB, now: Date): Recommendation[] {
  const r: Range = { from: addDays(now.toISOString(), -30), to: now.toISOString() };
  const period = '30 ngày gần nhất';
  const recs: Recommendation[] = [];
  const rows = channelComparison(db, r);
  const withData = rows.filter((x) => x.posts >= 3 && x.views !== null);
  if (withData.length < 2) {
    recs.push({ id: 'exp-channel', title: 'Chạy thử nghiệm nhỏ 2 kênh trước khi kết luận kênh tốt nhất', reason: 'Chưa đủ dữ liệu: cần ≥ 3 bài có số liệu ở ít nhất 2 kênh để so sánh có căn cứ.', evidence: rows.map((x) => `${x.label}: ${x.posts} bài, ${x.viewsCoverage}`).join(' · ') || 'Chưa có bài đăng', period, confidence: 'THẤP', action: 'Đăng cùng 1 căn đã duyệt lên Fanpage và Zalo (2 tuần), nhập lượt xem/lead mỗi tuần.' });
  } else {
    const best = [...withData].sort((a, b) => (b.leadPerPost ?? 0) - (a.leadPerPost ?? 0))[0];
    recs.push({ id: 'focus-' + best.channel, title: `Ưu tiên thêm nội dung cho ${best.label}`, reason: `Lead/bài cao nhất trong các kênh có dữ liệu (${best.leadPerPost}).`, evidence: withData.map((x) => `${x.label}: ${x.leads} lead/${x.posts} bài`).join(' · '), period, confidence: withData.length >= 3 ? 'TRUNG BÌNH' : 'THẤP', action: `Lên lịch thêm 2 bài/tuần trên ${best.label}, giữ tần suất cho phép.` });
  }
  const stale = db.properties.filter((p) => p.status !== 'STOPPED' && p.status !== 'ARCHIVED' && !verificationStatus(db, p, now).eligible && db.verifications.some((v) => v.propertyId === p.id));
  if (stale.length) recs.push({ id: 'reverify', title: `Tái xác minh ${stale.length} căn trước khi đăng thêm`, reason: 'Căn chưa đạt cổng xác minh không thể đăng; giữ nguyên tắc THẬT.', evidence: stale.map((p) => p.code).join(', '), period: 'Hiện tại', confidence: 'CAO', action: 'Gọi chủ xác nhận giá/còn bán, cập nhật checklist.' });
  const noLead = db.posts.filter((p) => p.status === 'ACTIVE' && now.getTime() - new Date(p.confirmedAt).getTime() > 14 * 86400000 && !db.leads.some((l) => l.postId === p.id));
  if (noLead.length) recs.push({ id: 'refresh', title: `Làm mới ${noLead.length} bài > 14 ngày chưa có lead`, reason: 'Bài lâu không phát sinh lead – thử biến thể tiêu đề/ảnh bìa khác (cần duyệt mới).', evidence: noLead.map((p) => p.code).join(', '), period: '14 ngày', confidence: 'THẤP', action: 'Tạo bản đăng lại từ dữ liệu hiện tại, kiểm tần suất.' });
  const hot = db.leads.filter((l) => l.temperature === 'HOT' && !['CLOSED', 'LOST', 'VIEWING'].includes(l.stage));
  if (hot.length) recs.push({ id: 'hot-leads', title: `Hẹn xem nhà với ${hot.length} khách nóng`, reason: 'Khách sẵn sàng xem và tài chính phù hợp chưa có lịch xem.', evidence: hot.map((l) => l.code).join(', '), period: 'Hiện tại', confidence: 'TRUNG BÌNH', action: 'Gọi lại trong 24h, đề xuất 2 khung giờ xem.' });
  const s = costSummary(db, now);
  if (s.alert) recs.push({ id: 'budget', title: 'Rà soát chi phí quảng cáo tháng này', reason: `${s.alert}: ${formatVnd(s.monthTotal)} / ${formatVnd(s.budget)}.`, evidence: s.rows.map((x) => `${x.campaign}: CPL ${x.cpl === null ? 'N/A' : formatVnd(x.cpl)}`).join(' · '), period: s.month, confidence: 'CAO', action: 'Tạm dừng chiến dịch có CPL N/A hoặc cao nhất (Quí tự thao tác trên nền tảng).' });
  const dismissed = new Set(db.tasks.filter((t) => t.type === 'STRATEGY').map((t) => t.dedupeKey));
  return recs.filter((x) => !dismissed.has(`STRATEGY:${x.id}:${vnDateKey(now.toISOString()).slice(0, 7)}`));
}
export function acceptRecommendation(db: DB, ctx: Ctx, rec: Recommendation, accept: boolean) {
  const key = `STRATEGY:${rec.id}:${vnDateKey(ctx.now.toISOString()).slice(0, 7)}`;
  addTask(db, ctx, { entityType: 'strategy', entityId: rec.id, type: 'STRATEGY', title: (accept ? '' : '[Bác bỏ] ') + rec.title + ' – ' + rec.action, priority: 'NORMAL', dueAt: addDays(nowIso(ctx), 7), dedupeKey: key });
  const t = db.tasks.find((x) => x.dedupeKey === key)!;
  if (!accept) t.status = 'DISMISSED';
  audit(db, ctx, accept ? 'strategy.accept' : 'strategy.reject', rec.id, rec.title);
  return t;
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Confirm, download } from '../ui/kit';
import type { ChannelKind } from '../domain/types';
import { channelComparison, postMetric, addCost, deleteCost, costSummary, strategyRecommendations, acceptRecommendation, overview } from '../domain/analytics';
import { CHANNEL_LABELS } from '../domain/content';
import { addDays, formatVnd, toCsv, vnDateKey, fmtDateTime, parseNum } from '../domain/util';

const na = (v: number | null | undefined, suffix = '') => (v === null || v === undefined ? 'N/A' : `${v.toLocaleString('vi-VN')}${suffix}`);

function useRange() {
  const { now } = useStore();
  const [days, setDays] = useState(30);
  const r = { from: addDays(now.toISOString(), -days), to: addDays(now.toISOString(), 1) };
  const picker = <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 'auto' }} aria-label="Khoảng thời gian"><option value={7}>7 ngày</option><option value={30}>30 ngày</option><option value={90}>90 ngày</option><option value={3650}>Toàn bộ</option></select>;
  return { r, picker, days };
}

export function AnalyticsPage() {
  const { db, now } = useStore();
  const { r, picker } = useRange();
  const rows = channelComparison(db, r);
  const ov = overview(db, now, r);
  const posts = db.posts.filter((p) => p.confirmedAt >= r.from && p.confirmedAt <= r.to);
  const exportCsv = () => download('so-sanh-kenh.csv', toCsv(rows.map((x) => ({ kenh: x.label, so_bai: x.posts, luot_xem: x.views ?? 'N/A', tuong_tac: x.interactions ?? 'N/A', lead: x.leads, chi_phi: x.cost, cpl: x.cpl ?? 'N/A', nguon: x.sources }))), 'text/csv;charset=utf-8');
  return (
    <>
      <PageHeader title="Hiệu quả theo kênh" id="S39" desc="Số liệu lũy kế lấy mốc mới nhất; thiếu dữ liệu hiển thị N/A (không coi là 0). Nhãn nguồn MANUAL / MOCK / API luôn hiển thị." actions={<>{picker}<Btn onClick={exportCsv}>Xuất CSV</Btn></>} />
      <div className="grid g4">{ov.kpis.slice(0, 8).map((k) => <div key={k.key} className="stat" title={k.definition}><span className="stat-label">{k.label}</span><span className="stat-value">{k.value === null ? 'N/A' : k.unit === 'đ' ? formatVnd(k.value) : `${k.value.toLocaleString('vi-VN')}${k.unit === '%' ? '%' : ''}`}</span><span className="stat-sub">{k.source}</span></div>)}</div>
      <Card title="So sánh kênh">
        {rows.length === 0 ? <Empty>Chưa có dữ liệu trong kỳ.</Empty> : <div className="table-wrap"><table><thead><tr><th>Kênh</th><th>Bài</th><th>Lượt xem</th><th>Tương tác</th><th>Tỷ lệ TT</th><th>Lead</th><th>Lead/bài</th><th>Chi phí</th><th>CPL</th><th>Nguồn</th></tr></thead><tbody>
          {rows.map((x) => <tr key={x.channel}><td>{x.label}</td><td>{x.posts}</td><td>{na(x.views)}<div className="small muted">{x.viewsCoverage}</div></td><td>{na(x.interactions)}</td><td>{na(x.interactionRate, '%')}</td><td>{x.leads}</td><td>{na(x.leadPerPost)}</td><td>{formatVnd(x.cost)}</td><td>{x.cpl === null ? 'N/A' : formatVnd(x.cpl)}</td><td className="small">{x.sources}</td></tr>)}
        </tbody></table></div>}
        <p className="small muted">Dữ liệu demo/mock không phản ánh hiệu quả thật. Cần ≥ 3 bài có số liệu mỗi kênh trước khi kết luận kênh tốt hơn.</p>
      </Card>
      <Card title="Hiệu quả từng bài">
        {posts.length === 0 ? <Empty>Chưa có bài.</Empty> : <div className="table-wrap"><table><thead><tr><th>Bài</th><th>Nhà</th><th>Đích</th><th>Lượt xem</th><th>Tăng trong kỳ</th><th>Tương tác</th><th>Lead</th><th>Nguồn</th></tr></thead><tbody>
          {posts.map((p) => { const v = postMetric(db, p.id, 'views', r); const it = postMetric(db, p.id, 'interactions', r); return (
            <tr key={p.id}><td><Link to={`/marketing/posts/${p.id}`}>{p.code}</Link></td><td>{db.properties.find((x) => x.id === p.propertyId)?.code ?? '—'}</td><td className="small">{db.targets.find((t) => t.id === p.targetId)?.displayName}</td><td>{na(v.latest)}</td><td>{na(v.delta)}</td><td>{na(it.latest)}</td><td>{db.leads.filter((l) => l.postId === p.id).length}</td><td><Badge s={p.confirmationType} /></td></tr>); })}
        </tbody></table></div>}
      </Card>
    </>
  );
}

const CHANNELS = Object.keys(CHANNEL_LABELS) as ChannelKind[];

export function CostsPage() {
  const { db, now, run } = useStore();
  const [f, setF] = useState({ date: vnDateKey(now.toISOString()), channelKind: 'facebook_page' as ChannelKind, campaign: '', amount: '', receiptRef: '', note: '' });
  const [del, setDel] = useState<string | null>(null);
  const s = costSummary(db, now);
  return (
    <>
      <PageHeader title="Chi phí và CPL" id="S40" desc="Nhập chi phí thủ công (VND nguyên). CPL = chi phí / lead hợp lệ; 0 lead → N/A. Cảnh báo khi đạt 80% ngân sách tháng." />
      {s.alert && <div className={`banner ${s.monthTotal > s.budget ? 'banner-err' : 'banner-warn'}`}>{s.alert}: {formatVnd(s.monthTotal)} / {formatVnd(s.budget)} (tháng {s.month}).</div>}
      <div className="grid g3">
        <div className="stat"><span className="stat-label">Chi tháng {s.month}</span><span className="stat-value">{formatVnd(s.monthTotal)}</span><span className="stat-sub">Ngân sách {formatVnd(s.budget)} · <Link to="/marketing/settings">sửa</Link></span></div>
        <div className="stat"><span className="stat-label">Tổng chi đã nhập</span><span className="stat-value">{formatVnd(db.costs.reduce((a, c) => a + c.amountVnd, 0))}</span><span className="stat-sub">{db.costs.length} khoản</span></div>
        <div className="stat"><span className="stat-label">Lead hợp lệ</span><span className="stat-value">{db.leads.filter((l) => l.consentAt || !l.contactCipher).length}</span><span className="stat-sub">có đồng ý nếu lưu liên hệ</span></div>
      </div>
      <Card title="Thêm chi phí">
        <div className="grid g3">
          <Field label="Ngày"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="Kênh"><select value={f.channelKind} onChange={(e) => setF({ ...f, channelKind: e.target.value as ChannelKind })}>{CHANNELS.map((k) => <option key={k} value={k}>{CHANNEL_LABELS[k]}</option>)}</select></Field>
          <Field label="Chiến dịch"><input value={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.value })} placeholder="VD: Boost QNT-001 tháng 12" /></Field>
          <Field label="Số tiền (VND)"><input inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="300000" /></Field>
          <Field label="Chứng từ"><input value={f.receiptRef} onChange={(e) => setF({ ...f, receiptRef: e.target.value })} placeholder="Mã hóa đơn/biên lai" /></Field>
          <Field label="Ghi chú"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        <Btn variant="primary" style={{ marginTop: '.6rem' }} onClick={() => { const amt = parseNum(f.amount.replace(/[.\s]/g, '')); run((d, c) => addCost(d, c, { date: f.date, channelKind: f.channelKind, campaign: f.campaign, amountVnd: amt === null ? NaN : amt, receiptRef: f.receiptRef, source: 'MANUAL', note: f.note }), 'Đã thêm chi phí') && setF({ ...f, amount: '', campaign: '', receiptRef: '', note: '' }); }}>Thêm</Btn>
      </Card>
      <Card title="CPL theo chiến dịch">
        {s.rows.length === 0 ? <Empty>Chưa có chi phí.</Empty> : <div className="table-wrap"><table><thead><tr><th>Chiến dịch</th><th>Kênh</th><th>Chi phí</th><th>Lead</th><th>CPL</th></tr></thead><tbody>{s.rows.map((x, i) => <tr key={i}><td>{x.campaign}</td><td>{CHANNEL_LABELS[x.channel]}</td><td>{formatVnd(x.amount)}</td><td>{x.leads}</td><td>{x.cpl === null ? 'N/A' : formatVnd(x.cpl)}</td></tr>)}</tbody></table></div>}
      </Card>
      <Card title="Các khoản chi">
        {db.costs.length === 0 ? <Empty>Chưa có.</Empty> : <div className="table-wrap"><table><thead><tr><th>Ngày</th><th>Kênh</th><th>Chiến dịch</th><th>Số tiền</th><th>Chứng từ</th><th></th></tr></thead><tbody>{db.costs.map((c) => <tr key={c.id}><td>{c.date.split('-').reverse().join('/')}</td><td>{CHANNEL_LABELS[c.channelKind]}</td><td>{c.campaign}<div className="small muted">{c.note}</div></td><td>{formatVnd(c.amountVnd)}</td><td className="small">{c.receiptRef}</td><td><Btn small variant="danger" onClick={() => setDel(c.id)}>Xóa</Btn></td></tr>)}</tbody></table></div>}
      </Card>
      <Confirm open={!!del} onClose={() => setDel(null)} danger title="Xóa khoản chi?" onConfirm={() => { if (del) run((d, c) => deleteCost(d, c, del), 'Đã xóa'); setDel(null); }}>Khoản chi sẽ bị xóa khỏi báo cáo (có ghi nhật ký).</Confirm>
    </>
  );
}

export function StrategyPage() {
  const { db, now, run } = useStore();
  const recs = strategyRecommendations(db, now);
  const history = db.tasks.filter((t) => t.type === 'STRATEGY');
  return (
    <>
      <PageHeader title="Trợ lý chiến lược" id="S41" desc="Đề xuất dựa trên dữ liệu thật trong ứng dụng, kèm bằng chứng, kỳ dữ liệu và độ tin cậy. Quí quyết định – không tự động thực thi." />
      {recs.length === 0 ? <Empty>Chưa có đề xuất mới.</Empty> : recs.map((x) => (
        <Card key={x.id} title={x.title} actions={<Badge s={x.confidence === 'CAO' ? 'PASS' : x.confidence === 'TRUNG BÌNH' ? 'PENDING' : 'DRAFT'} label={`Tin cậy ${x.confidence}`} />}>
          <p><strong>Lý do:</strong> {x.reason}</p>
          <p className="small"><strong>Bằng chứng:</strong> {x.evidence}</p>
          <p className="small muted">Kỳ dữ liệu: {x.period} · Hành động đề xuất: {x.action}</p>
          <div className="row gap"><Btn variant="primary" onClick={() => run((d, c) => acceptRecommendation(d, c, x, true), 'Đã tạo việc từ đề xuất')}>Chấp nhận → tạo việc</Btn><Btn onClick={() => run((d, c) => acceptRecommendation(d, c, x, false), 'Đã bác bỏ đề xuất')}>Bác bỏ</Btn></div>
        </Card>
      ))}
      <Card title="Lịch sử quyết định">
        {history.length === 0 ? <p className="muted small">Chưa có.</p> : history.map((t) => <div key={t.id} className="small"><Badge s={t.status} /> {t.title} <span className="muted">· {fmtDateTime(t.createdAt)}</span></div>)}
      </Card>
    </>
  );
}

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Confirm, download } from '../ui/kit';
import type { ChannelKind } from '../domain/types';
import { channelComparison, postMetric, addCost, deleteCost, costSummary, strategyRecommendations, acceptRecommendation, overview } from '../domain/analytics';
import { CHANNEL_LABELS } from '../domain/content';
import { Icon, ChannelLogo } from '../ui/icons';
import { StatCard, Panel, Pill, ChannelCell, MoreMenu, FilterSelect, type Tone } from '../ui/shared';
import { channelSeries } from './common';
import { addDays, formatVnd, toCsv, vnDateKey, fmtDateTime, parseNum } from '../domain/util';

const na = (v: number | null | undefined, suffix = '') => (v === null || v === undefined ? 'N/A' : `${v.toLocaleString('vi-VN')}${suffix}`);

function useRange() {
  const { now } = useStore();
  const [days, setDays] = useState(30);
  const r = { from: addDays(now.toISOString(), -days), to: addDays(now.toISOString(), 1) };
  const picker = <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 'auto' }} aria-label="Khoảng thời gian"><option value={7}>7 ngày</option><option value={30}>30 ngày</option><option value={90}>90 ngày</option><option value={3650}>Toàn bộ</option></select>;
  return { r, picker, days };
}

const SRC_PILL: Record<string, [Tone, string]> = { MOCK: ['blue', 'Mô phỏng'], MANUAL: ['green', 'Thủ công'], API: ['purple', 'API'] };
const niceAxis = (v: number) => { for (const m of [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]) if (m >= v) return m; return Math.ceil(v / 1000) * 1000; };

export function AnalyticsPage() {
  const { db, now } = useStore();
  const [days, setDays] = useState('30');
  const r = useMemo(() => ({ from: addDays(now.toISOString(), -Number(days)), to: addDays(now.toISOString(), 1) }), [now, days]);
  const ov = overview(db, now, r);
  const k = Object.fromEntries(ov.kpis.map((x) => [x.key, x]));
  const series = channelSeries(db, r, { realOnly: true });
  const all = channelSeries(db, r);
  const posts = db.posts.filter((p) => p.confirmedAt >= r.from && p.confirmedAt <= r.to);
  const realMetrics = db.metrics.filter((m) => m.source !== 'MOCK' && posts.some((p) => p.id === m.postId));
  const sumReal = (metric: string) => { let s: number | null = null; for (const p of posts) { const ms = realMetrics.filter((m) => m.postId === p.id && m.metric === metric && m.kind === 'CUMULATIVE').sort((a, b) => a.observedAt.localeCompare(b.observedAt)); if (ms.length) s = (s ?? 0) + ms[ms.length - 1].value; } return s; };
  const views = sumReal('views'); const inter = sumReal('interactions');
  const costs = db.costs.filter((c) => c.date >= r.from.slice(0, 10) && c.date <= r.to.slice(0, 10));
  const costTotal = costs.reduce((s, c) => s + c.amountVnd, 0);
  const leadsTotal = series.reduce((s, x) => s + x.leads, 0);
  const axis = niceAxis(Math.max(1, ...series.map((x) => x.leads)));
  const postsWith = (src: string) => posts.filter((p) => db.metrics.some((m) => m.postId === p.id && m.source === src)).length;
  const apiLive = db.targets.some((t) => t.mode === 'API' && t.tokenStatus === 'VALID');
  const costOf = (kind: string) => { const fam = kind.split('_')[0]; const cs = costs.filter((c) => c.channelKind.split('_')[0] === fam); return cs.length ? cs.reduce((s, c) => s + c.amountVnd, 0) : null; };
  const exportCsv = () => download('bao-cao-hieu-qua.csv', toCsv(all.map((x) => {
    const real = series.find((y) => y.fam === x.fam);
    return { kenh: x.label, so_tin: x.posts, khach_quan_tam_mau: x.leads, luot_xem_thuc_te: real?.reach ?? 'N/A', luot_xem_mo_phong: x.sources.has('MOCK') ? x.reach ?? '' : '', chi_phi_thuc_te: costOf(x.kind) ?? 'N/A', nguon_du_lieu: Array.from(x.sources).join(', ') || 'Chưa có' };
  })), 'text/csv;charset=utf-8');
  return (
    <>
      <PageHeader title="Báo cáo hiệu quả" id="S39"
        actions={<>
          <FilterSelect value={days} onChange={setDays} options={[['7', '7 ngày'], ['30', '30 ngày'], ['90', '90 ngày'], ['3650', 'Toàn bộ']]} className="fsel-auto" />
          <span className="chip-mau" style={{ fontSize: '.95rem', padding: '.45rem .9rem' }}>Dữ liệu mẫu</span>
          <Btn variant="primary" className="btn-lg" onClick={exportCsv}><Icon name="download" size={21} />Xuất báo cáo</Btn>
        </>} />
      <div className="kpis">
        <StatCard icon="eye" value={views === null ? '—' : views.toLocaleString('vi-VN')} label="Lượt xem" sub={views === null ? 'Chưa có dữ liệu thực' : 'Nhập tay / API'} />
        <StatCard icon="thumbsUp" value={inter === null ? '—' : inter.toLocaleString('vi-VN')} label="Tương tác" sub={inter === null ? 'Chưa có dữ liệu thực' : 'Nhập tay / API'} />
        <StatCard icon="users" value={k.leads?.value ?? leadsTotal} label="Khách quan tâm mẫu" to="/marketing/leads" />
        <StatCard icon="tag" value={k.cpl?.value != null && costTotal > 0 ? formatVnd(k.cpl.value) : '—'} label="CPL" sub={costTotal > 0 ? 'Chi phí / khách' : 'Chưa có chi phí thực'} to="/marketing/costs" />
      </div>
      <div className="dash-row">
        <Panel title="Khách quan tâm theo kênh">
          {series.length === 0 ? <Empty>Chưa có dữ liệu trong kỳ.</Empty> : (
            <>
              <div className="hbar-chart" role="img" aria-label={`Khách quan tâm theo kênh: ${series.map((x) => `${x.label} ${x.leads}`).join(', ')}; tổng ${leadsTotal}`}>
                {series.map((x) => (
                  <div key={x.fam} style={{ display: 'contents' }}>
                    <span className="hbar-lbl"><ChannelLogo kind={x.kind} size={26} />{x.label}</span>
                    <span className="hbar-track"><span className="hbar-fill" style={{ width: `${(x.leads / axis) * 100}%`, background: 'var(--g-700)' }}><b style={{ left: `calc(${(x.leads / axis) * 100}% + 8px)` }}>{x.leads}</b></span></span>
                  </div>
                ))}
              </div>
              <div className="hbar-axis">{[0, 1, 2, 3, 4].map((i) => <span key={i}>{Math.round((axis / 4) * i)}</span>)}</div>
              <p style={{ margin: '.8rem 0 0', fontSize: '1.05rem' }}>Tổng: <strong>{leadsTotal}</strong> khách quan tâm mẫu</p>
            </>
          )}
        </Panel>
        <Panel title="Độ phủ dữ liệu">
          <div className="stack">
            <Link className="cover-item" to="/marketing/posts">
              <span className="c-ic tile-blue"><Icon name="layers" size={26} /></span>
              <span><strong>Mô phỏng</strong><span>{postsWith('MOCK')} tin có số liệu mô phỏng – không tính là thật</span></span>
              <Icon name="chevronRight" size={20} className="ic-go" />
            </Link>
            <Link className="cover-item" to="/marketing/posts">
              <span className="c-ic tile-green"><Icon name="pencil" size={26} /></span>
              <span><strong>Thủ công</strong><span>{postsWith('MANUAL')} tin có số liệu nhập tay</span></span>
              <Icon name="chevronRight" size={20} className="ic-go" />
            </Link>
            <Link className="cover-item" to="/marketing/channels">
              <span className="c-ic tile-amber"><Icon name="plug" size={26} /></span>
              <span><strong>{apiLive ? 'API đã kết nối' : 'API chưa kết nối'}</strong><span>{apiLive ? `${postsWith('API')} tin có số liệu API` : 'Bật khi được cấp quyền chính thức'}</span></span>
              <Icon name="chevronRight" size={20} className="ic-go" />
            </Link>
          </div>
        </Panel>
      </div>
      <Panel title="Chi tiết hiệu quả theo kênh" className="mb">
        {all.length === 0 ? <Empty>Chưa có dữ liệu trong kỳ.</Empty> : <div className="table-wrap"><table className="dtable"><thead><tr><th>Kênh</th><th>Số tin</th><th>Khách quan tâm (mẫu)</th><th>Lượt xem thực tế</th><th>Chi phí thực tế</th><th>Nguồn dữ liệu</th><th aria-label="Thao tác" /></tr></thead><tbody>
          {all.map((x) => {
            const real = series.find((y) => y.fam === x.fam);
            const cost = costOf(x.kind);
            const srcs = Array.from(x.sources);
            return (
              <tr key={x.fam}>
                <td><ChannelCell kind={x.kind} label={x.label} /></td>
                <td>{x.posts}</td>
                <td>{x.leads}</td>
                <td title={x.sources.has('MOCK') && x.reach !== null ? `Mô phỏng: ${x.reach} lượt (không tính)` : undefined}>{real?.reach == null ? <span className="muted">N/A</span> : real.reach.toLocaleString('vi-VN')}</td>
                <td>{cost === null ? <span className="muted">N/A</span> : formatVnd(cost)}</td>
                <td>{srcs.length ? <span className="row gap wrap">{srcs.map((s) => <Pill key={s} tone={(SRC_PILL[s] ?? ['gray'])[0] as Tone}>{(SRC_PILL[s] ?? ['', s])[1]}</Pill>)}</span> : <Pill tone="gray">Chưa có</Pill>}</td>
                <td><MoreMenu items={[{ label: 'Xem tin của kênh', to: '/marketing/posts' }, { label: 'Nhập chi phí', to: '/marketing/costs' }, { label: 'Trợ lý chiến lược', to: '/marketing/strategy' }]} /></td>
              </tr>
            );
          })}
        </tbody></table></div>}
        <p className="small muted" style={{ margin: '.8rem 0 0' }}>Thiếu dữ liệu hiển thị N/A (không coi là 0). Số liệu mô phỏng chỉ để minh họa, không phản ánh hiệu quả thật. Cần ít nhất 3 tin có số liệu thực mỗi kênh trước khi kết luận.</p>
      </Panel>
      <details className="panel">
        <summary className="panel-head" style={{ cursor: 'pointer' }}><h2>Hiệu quả từng tin ({posts.length})</h2></summary>
        {posts.length === 0 ? <Empty>Chưa có tin.</Empty> : <div className="table-wrap"><table className="dtable"><thead><tr><th>Mã tin</th><th>Nhà</th><th>Đích</th><th>Lượt xem</th><th>Tăng trong kỳ</th><th>Tương tác</th><th>Khách</th><th>Nguồn</th></tr></thead><tbody>
          {posts.map((p) => { const v = postMetric(db, p.id, 'views', r); const it = postMetric(db, p.id, 'interactions', r); return (
            <tr key={p.id}><td><Link className="code-link" to={`/marketing/posts/${p.id}`}>{p.code}</Link></td><td>{db.properties.find((x) => x.id === p.propertyId)?.code ?? '—'}</td><td>{db.targets.find((t) => t.id === p.targetId)?.displayName}</td><td>{na(v.latest)}</td><td>{na(v.delta)}</td><td>{na(it.latest)}</td><td>{db.leads.filter((l) => l.postId === p.id).length}</td><td>{v.source ? <Pill tone={(SRC_PILL[v.source] ?? ['gray'])[0] as Tone}>{(SRC_PILL[v.source] ?? ['', v.source])[1]}</Pill> : <span className="muted">—</span>}</td></tr>); })}
        </tbody></table></div>}
      </details>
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

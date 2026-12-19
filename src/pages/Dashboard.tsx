import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Empty } from '../ui/kit';
import { Icon, ChannelLogo, CHANNEL_SHORT } from '../ui/icons';
import { StatCard, Panel, PropPhoto, ChannelCell, MoreMenu, FilterSelect } from '../ui/shared';
import { overview, postMetric } from '../domain/analytics';
import { addDays, fmtDate, isoToVnLocal, vnDateKey } from '../domain/util';
import { latestVersion } from '../domain/content';
import { postPill, channelSeries } from './common';

export default function Dashboard() {
  const { db, now } = useStore();
  const [days, setDays] = useState('30');
  const range = useMemo(() => ({ from: addDays(now.toISOString(), -Number(days)), to: addDays(now.toISOString(), 1) }), [now, days]);
  const o = useMemo(() => overview(db, now, range), [db, now, range]);
  const k = Object.fromEntries(o.kpis.map((x) => [x.key, x]));
  const postsInRange = db.posts.filter((p) => p.confirmedAt >= range.from && p.confirmedAt <= range.to);
  const today = vnDateKey(now.toISOString());
  const todayJobs = db.jobs.filter((j) => vnDateKey(j.scheduledAt) === today && j.state !== 'CANCELLED').sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const needUpdate = db.posts.filter((p) => p.status === 'NEEDS_UPDATE').length;
  const needRemoval = db.posts.filter((p) => p.status === 'NEEDS_REMOVAL').length;
  const pending = db.contents.map((c) => latestVersion(db, c.id)).filter((v) => v.status === 'REVIEW_PENDING');
  const firstPending = pending.length ? db.contents.find((c) => c.id === pending[0].contentId) : null;
  const series = channelSeries(db, range);
  const recent = [...db.posts].sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt)).slice(0, 5);
  const allRange = { from: '2000-01-01', to: addDays(now.toISOString(), 1) };
  return (
    <>
      <PageHeader title="Tổng quan đăng tin" id="S01" desc="Marketing bất động sản"
        actions={<>
          <FilterSelect value={days} onChange={setDays} options={[['7', '7 ngày'], ['30', '30 ngày'], ['90', '90 ngày']]} className="fsel-auto" />
          <Link to="/marketing/composer" className="btn btn-create btn-lg"><Icon name="plus" size={22} />Tạo tin</Link>
        </>} />
      <div className="kpis kpi-dash">
        <StatCard icon="house" value={k.active_properties.value ?? 0} label="Nhà đang quảng bá" to="/marketing/properties" />
        <StatCard icon="clipboard" value={postsInRange.length} label="Tin đã đăng mẫu" to="/marketing/posts" />
        <StatCard icon="clock" tone="amber" value={k.pending_review.value ?? 0} label="Chờ duyệt" to={firstPending ? `/marketing/review/${firstPending.id}` : '/marketing/composer'} />
        <StatCard icon="users" value={k.leads.value ?? 0} label="Khách quan tâm mẫu" to="/marketing/leads" />
      </div>

      <div className="dash-row">
        <Panel title="Hiệu quả theo kênh" actions={<span className="chip-mau" title="Lượt tiếp cận lấy từ số liệu mô phỏng/nhập tay; chưa có số liệu API thực.">Dữ liệu mẫu</span>}>
          {series.length === 0 ? <Empty>Chưa có dữ liệu.</Empty> : <GroupedBars data={series} />}
          <div className="chart-legend"><span><i style={{ background: 'var(--g-800)' }} />Lượt tiếp cận</span><span><i style={{ background: 'var(--g-300)' }} />Khách quan tâm</span></div>
        </Panel>
        <Panel title="Việc cần ưu tiên">
          <div className="prio">
            <Link to="/marketing/tasks/property-changes">
              <span className="p-ic tile-green"><Icon name="tag" size={24} /></span>
              <span><strong>{needUpdate} tin cần cập nhật giá</strong><span className="sub">Giá trên tin chưa khớp với kho nhà{needRemoval ? ` · ${needRemoval} tin cần gỡ` : ''}</span></span>
              <Icon name="chevronRight" size={20} className="ic-go" />
            </Link>
            <Link to={firstPending ? `/marketing/review/${firstPending.id}` : '/marketing/composer'}>
              <span className="p-ic tile-amber"><Icon name="file" size={24} /></span>
              <span><strong>{pending.length} tin chờ duyệt</strong><span className="sub">Chờ kiểm tra nội dung trước khi đăng</span></span>
              <Icon name="chevronRight" size={20} className="ic-go" />
            </Link>
            <Link to="/marketing/calendar">
              <span className="p-ic tile-green"><Icon name="calendar" size={24} /></span>
              <span><strong>{todayJobs.length} lịch đăng hôm nay</strong><span className="sub">Đã lên lịch, chuẩn bị nội dung</span></span>
              <Icon name="chevronRight" size={20} className="ic-go" />
            </Link>
          </div>
        </Panel>
      </div>

      <Panel title="Lịch hôm nay" className="mb">
        {todayJobs.length === 0 ? <Empty>Hôm nay chưa có lịch đăng. <Link to="/marketing/calendar/new">Lên lịch</Link></Empty> : (
          <div className="today-grid">
            {todayJobs.slice(0, 4).map((j, i) => {
              const t = db.targets.find((x) => x.id === j.targetId);
              return (
                <Link key={j.id} to={j.state === 'MANUAL_PENDING' ? `/marketing/jobs/${j.id}/manual` : `/marketing/jobs?focus=${j.id}`} className="today-card" title={`${j.code} · ${t?.displayName} · ${j.state}`}>
                  <span className="t"><Icon name={i === 0 ? 'calendar' : 'clock'} size={20} />{isoToVnLocal(j.scheduledAt).slice(11)}</span>
                  <span className="d"><ChannelLogo kind={t?.platform ?? ''} size={24} />Đăng tin lên {CHANNEL_SHORT[t?.platform ?? ''] ?? t?.displayName}</span>
                </Link>
              );
            })}
          </div>
        )}
        {todayJobs.length > 4 && <p className="small" style={{ marginTop: '.5rem' }}><Link to="/marketing/calendar">+{todayJobs.length - 4} lịch khác hôm nay</Link></p>}
      </Panel>

      <Panel title="Tin đăng gần đây" className="mt">
        {recent.length === 0 ? <Empty>Chưa có tin đã đăng.</Empty> : (
          <div className="table-wrap"><table className="dtable"><thead><tr><th>Mã tin</th><th>Ảnh minh họa</th><th>Tiêu đề</th><th>Kênh đăng</th><th>Ngày đăng</th><th>Lượt tiếp cận</th><th>Khách quan tâm</th><th>Trạng thái</th><th aria-label="Thao tác" /></tr></thead><tbody>
            {recent.map((p) => {
              const t = db.targets.find((x) => x.id === p.targetId);
              const views = postMetric(db, p.id, 'views', allRange);
              const pill = postPill(p);
              return (
                <tr key={p.id}>
                  <td><Link className="code-link" to={`/marketing/posts/${p.id}`}>{p.code}</Link></td>
                  <td><PropPhoto db={db} propertyId={p.propertyId} w={116} h={60} /></td>
                  <td style={{ maxWidth: 260 }}>{p.snapshot.title}</td>
                  <td><ChannelCell kind={t?.platform ?? ''} /></td>
                  <td>{fmtDate(p.confirmedAt)}</td>
                  <td title={views.source ? `Nguồn: ${views.source}` : 'Chưa có số liệu'}>{views.latest ?? '—'}</td>
                  <td>{db.leads.filter((l) => l.postId === p.id).length}</td>
                  <td>{pill}</td>
                  <td><MoreMenu items={[{ label: 'Xem chi tiết', to: `/marketing/posts/${p.id}` }, { label: 'Lịch sử đăng tin', to: '/marketing/posts' }]} /></td>
                </tr>
              );
            })}
          </tbody></table></div>
        )}
      </Panel>
    </>
  );
}

function niceMax(v: number) {
  if (v <= 5) return 5;
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 4, 5, 10]) if (m * step >= v) return m * step;
  return 10 * step;
}

function GroupedBars({ data }: { data: { label: string; kind: string; reach: number | null; leads: number }[] }) {
  const W = 660, H = 220, L = 44, B = 32, T = 14;
  const max = niceMax(Math.max(1, ...data.map((d) => Math.max(d.reach ?? 0, d.leads))) * 1.1);
  const ticks = [0, 1, 2, 3, 4, 5].map((i) => Math.round((max / 5) * i));
  const plotH = H - B - T;
  const gw = (W - L - 10) / data.length;
  const bw = Math.min(58, gw * 0.36);
  const y = (v: number) => T + plotH - (v / max) * plotH;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Biểu đồ lượt tiếp cận và khách quan tâm theo kênh: ${data.map((d) => `${d.label} ${d.reach ?? 'chưa có'} lượt, ${d.leads} khách`).join('; ')}`}>
      {ticks.map((t) => <g key={t}><line x1={L} x2={W - 6} y1={y(t)} y2={y(t)} stroke="#e3e8e5" /><text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="13" fill="#3d4a44">{t}</text></g>)}
      {data.map((d, i) => {
        const x0 = L + gw * i + gw / 2 - bw;
        const r = d.reach ?? 0;
        return (
          <g key={d.kind}>
            <rect x={x0} y={y(r)} width={bw} height={Math.max(0, T + plotH - y(r))} fill="var(--g-800)" rx="2" />
            <text x={x0 + bw / 2} y={y(r) - 6} textAnchor="middle" fontSize="13" fontWeight="600" fill="#1d2a23">{d.reach ?? '—'}</text>
            <rect x={x0 + bw} y={y(d.leads)} width={bw} height={Math.max(0, T + plotH - y(d.leads))} fill="var(--g-300)" rx="2" />
            <text x={x0 + bw * 1.5} y={y(d.leads) - 6} textAnchor="middle" fontSize="13" fontWeight="600" fill="#1d2a23">{d.leads}</text>
            <text x={x0 + bw} y={H - 8} textAnchor="middle" fontSize="14" fill="#1d2a23">{d.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

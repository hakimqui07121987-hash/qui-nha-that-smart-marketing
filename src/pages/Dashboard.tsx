import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Stat, Badge, Btn, Empty } from '../ui/kit';
import { overview } from '../domain/analytics';
import { addDays, fmtDateTime, formatVnd, formatTy } from '../domain/util';
import { verificationStatus } from '../domain/property';
import { CHANNEL_LABELS } from '../domain/content';

export default function Dashboard() {
  const { db, now, workerTick } = useStore();
  const [days, setDays] = useState(30);
  const range = useMemo(() => ({ from: addDays(now.toISOString(), -days), to: addDays(now.toISOString(), 1) }), [now, days]);
  const o = useMemo(() => overview(db, now, range), [db, now, range]);
  const upcoming = db.jobs.filter((j) => ['QUEUED', 'MANUAL_PENDING', 'HOLD', 'UNKNOWN'].includes(j.state)).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).slice(0, 8);
  const stale = db.properties.filter((p) => p.status !== 'STOPPED' && p.status !== 'ARCHIVED' && !verificationStatus(db, p, now).eligible);
  const fmt = (v: number | null, unit: string) => v === null ? 'N/A' : unit === 'đ' ? formatVnd(v) : `${v.toLocaleString('vi-VN')}${unit === '%' ? '%' : ''}`;
  return (
    <>
      <PageHeader title="Tổng quan Marketing" id="S01" desc="KPI có định nghĩa và nguồn. Dữ liệu DEMO tách riêng – không tính là số liệu live."
        actions={<>
          <select aria-label="Khoảng thời gian" value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 'auto' }}>
            <option value={7}>7 ngày</option><option value={30}>30 ngày</option><option value={90}>90 ngày</option>
          </select>
          <Btn onClick={workerTick}>Chạy worker ngay</Btn>
          <Link to="/marketing/composer" className="btn btn-primary">+ Soạn tin</Link>
        </>} />
      <div className="banner banner-info">Chế độ <strong>DEMO</strong>: mọi nhà, ảnh, khách, số liệu là giả lập. Kết nối API live đang tắt – đăng thủ công qua gói đăng và xác nhận bằng URL.</div>
      <div className="grid g4">
        {o.kpis.map((k) => (
          <Stat key={k.key} label={k.label} value={fmt(k.value, k.unit)} sub={<span title={k.definition}>Nguồn: {k.source} · ⓘ {k.definition}</span>} to={k.link} tone={k.key === 'posts_mock' ? 'purple' : undefined} />
        ))}
      </div>
      <div className="grid g4" style={{ marginTop: '1rem' }}>
        <Stat label="Nhà cần xác minh lại" value={o.alerts.stale} tone={o.alerts.stale ? 'red' : undefined} to="/marketing/tasks/property-changes" />
        <Stat label="Việc mở (giá/hết hạn/gỡ)" value={o.alerts.openTasks} tone={o.alerts.openTasks ? 'amber' : undefined} to="/marketing/tasks/property-changes" />
        <Stat label="Job lỗi / giữ / không rõ" value={`${o.alerts.failedJobs} / ${o.alerts.unknownJobs}`} tone={o.alerts.failedJobs + o.alerts.unknownJobs ? 'red' : undefined} to="/marketing/jobs" sub="UNKNOWN cần đối soát" />
        <Stat label="Chăm sóc khách quá hạn" value={o.alerts.overdue} tone={o.alerts.overdue ? 'red' : undefined} to="/marketing/followups" sub={`${o.alerts.manualPending} tin chờ đăng thủ công`} />
      </div>
      <div className="grid g2" style={{ marginTop: '1rem' }}>
        <Card title="Lịch sắp tới & cần xử lý" actions={<Link to="/marketing/calendar" className="btn btn-sm">Mở lịch</Link>}>
          {upcoming.length === 0 ? <Empty>Không có lịch chờ.</Empty> : (
            <div className="table-wrap"><table><thead><tr><th>Job</th><th>Giờ (VN)</th><th>Đích</th><th>Trạng thái</th></tr></thead><tbody>
              {upcoming.map((j) => {
                const t = db.targets.find((x) => x.id === j.targetId);
                const p = db.properties.find((x) => x.id === j.propertyId);
                return <tr key={j.id}><td><Link to={j.state === 'MANUAL_PENDING' ? `/marketing/jobs/${j.id}/manual` : '/marketing/jobs'}>{j.code}</Link> <span className="muted small">{p?.code}</span></td><td>{fmtDateTime(j.scheduledAt)}</td><td>{t?.displayName} <Badge s={j.mode} /></td><td><Badge s={j.state} />{j.holdReason && <div className="muted small">{j.holdReason}</div>}</td></tr>;
              })}
            </tbody></table></div>
          )}
        </Card>
        <Card title="Nhà chưa đạt cổng xác minh" actions={<Link to="/marketing/properties" className="btn btn-sm">Kho nhà</Link>}>
          {stale.length === 0 ? <Empty>Tất cả nhà đang quảng bá đều đạt cổng.</Empty> : (
            <ul className="stack" style={{ paddingLeft: '1rem', margin: 0 }}>
              {stale.map((p) => { const vs = verificationStatus(db, p, now); return <li key={p.id}><Link to={`/marketing/properties/${p.id}/verification`}><strong>{p.code}</strong></Link> {p.area} · {formatTy(p.priceVnd)} <Badge s={p.status} /><div className="muted small">{vs.blockingReasons.slice(0, 2).join(' · ')}</div></li>; })}
            </ul>
          )}
        </Card>
      </div>
      <Card title="Hoạt động gần đây" className="" actions={<Link to="/marketing/admin/audit" className="btn btn-sm">Nhật ký</Link>}>
        <div className="table-wrap"><table><thead><tr><th>Thời gian</th><th>Hành động</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead><tbody>
          {db.audit.slice(0, 8).map((a) => <tr key={a.id}><td className="small">{fmtDateTime(a.at)}</td><td><code>{a.action}</code></td><td>{a.resource}</td><td className="small muted">{a.detail}</td></tr>)}
        </tbody></table></div>
        <p className="muted small" style={{ marginTop: '.5rem' }}>Kênh đang dùng: {Array.from(new Set(db.targets.filter((t) => t.active).map((t) => CHANNEL_LABELS[t.platform]))).join(', ')}.</p>
      </Card>
    </>
  );
}

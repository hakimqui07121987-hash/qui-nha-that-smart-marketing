import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Modal, KeyVal, download } from '../ui/kit';
import type { Task } from '../domain/types';
import { updatePostLink, resolvePostAction, createRepostDraft } from '../domain/schedule';
import { recordMetric, postMetric } from '../domain/analytics';
import { applyPropertyChange, runExpiryCheck, stopLabel } from '../domain/property';
import { CHANNEL_LABELS, latestVersion } from '../domain/content';
import { Icon, CHANNEL_SHORT } from '../ui/icons';
import { StatCard, PropPhoto, ChannelCell, MoreMenu, FilterSelect, SearchBox } from '../ui/shared';
import { postPill } from './common';
import { fmtDateTime, fmtDate, formatTy, toCsv, addDays, parsePriceVnd, uid, nowIso, vnLocalToIso, isoToVnLocal } from '../domain/util';

const TABS: [string, string, string[] | null][] = [
  ['all', 'Tất cả', null],
  ['active', 'Đang hoạt động', ['ACTIVE', 'UPDATED', 'PENDING_EVIDENCE']],
  ['update', 'Cần cập nhật', ['NEEDS_UPDATE', 'NEEDS_REMOVAL', 'UNKNOWN']],
  ['removed', 'Đã gỡ', ['REMOVED']],
];

export function PostsPage() {
  const { db } = useStore();
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [channel, setChannel] = useState('');
  const [mode, setMode] = useState('');
  const tabStates = TABS.find((t) => t[0] === tab)?.[2] ?? null;
  const text = q.trim().toLowerCase();
  const posts = [...db.posts].sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt)).filter((p) => {
    const t = db.targets.find((x) => x.id === p.targetId);
    const pr = db.properties.find((x) => x.id === p.propertyId);
    return (!tabStates || tabStates.includes(p.status))
      && (!channel || (t?.platform ?? '').split('_')[0] === channel)
      && (!mode || p.mode === mode)
      && (!text || [p.code, pr?.code, pr?.area, p.snapshot.title].some((s) => (s ?? '').toLowerCase().includes(text)));
  });
  const needPrice = db.posts.filter((p) => p.status === 'NEEDS_UPDATE').length;
  const pending = db.contents.filter((c) => latestVersion(db, c.id).status === 'REVIEW_PENDING');
  const exportCsv = () => download('lich-su-dang-tin.csv', toCsv(posts.map((p) => { const t = db.targets.find((x) => x.id === p.targetId); return { ma_bai: p.code, ma_nha: db.properties.find((x) => x.id === p.propertyId)?.code ?? '', kenh: t ? CHANNEL_LABELS[t.platform] : '', dich: t?.displayName ?? '', che_do: p.mode, xac_nhan: p.confirmationType, thoi_diem: p.confirmedAt, tieu_de: p.snapshot.title, gia_luc_dang: p.snapshot.priceVnd ?? '', url: p.url ?? '', remote_id: p.remoteId ?? '', trang_thai: p.status }; })), 'text/csv;charset=utf-8');
  const fams = Array.from(new Set(db.targets.map((t) => t.platform.split('_')[0])));
  return (
    <>
      <PageHeader title="Lịch sử đăng tin" id="S29" actions={<Btn className="btn-lg" onClick={exportCsv}><Icon name="download" size={21} />Xuất CSV</Btn>} />
      <div className="kpis k3">
        <StatCard icon="clipboard" value={db.posts.length} label="Tin đã đăng mẫu" />
        <StatCard icon="tag" tone="amber" value={needPrice} label="Cần cập nhật giá" to="/marketing/tasks/property-changes" />
        <StatCard icon="clock" tone="amber" value={pending.length} label="Chờ duyệt" to={pending[0] ? `/marketing/review/${pending[0].id}` : '/marketing/composer'} />
      </div>
      <section className="panel">
        <div className="ptabs" role="tablist" aria-label="Lọc theo trạng thái">
          {TABS.map(([k, l, st]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l} <span className="muted small">({st ? db.posts.filter((p) => st.includes(p.status)).length : db.posts.length})</span></button>)}
        </div>
        <div className="filters">
          <SearchBox value={q} onChange={setQ} placeholder="Tìm mã tin, mã nhà, khu vực" />
          <FilterSelect value={channel} onChange={setChannel} options={[['', 'Tất cả kênh'], ...fams.map((f) => [f, CHANNEL_SHORT[f === 'facebook' ? 'facebook_page' : f === 'zalo' ? 'zalo_personal' : f] ?? f] as [string, string])]} />
          <FilterSelect value={mode} onChange={setMode} options={[['', 'Tất cả chế độ'], ['MANUAL', 'Thủ công'], ['MOCK', 'Mô phỏng'], ['API', 'API']]} />
        </div>
        {posts.length === 0 ? <Empty>Không có tin khớp bộ lọc.</Empty> : <div className="table-wrap"><table className="dtable"><thead><tr><th>Mã tin</th><th>Mã nhà / khu vực</th><th>Kênh</th><th>Giá khi đăng</th><th>Phiên bản</th><th>Ngày đăng</th><th>Trạng thái</th><th aria-label="Thao tác" /></tr></thead><tbody>
          {posts.map((p) => {
            const t = db.targets.find((x) => x.id === p.targetId); const pr = db.properties.find((x) => x.id === p.propertyId);
            const v = db.versions.find((x) => x.id === p.contentVersionId);
            return (
              <tr key={p.id}>
                <td><Link className="code-link" to={`/marketing/posts/${p.id}`}>{p.code}</Link></td>
                <td><div className="lead-cell"><PropPhoto db={db} propertyId={p.propertyId} w={92} h={58} /><div><strong>{pr?.code ?? '—'}</strong><span>{pr?.area ?? ''}</span></div></div></td>
                <td><ChannelCell kind={t?.platform ?? ''} />{p.mode === 'MOCK' && <div className="small muted">mô phỏng</div>}</td>
                <td>{formatTy(p.snapshot.priceVnd)}{pr && pr.priceVnd !== p.snapshot.priceVnd && <div className="small warn-text">hiện {formatTy(pr.priceVnd)}</div>}</td>
                <td>r{v?.versionNo ?? '—'}</td>
                <td>{fmtDate(p.confirmedAt)}</td>
                <td>{postPill(p)}</td>
                <td><MoreMenu items={[
                  { label: 'Xem chi tiết & xử lý', to: `/marketing/posts/${p.id}` },
                  ...(p.url ? [{ label: 'Mở bài trên kênh', onClick: () => window.open(p.url!, '_blank', 'noopener,noreferrer') }] : []),
                  ...(v ? [{ label: 'Xem nội dung đã duyệt', to: `/marketing/review/${v.contentId}` }] : []),
                ]} /></td>
              </tr>
            );
          })}
        </tbody></table></div>}
        <p className="small muted" style={{ margin: '.8rem 0 0' }}>Lịch sử bất biến: tiêu đề và giá giữ theo dữ liệu lúc đăng dù CRM đã đổi. “Mô phỏng” là kết quả sandbox, không phải đăng thật.</p>
      </section>
    </>
  );
}

export function PostDetailPage() {
  const { id } = useParams();
  const { db, now, run } = useStore();
  const nav = useNavigate();
  const p = db.posts.find((x) => x.id === id);
  const [url, setUrl] = useState(''); const [rid, setRid] = useState('');
  const [act, setAct] = useState<'UPDATED' | 'REMOVED' | null>(null);
  const [evidence, setEvidence] = useState('');
  const [m, setM] = useState({ metric: 'views', kind: 'CUMULATIVE', value: '', at: isoToVnLocal(now.toISOString()) });
  if (!p) return <Empty>Không tìm thấy bài.</Empty>;
  const t = db.targets.find((x) => x.id === p.targetId)!;
  const pr = db.properties.find((x) => x.id === p.propertyId);
  const range = { from: '2000-01-01', to: addDays(now.toISOString(), 1) };
  const metrics = db.metrics.filter((x) => x.postId === p.id).sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const leads = db.leads.filter((l) => l.postId === p.id);
  return (
    <>
      <PageHeader title={`Bài đã đăng ${p.code}`} id="S30" desc={`${t.displayName} · ${CHANNEL_LABELS[t.platform]} · ${p.mode}`} actions={<><Badge s={p.status} />{pr && pr.status !== 'STOPPED' && <Btn onClick={() => { const r = run((d, c) => createRepostDraft(d, c, p.id), 'Đã tạo bản làm mới – cần duyệt mới'); if (r) nav(`/marketing/review/${r.content.id}`); }}>Đăng lại (bản mới)</Btn>}</>} />
      {p.status === 'NEEDS_UPDATE' && <div className="banner banner-warn">Dữ liệu nhà đã đổi – cần sửa bài trên kênh rồi xác nhận kèm bằng chứng. Hệ thống không tự nhận là đã sửa.</div>}
      {p.status === 'NEEDS_REMOVAL' && <div className="banner banner-err">Nhà {stopLabel(pr?.stopReason)} – cần gỡ hoặc đính chính bài trên kênh, sau đó xác nhận kèm bằng chứng.</div>}
      <div className="grid g2">
        <Card title="Snapshot lúc đăng (bất biến)">
          <KeyVal items={[['Tiêu đề', p.snapshot.title], ['Giá lúc đăng', formatTy(p.snapshot.priceVnd)], ['Revision', `r${p.snapshot.revision}`], ['Giá hiện tại', pr ? formatTy(pr.priceVnd) : '—'], ['Xác nhận', `${p.confirmationType} · ${fmtDateTime(p.confirmedAt)}`], ['URL', p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer nofollow">{p.url}</a> : <span className="warn-text">chưa có</span>], ['Remote ID', p.remoteId ?? '—']]} />
          <details style={{ marginTop: '.6rem' }}><summary>Nội dung đã đăng</summary><div className="preview-box small">{p.snapshot.body}</div></details>
        </Card>
        <div>
          <Card title="Cập nhật bằng chứng / link">
            <div className="grid g2"><Field label="URL (HTTPS)"><input value={url} onChange={(e) => setUrl(e.target.value)} /></Field><Field label="Remote ID"><input value={rid} onChange={(e) => setRid(e.target.value)} /></Field></div>
            <Btn style={{ marginTop: '.5rem' }} disabled={!url && !rid} onClick={() => run((d, c) => updatePostLink(d, c, p.id, { url, remoteId: rid, confirm: true }), 'Đã lưu bằng chứng') && (setUrl(''), setRid(''))}>Lưu link</Btn>
          </Card>
          <Card title="Xử lý vòng đời">
            <div className="row gap wrap">
              {p.status === 'NEEDS_UPDATE' && pr?.status !== 'STOPPED' && <Btn variant="primary" onClick={() => setAct('UPDATED')}>Đã sửa bài…</Btn>}
              {['NEEDS_REMOVAL', 'NEEDS_UPDATE', 'ACTIVE', 'UNKNOWN', 'PENDING_EVIDENCE'].includes(p.status) && <Btn variant="danger" onClick={() => setAct('REMOVED')}>Đã gỡ bài…</Btn>}
            </div>
            <h3>Lịch sử (append-only)</h3>
            {p.events.map((e, i) => <div key={i} className="small"><strong>{fmtDateTime(e.at)}</strong> <Badge s={e.type} label={e.type} /> {e.detail} <span className="muted">– {e.actor}</span></div>)}
          </Card>
        </div>
      </div>
      <Card title="Hiệu quả bài (FR-47)">
        <div className="grid g4">
          {(['views', 'interactions', 'clicks', 'leads'] as const).map((k) => { const r = postMetric(db, p.id, k, range); return <div key={k} className="stat"><span className="stat-label">{{ views: 'Lượt xem', interactions: 'Tương tác', clicks: 'Click', leads: 'Lead (nhập)' }[k]}</span><span className="stat-value">{r.latest ?? 'N/A'}</span><span className="stat-sub">{r.delta !== null ? `tăng ${r.delta} trong kỳ` : 'chưa đủ mốc tính delta'} · {r.source ?? 'không có dữ liệu'}</span></div>; })}
        </div>
        <p className="small muted">Lũy kế lấy mốc mới nhất – không cộng dồn các snapshot. Thiếu dữ liệu là N/A, không coi là 0. Lead gắn bài: {leads.length}.</p>
        <div className="grid g4" style={{ marginTop: '.6rem' }}>
          <Field label="Chỉ số"><select value={m.metric} onChange={(e) => setM({ ...m, metric: e.target.value })}><option value="views">Lượt xem</option><option value="interactions">Tương tác</option><option value="clicks">Click</option><option value="leads">Lead</option></select></Field>
          <Field label="Loại"><select value={m.kind} onChange={(e) => setM({ ...m, kind: e.target.value })}><option value="CUMULATIVE">Lũy kế</option><option value="PERIOD_DELTA">Tăng trong kỳ</option></select></Field>
          <Field label="Giá trị"><input type="number" min={0} value={m.value} onChange={(e) => setM({ ...m, value: e.target.value })} /></Field>
          <Field label="Thời điểm ghi nhận"><input type="datetime-local" value={m.at} onChange={(e) => setM({ ...m, at: e.target.value })} /></Field>
        </div>
        <Btn style={{ marginTop: '.5rem' }} disabled={m.value === ''} onClick={() => run((d, c) => recordMetric(d, c, { postId: p.id, metric: m.metric as any, kind: m.kind as any, value: Number(m.value), observedAt: vnLocalToIso(m.at), source: p.mode === 'MOCK' ? 'MOCK' : 'MANUAL' }), 'Đã ghi số liệu') && setM({ ...m, value: '' })}>Nhập số liệu thủ công</Btn>
        {metrics.length > 0 && <div className="table-wrap" style={{ marginTop: '.6rem' }}><table><thead><tr><th>Thời điểm</th><th>Chỉ số</th><th>Loại</th><th>Giá trị</th><th>Nguồn</th></tr></thead><tbody>{metrics.map((x) => <tr key={x.id}><td>{fmtDateTime(x.observedAt)}</td><td>{x.metric}</td><td>{x.kind}</td><td>{x.value}</td><td>{x.source}</td></tr>)}</tbody></table></div>}
      </Card>
      <Modal open={!!act} onClose={() => setAct(null)} title={act === 'UPDATED' ? 'Xác nhận đã sửa bài' : 'Xác nhận đã gỡ bài'} footer={<><Btn onClick={() => setAct(null)}>Hủy</Btn><Btn variant="primary" disabled={!evidence.trim()} onClick={() => { if (act && run((d, c) => resolvePostAction(d, c, p.id, act, evidence), 'Đã ghi nhận kèm bằng chứng')) { setAct(null); setEvidence(''); } }}>Xác nhận</Btn></>}>
        <Field label="Bằng chứng (bắt buộc)" hint="VD: URL bài đã sửa giá, hoặc mô tả ảnh chụp màn hình xác nhận đã gỡ."><textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} /></Field>
      </Modal>
    </>
  );
}

const TASK_LABEL: Record<string, string> = { PRICE_CHANGE: 'Giá/dữ liệu đổi', EXPIRED: 'Hết hạn xác minh', STOP: 'Gỡ bài (đã bán/cọc)', RECONCILE: 'Đối soát job', REPLY: 'Phản hồi', CARE: 'Chăm sóc', VIEW: 'Hẹn xem', STRATEGY: 'Chiến lược' };

export function PropertyChangesPage() {
  const { db, run } = useStore();
  const [filter, setFilter] = useState('OPEN');
  const [type, setType] = useState('');
  const [resolve, setResolve] = useState<Task | null>(null);
  const [evidence, setEvidence] = useState('');
  const props = db.properties.filter((p) => p.status !== 'STOPPED' && p.status !== 'ARCHIVED');
  const [ev, setEv] = useState({ propertyId: props[0]?.id ?? '', price: '4,75 tỷ', eventId: '' });
  const tasks = db.tasks.filter((t) => (!filter || t.status === filter) && (!type || t.type === type));
  const link = (t: Task) => t.entityType === 'post' ? `/marketing/posts/${t.entityId}` : t.entityType === 'job' ? `/marketing/jobs?focus=${t.entityId}` : t.entityType === 'property' ? `/marketing/properties/${t.entityId}/verification` : t.entityType === 'lead' ? `/marketing/leads/${t.entityId}` : '/marketing/strategy';
  const sendEvent = () => {
    const p = db.properties.find((x) => x.id === ev.propertyId); const price = parsePriceVnd(ev.price);
    if (!p || !price) return;
    const eventId = ev.eventId.trim() || uid('evt');
    run((d, c) => applyPropertyChange(d, c, p.id, { priceVnd: price }, { source: 'EVENT', eventId, newRevision: p.revision + 1, reason: 'PropertyChanged event' }), (r) => r.duplicate ? `Sự kiện ${eventId} đã xử lý trước đó (dedupe) – bỏ qua` : r.ignored ? 'Revision cũ – bỏ qua' : r.changedFields.length ? `r${r.newRevision}: giữ lịch, thu hồi duyệt, ${r.tasksCreated} việc mới` : 'Không có thay đổi');
    setEv({ ...ev, eventId });
  };
  return (
    <>
      <PageHeader title="Trung tâm thay đổi giá & hết hạn" id="S31" desc="Giá/ảnh/trạng thái đổi → revision mới → giữ/hủy job, thu hồi duyệt, ảnh giá cũ STALE, việc sửa/gỡ từng bài. Quí xác nhận kèm bằng chứng." actions={<Btn onClick={() => run((d, c) => runExpiryCheck(d, c), (r) => `Kiểm tra hết hạn: ${r.created} việc mới, ${r.held} job bị giữ`)}>Kiểm tra hết hạn ngay</Btn>} />
      <Card title="Giả lập sự kiện PropertyChanged (adapter CRM)">
        <div className="grid g4">
          <Field label="Nhà"><select value={ev.propertyId} onChange={(e) => setEv({ ...ev, propertyId: e.target.value, eventId: '' })}>{props.map((p) => <option key={p.id} value={p.id}>{p.code} · {formatTy(p.priceVnd)} · r{p.revision}</option>)}</select></Field>
          <Field label="Giá mới"><input value={ev.price} onChange={(e) => setEv({ ...ev, price: e.target.value })} /></Field>
          <Field label="Event ID" hint="Gửi lại cùng ID để thử dedupe"><input value={ev.eventId} onChange={(e) => setEv({ ...ev, eventId: e.target.value })} placeholder="tự sinh" /></Field>
          <div className="row" style={{ alignItems: 'flex-end' }}><Btn variant="primary" onClick={sendEvent}>Gửi sự kiện</Btn></div>
        </div>
      </Card>
      <Card title={`Việc cần xử lý (${tasks.length})`} actions={<>
        <select value={type} onChange={(e) => setType(e.target.value)} style={{ width: 'auto' }} aria-label="Loại việc"><option value="">Mọi loại</option>{Object.entries(TASK_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 'auto' }} aria-label="Trạng thái việc"><option value="OPEN">Đang mở</option><option value="DONE">Đã xong</option><option value="DISMISSED">Bác bỏ</option><option value="">Tất cả</option></select></>}>
        {tasks.length === 0 ? <Empty>Không có việc.</Empty> : <div className="table-wrap"><table><thead><tr><th>Loại</th><th>Việc</th><th>Ưu tiên</th><th>Hạn</th><th>Trạng thái</th><th></th></tr></thead><tbody>
          {tasks.map((t) => <tr key={t.id}><td><Badge s={t.type === 'STOP' ? 'NEEDS_REMOVAL' : t.type === 'PRICE_CHANGE' ? 'NEEDS_UPDATE' : t.type === 'EXPIRED' ? 'EXPIRED' : 'QUEUED'} label={TASK_LABEL[t.type]} /></td><td><Link to={link(t)}>{t.title}</Link>{t.resolutionEvidence && <div className="small muted">Bằng chứng: {t.resolutionEvidence}</div>}</td><td>{t.priority === 'HIGH' ? <Badge s="FAIL" label="Cao" /> : <Badge s="DRAFT" label="Thường" />}</td><td className="small">{fmtDateTime(t.dueAt)}</td><td><Badge s={t.status} /></td>
            <td>{t.status === 'OPEN' && (t.type === 'PRICE_CHANGE' || t.type === 'STOP' ? <Link className="btn btn-sm" to={link(t)}>Xử lý bài</Link> : t.type === 'RECONCILE' ? <Link className="btn btn-sm" to={link(t)}>Đối soát</Link> : <Btn small onClick={() => setResolve(t)}>Hoàn tất…</Btn>)}</td></tr>)}
        </tbody></table></div>}
      </Card>
      <Modal open={!!resolve} onClose={() => setResolve(null)} title="Hoàn tất việc" footer={<><Btn onClick={() => setResolve(null)}>Hủy</Btn><Btn variant="primary" disabled={!evidence.trim()} onClick={() => { if (resolve && run((d, c) => { const x = d.tasks.find((y) => y.id === resolve.id)!; if (x.type === 'EXPIRED') { const p = d.properties.find((pp) => pp.id === x.entityId); const okNow = p && !d.verifications.filter((v) => v.propertyId === p.id && !v.invalidatedAt).some((v) => new Date(v.expiresAt) <= c.now && d.verifications.filter((w) => w.propertyId === p.id && w.itemKey === v.itemKey).sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt))[0].id === v.id); if (!okNow) throw new (class extends Error { code = 'X'; })('Chưa tái xác minh – cập nhật Cổng xác minh trước.'); } x.status = 'DONE'; x.completedAt = nowIso(c); x.resolutionEvidence = evidence; }, 'Đã hoàn tất')) { setResolve(null); setEvidence(''); } }}>Hoàn tất</Btn></>}>
        <p>{resolve?.title}</p>
        {resolve?.type === 'EXPIRED' && <p className="small muted">Việc hết hạn chỉ hoàn tất sau khi đã tái xác minh mục tương ứng ở Cổng xác minh.</p>}
        <Field label="Ghi chú/bằng chứng"><textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} /></Field>
      </Modal>
    </>
  );
}

import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Modal, Tabs } from '../ui/kit';
import type { PublishJob } from '../domain/types';
import { checkScheduleGates, createSchedule, rescheduleJob, previewBatch, confirmBatch, repostCandidates, createRepostDraft, type BatchPreview } from '../domain/schedule';
import { CHANNEL_LABELS, latestVersion } from '../domain/content';
import { vnLocalToIso, isoToVnLocal, vnDateKey, fmtDateTime, addDays, addMinutes, VN_OFFSET_MS, formatTy } from '../domain/util';

const DOW = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function approvedVersions(db: ReturnType<typeof useStore>['db']) {
  return db.versions.filter((v) => v.status === 'APPROVED' && db.approvals.some((a) => a.contentVersionId === v.id && a.status === 'ACTIVE'));
}

export function CalendarPage() {
  const { db, now, run } = useStore();
  const nav = useNavigate();
  const [view, setView] = useState('month');
  const [anchor, setAnchor] = useState(() => vnDateKey(now.toISOString()));
  const [drop, setDrop] = useState<string | null>(null);
  const [move, setMove] = useState<{ job: PublishJob; day: string } | null>(null);
  const [moveTime, setMoveTime] = useState('19:00');
  const [targetFilter, setTargetFilter] = useState('');
  const jobs = db.jobs.filter((j) => j.state !== 'CANCELLED' || view !== 'month').filter((j) => !targetFilter || j.targetId === targetFilter);
  const byDay = useMemo(() => { const m = new Map<string, PublishJob[]>(); for (const j of jobs) { const k = vnDateKey(j.scheduledAt); m.set(k, [...(m.get(k) ?? []), j].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))); } return m; }, [jobs]);
  const [y, mo, d] = anchor.split('-').map(Number);
  const days: string[] = [];
  if (view === 'month') {
    const first = new Date(Date.UTC(y, mo - 1, 1));
    const offset = (first.getUTCDay() + 6) % 7;
    for (let i = -offset; i < 42 - offset; i++) days.push(new Date(Date.UTC(y, mo - 1, 1 + i)).toISOString().slice(0, 10));
  } else if (view === 'week') {
    const cur = new Date(Date.UTC(y, mo - 1, d)); const off = (cur.getUTCDay() + 6) % 7;
    for (let i = 0; i < 7; i++) days.push(new Date(Date.UTC(y, mo - 1, d - off + i)).toISOString().slice(0, 10));
  } else days.push(anchor);
  const shift = (n: number) => { const dt = new Date(Date.UTC(y, mo - 1, d)); if (view === 'month') dt.setUTCMonth(dt.getUTCMonth() + n); else dt.setUTCDate(dt.getUTCDate() + n * (view === 'week' ? 7 : 1)); setAnchor(dt.toISOString().slice(0, 10)); };
  const today = vnDateKey(now.toISOString());
  const reposts = repostCandidates(db, now);
  const Ev = ({ j }: { j: PublishJob }) => {
    const t = db.targets.find((x) => x.id === j.targetId); const p = db.properties.find((x) => x.id === j.propertyId);
    const hm = isoToVnLocal(j.scheduledAt).slice(11);
    const movable = ['QUEUED', 'HOLD', 'PLANNED', 'READY'].includes(j.state);
    return <a href="#" className={`ev st-${j.state}`} draggable={movable} onDragStart={(e) => e.dataTransfer.setData('text/plain', j.id)} title={`${j.code} · ${t?.displayName} · ${j.state}${j.holdReason ? ' · ' + j.holdReason : ''}`}
      onClick={(e) => { e.preventDefault(); nav(j.state === 'MANUAL_PENDING' ? `/marketing/jobs/${j.id}/manual` : `/marketing/jobs?focus=${j.id}`); }}>{hm} {p?.code ?? ''} · {t?.displayName}</a>;
  };
  return (
    <>
      <PageHeader title="Lịch đăng đa kênh" id="S24" desc="Giờ hiển thị theo Asia/Ho_Chi_Minh, lưu UTC. Kéo thả để đổi lịch – luôn mở xác nhận và kiểm xung đột."
        actions={<><Link className="btn" to="/marketing/batch">Đăng nhiều tin</Link><Link className="btn btn-primary" to="/marketing/calendar/new">+ Tạo lịch</Link></>} />
      <Card>
        <div className="row gap wrap between" style={{ marginBottom: '.6rem' }}>
          <div className="row gap"><Btn small onClick={() => shift(-1)} aria-label="Trước">‹</Btn><strong>{view === 'month' ? `Tháng ${mo}/${y}` : view === 'week' ? `Tuần ${days[0].split('-').reverse().join('/')} – ${days[6].split('-').reverse().join('/')}` : anchor.split('-').reverse().join('/')}</strong><Btn small onClick={() => shift(1)} aria-label="Sau">›</Btn><Btn small variant="ghost" onClick={() => setAnchor(today)}>Hôm nay</Btn></div>
          <div className="row gap wrap">
            <select value={targetFilter} onChange={(e) => setTargetFilter(e.target.value)} style={{ width: 'auto' }} aria-label="Lọc đích"><option value="">Tất cả đích</option>{db.targets.map((t) => <option key={t.id} value={t.id}>{t.displayName}</option>)}</select>
            <Tabs value={view} onChange={setView} tabs={[{ key: 'month', label: 'Tháng' }, { key: 'week', label: 'Tuần' }, { key: 'day', label: 'Ngày' }]} />
          </div>
        </div>
        {view !== 'day' ? (
          <div className="cal">
            {DOW.map((x) => <div key={x} className="cal-h">{x}</div>)}
            {days.map((day) => (
              <div key={day} className={`cal-cell${view === 'month' && Number(day.slice(5, 7)) !== mo ? ' other' : ''}${day === today ? ' today' : ''}${drop === day ? ' drop' : ''}`} style={view === 'week' ? { minHeight: 220 } : undefined}
                onDragOver={(e) => { e.preventDefault(); setDrop(day); }} onDragLeave={() => setDrop(null)}
                onDrop={(e) => { e.preventDefault(); setDrop(null); const j = db.jobs.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (j) { setMove({ job: j, day }); setMoveTime(isoToVnLocal(j.scheduledAt).slice(11)); } }}>
                <div className="cal-day">{Number(day.slice(8))}</div>
                {(byDay.get(day) ?? []).slice(0, view === 'week' ? 12 : 4).map((j) => <Ev key={j.id} j={j} />)}
                {(byDay.get(day)?.length ?? 0) > (view === 'week' ? 12 : 4) && <span className="small muted">+{byDay.get(day)!.length - 4}</span>}
              </div>
            ))}
          </div>
        ) : (
          <div>{(byDay.get(anchor) ?? []).length === 0 ? <Empty>Không có lịch trong ngày.</Empty> : byDay.get(anchor)!.map((j) => <div key={j.id} style={{ marginBottom: 6 }}><Ev j={j} /></div>)}</div>
        )}
        <p className="muted small" style={{ marginTop: '.5rem' }}>Màu: xanh dương = chờ, vàng = chờ đăng thủ công, đỏ = giữ/lỗi/không rõ, xanh lá = đã đăng có bằng chứng, tím = mock.</p>
      </Card>
      <Card title={`Gợi ý đăng lại (FR-33) – ${reposts.length}`}>
        {reposts.length === 0 ? <p className="muted small">Chưa có bài phù hợp (bài ≥ 7 ngày, nhà còn bán, còn hiệu lực xác minh). Nhà đã bán/cọc không bao giờ được đề xuất.</p> : reposts.map((p) => {
          const pr = db.properties.find((x) => x.id === p.propertyId);
          return <div key={p.id} className="row gap wrap small"><strong>{p.code}</strong> {pr?.code} · đăng {fmtDateTime(p.confirmedAt)} · giá lúc đăng {formatTy(p.snapshot.priceVnd)} → hiện {formatTy(pr?.priceVnd)} <Btn small onClick={() => { const r = run((d, c) => createRepostDraft(d, c, p.id), 'Đã tạo bản nháp làm mới – cần duyệt mới'); if (r) nav(`/marketing/review/${r.content.id}`); }}>Tạo bản làm mới</Btn></div>;
        })}
      </Card>
      <Modal open={!!move} onClose={() => setMove(null)} title="Xác nhận đổi lịch" footer={<><Btn onClick={() => setMove(null)}>Hủy</Btn><Btn variant="primary" onClick={() => { if (move && run((d, c) => rescheduleJob(d, c, move.job.id, vnLocalToIso(`${move.day}T${moveTime}`), true), 'Đã đổi lịch')) setMove(null); }}>Đổi lịch</Btn></>}>
        {move && <><p>{move.job.code}: {fmtDateTime(move.job.scheduledAt)} → <strong>{move.day.split('-').reverse().join('/')}</strong></p><Field label="Giờ (VN)"><input type="time" value={moveTime} onChange={(e) => setMoveTime(e.target.value)} /></Field><p className="muted small">Hệ thống kiểm lại phê duyệt, cổng xác minh, hard cap và giãn cách trước khi lưu.</p></>}
      </Modal>
    </>
  );
}

export function NewSchedulePage() {
  const { db, now, run } = useStore();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const versions = approvedVersions(db);
  const [versionId, setVersionId] = useState(sp.get('version') ?? versions[0]?.id ?? '');
  const ap = db.approvals.find((a) => a.contentVersionId === versionId && a.status === 'ACTIVE');
  const targets = db.targets.filter((t) => t.active && (!ap || !ap.scopeTargetIds.length || ap.scopeTargetIds.includes(t.id)));
  const [targetId, setTargetId] = useState(targets[0]?.id ?? '');
  const [local, setLocal] = useState(() => isoToVnLocal(addDays(now.toISOString(), 1)).slice(0, 11) + '19:00');
  const iso = (() => { try { return vnLocalToIso(local); } catch { return ''; } })();
  const chk = useMemo(() => versionId && targetId && iso ? checkScheduleGates(db, now, { versionId, targetId, scheduledAt: iso }) : null, [db, now, versionId, targetId, iso]);
  const v = db.versions.find((x) => x.id === versionId);
  const c = v ? db.contents.find((x) => x.id === v.contentId) : null;
  return (
    <>
      <PageHeader title="Tạo và kiểm tra lịch đăng" id="S25" desc="Chỉ bản đã duyệt. Giờ nhập theo giờ Việt Nam, lưu UTC. Kiểm cap/đích/quyền/xung đột trước khi tạo; tại giờ đăng kiểm lại lần nữa." />
      {versions.length === 0 ? <Empty action={<Link className="btn" to="/marketing/composer">Soạn & duyệt tin</Link>}>Chưa có phiên bản nào được duyệt.</Empty> : (
        <div className="grid g2">
          <Card title="Thông tin lịch">
            <div className="stack">
              <Field label="Phiên bản đã duyệt"><select value={versionId} onChange={(e) => setVersionId(e.target.value)}>{versions.map((x) => { const cc = db.contents.find((y) => y.id === x.contentId)!; const p = db.properties.find((y) => y.id === cc.propertyId); return <option key={x.id} value={x.id}>{cc.code} v{x.versionNo} · {p?.code ?? 'tìm nguồn'} · {CHANNEL_LABELS[cc.channelKind]}</option>; })}</select></Field>
              <Field label="Đích (trong phạm vi đã duyệt)"><select value={targetId} onChange={(e) => setTargetId(e.target.value)}>{targets.map((t) => <option key={t.id} value={t.id}>{t.displayName} · {t.mode === 'MANUAL' ? 'thủ công' : t.mode}</option>)}</select></Field>
              <Field label="Thời gian (giờ Việt Nam)" hint={iso ? `Lưu UTC: ${iso}` : ''}><input type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} /></Field>
              <Btn variant="primary" disabled={!chk?.ok} onClick={() => { const r = run((d, ctx) => createSchedule(d, ctx, { versionId, targetId, scheduledAt: iso }), (r) => r.duplicate ? 'Lịch đã tồn tại (idempotent) – không tạo trùng' : `Đã tạo ${r.job.code}`); if (r) nav('/marketing/calendar'); }}>Tạo lịch</Btn>
            </div>
          </Card>
          <Card title="Kiểm tra cổng">
            {!chk ? <p className="muted">Chọn đủ thông tin.</p> : <>
              {chk.ok ? <div className="banner banner-ok">✓ Hợp lệ – có thể tạo lịch.</div> : <ul className="issues">{chk.errors.map((e, i) => <li key={i} className="issue-block">⛔ {e.message} <code className="code-tag">{e.code}</code></li>)}</ul>}
              {chk.warnings.map((w) => <p key={w} className="warn-text small">⚠️ {w}</p>)}
              {chk.suggestion && <p>Gợi ý giãn lịch: <Btn small onClick={() => setLocal(isoToVnLocal(chk.suggestion!))}>{fmtDateTime(chk.suggestion)}</Btn></p>}
            </>}
            {v && c && <div className="preview-box small" style={{ marginTop: '.6rem', maxHeight: 260, overflow: 'auto' }}><strong>{v.title}</strong>{'\n\n'}{v.body}</div>}
          </Card>
        </div>
      )}
    </>
  );
}

export function BatchPage() {
  const { db, now, run } = useStore();
  const versions = db.versions.filter((v) => ['APPROVED', 'DRAFT', 'REVIEW_PENDING'].includes(v.status) && latestVersion(db, v.contentId).id === v.id && !db.contents.find((c) => c.id === v.contentId)?.locked);
  const [selV, setSelV] = useState<string[]>([]);
  const [selT, setSelT] = useState<string[]>([]);
  const [start, setStart] = useState(() => isoToVnLocal(addDays(now.toISOString(), 1)).slice(0, 11) + '09:00');
  const [gap, setGap] = useState(120);
  const [preview, setPreview] = useState<BatchPreview | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<{ jobIds: string[]; rejected: { itemId: string; reason: string }[] } | null>(null);
  const build = () => {
    let t = vnLocalToIso(start); const items: { versionId: string; targetId: string; scheduledAt: string }[] = [];
    for (const v of selV) for (const tg of selT) { items.push({ versionId: v, targetId: tg, scheduledAt: t }); t = addMinutes(t, gap); }
    const pv = run((d, c) => previewBatch(d, c, items));
    if (pv) { setPreview(pv); setChosen(pv.items.filter((i) => i.ok).map((i) => i.id)); setResult(null); setConfirm(false); }
  };
  return (
    <>
      <PageHeader title="Chuẩn bị đăng nhiều tin" id="S26" desc="Preview ma trận đích × nội dung, dedupe, kiểm cổng từng mục. Chỉ mục hợp lệ được xác nhận; báo rõ lỗi còn lại." />
      <div className="grid g2">
        <Card title={`1. Nội dung (${selV.length})`}>
          <div className="stack" style={{ maxHeight: 300, overflow: 'auto' }}>{versions.map((v) => { const c = db.contents.find((x) => x.id === v.contentId)!; const p = db.properties.find((x) => x.id === c.propertyId); return <label key={v.id} className="check"><input type="checkbox" checked={selV.includes(v.id)} onChange={(e) => setSelV(e.target.checked ? [...selV, v.id] : selV.filter((x) => x !== v.id))} />{c.code} v{v.versionNo} · {p?.code ?? '—'} · {CHANNEL_LABELS[c.channelKind]} <Badge s={v.status} /></label>; })}</div>
        </Card>
        <Card title={`2. Đích (${selT.length})`}>
          <div className="stack">{db.targets.filter((t) => t.active).map((t) => <label key={t.id} className="check"><input type="checkbox" checked={selT.includes(t.id)} onChange={(e) => setSelT(e.target.checked ? [...selT, t.id] : selT.filter((x) => x !== t.id))} />{t.displayName} <Badge s={t.mode} /> <span className="muted small">{t.maxPerDay}/ngày</span></label>)}</div>
          <div className="grid g2" style={{ marginTop: '.6rem' }}><Field label="Bắt đầu (giờ VN)"><input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></Field><Field label="Giãn mỗi mục (phút)"><input type="number" min={0} value={gap} onChange={(e) => setGap(Number(e.target.value))} /></Field></div>
          <Btn variant="primary" disabled={!selV.length || !selT.length} onClick={build} style={{ marginTop: '.6rem' }}>Xem trước ma trận ({selV.length * selT.length} mục)</Btn>
        </Card>
      </div>
      {preview && <Card title={`3. Xem trước: ${preview.items.filter((i) => i.ok).length} hợp lệ / ${preview.items.length}`}>
        <div className="table-wrap"><table><thead><tr><th>Chọn</th><th>Mục</th><th>Nội dung</th><th>Đích</th><th>Giờ VN</th><th>Kết quả</th></tr></thead><tbody>
          {preview.items.map((it) => { const v = db.versions.find((x) => x.id === it.versionId); const c = v && db.contents.find((x) => x.id === v.contentId); return (
            <tr key={it.id}><td><input type="checkbox" checked={chosen.includes(it.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, it.id] : chosen.filter((x) => x !== it.id))} aria-label={`Chọn ${it.id}`} /></td><td>{it.id}</td><td>{c?.code} v{v?.versionNo}</td><td>{db.targets.find((t) => t.id === it.targetId)?.displayName}</td><td>{fmtDateTime(it.scheduledAt)}</td>
              <td>{it.ok ? <Badge s="PASS" label="Hợp lệ" /> : <span className="err-text small">{it.errors.join('; ')}</span>}{it.warnings.map((w) => <div key={w} className="warn-text small">{w}</div>)}</td></tr>); })}
        </tbody></table></div>
        <label className="check" style={{ marginTop: '.6rem' }}><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Tôi duyệt phạm vi batch: {chosen.length} mục được chọn. Mục lỗi sẽ bị loại và báo lại.</label>
        <Btn variant="primary" disabled={!confirm || !chosen.length} style={{ marginTop: '.5rem' }} onClick={() => { const r = run((d, c) => confirmBatch(d, c, preview, chosen, true), (r) => `${r.jobIds.length} mục vào hàng đợi, ${r.rejected.length} bị loại`); if (r) setResult(r); }}>Xác nhận batch</Btn>
        {result && <div className="banner banner-info" style={{ marginTop: '.6rem' }}>Đã đưa {result.jobIds.length} mục vào hàng đợi/nhắc thủ công. {result.rejected.length > 0 && <>Bị loại: {result.rejected.map((r) => `${r.itemId} (${r.reason})`).join('; ')}</>} <Link to="/marketing/jobs">Xem hàng đợi</Link></div>}
      </Card>}
    </>
  );
}

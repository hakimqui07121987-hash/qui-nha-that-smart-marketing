import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Modal, Tabs } from '../ui/kit';
import type { PublishJob } from '../domain/types';
import { checkScheduleGates, createSchedule, rescheduleJob, previewBatch, confirmBatch, repostCandidates, createRepostDraft, type BatchPreview } from '../domain/schedule';
import { CHANNEL_LABELS, latestVersion } from '../domain/content';
import { Icon, ChannelLogo, CHANNEL_SHORT } from '../ui/icons';
import { Panel, PropPhoto, FilterSelect } from '../ui/shared';
import { vnLocalToIso, isoToVnLocal, vnDateKey, fmtDateTime, addDays, addMinutes, VN_OFFSET_MS, formatTy } from '../domain/util';

const DOW = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function approvedVersions(db: ReturnType<typeof useStore>['db']) {
  return db.versions.filter((v) => v.status === 'APPROVED' && db.approvals.some((a) => a.contentVersionId === v.id && a.status === 'ACTIVE'));
}

const JOB_STATE_VI: Record<string, string> = { QUEUED: 'Chờ đến giờ', PLANNED: 'Đã lên kế hoạch', READY: 'Sẵn sàng', HOLD: 'Đang giữ', MANUAL_PENDING: 'Chờ đăng thủ công', RUNNING: 'Đang gửi', SUCCEEDED: 'Đã đăng', FAILED: 'Lỗi', UNKNOWN: 'Không rõ', CANCELLED: 'Đã hủy', MANUAL_CONFIRMED: 'Đã đăng (thủ công)', MOCK_SUCCEEDED: 'Đã chạy mô phỏng' };
const H0 = 7, H1 = 21, ROW = 41;
const fmtDM = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;

export function CalendarPage() {
  const { db, now, run } = useStore();
  const nav = useNavigate();
  const [view, setView] = useState('week');
  const [anchor, setAnchor] = useState(() => vnDateKey(now.toISOString()));
  const [drop, setDrop] = useState<string | null>(null);
  const [move, setMove] = useState<{ job: PublishJob; day: string } | null>(null);
  const [moveTime, setMoveTime] = useState('19:00');
  const [hidden, setHidden] = useState<string[]>([]);
  const famOfTarget = (id: string) => (db.targets.find((t) => t.id === id)?.platform ?? 'other').split('_')[0];
  const allJobs = db.jobs.filter((j) => j.state !== 'CANCELLED');
  const jobs = allJobs.filter((j) => !hidden.includes(famOfTarget(j.targetId)));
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
  const rangeLabel = view === 'month' ? `Tháng ${mo}/${y}` : view === 'week' ? `${days[0].slice(8)} – ${days[6].split('-').reverse().join('/')}` : anchor.split('-').reverse().join('/');
  const visibleDays = new Set(view === 'month' ? days.filter((x) => Number(x.slice(5, 7)) === mo) : days);
  const fams = Array.from(new Set(db.targets.filter((t) => t.active).map((t) => t.platform.split('_')[0])));
  const countFam = (f: string) => allJobs.filter((j) => famOfTarget(j.targetId) === f && visibleDays.has(vnDateKey(j.scheduledAt))).length;
  const scheduledVersionIds = new Set(db.jobs.filter((j) => j.state !== 'CANCELLED').map((j) => j.contentVersionId));
  const waiting = approvedVersions(db).filter((v) => !scheduledVersionIds.has(v.id)).length;
  const open = (j: PublishJob) => nav(j.state === 'MANUAL_PENDING' ? `/marketing/jobs/${j.id}/manual` : `/marketing/jobs?focus=${j.id}`);
  const startDrop = (day: string, e: React.DragEvent, time?: string) => {
    e.preventDefault(); setDrop(null);
    const j = db.jobs.find((x) => x.id === e.dataTransfer.getData('text/plain'));
    if (j) { setMove({ job: j, day }); setMoveTime(time ?? isoToVnLocal(j.scheduledAt).slice(11)); }
  };
  const label = (j: PublishJob) => { const t = db.targets.find((x) => x.id === j.targetId); return `${j.code} · ${t?.displayName} · ${JOB_STATE_VI[j.state] ?? j.state}${j.holdReason ? ' · ' + j.holdReason : ''}`; };
  const MonthEv = ({ j }: { j: PublishJob }) => {
    const t = db.targets.find((x) => x.id === j.targetId); const p = db.properties.find((x) => x.id === j.propertyId);
    const movable = ['QUEUED', 'HOLD', 'PLANNED', 'READY'].includes(j.state);
    return <a href="#" className={`ev st-${j.state}`} draggable={movable} onDragStart={(e) => e.dataTransfer.setData('text/plain', j.id)} title={label(j)}
      onClick={(e) => { e.preventDefault(); open(j); }}>{isoToVnLocal(j.scheduledAt).slice(11)} {p?.code ?? ''} · {CHANNEL_SHORT[t?.platform ?? ''] ?? t?.displayName}</a>;
  };
  const grid = (cols: string[]) => (
    <div className="wk-scroll">
      <div className="wk" style={{ gridTemplateColumns: `72px repeat(${cols.length}, minmax(92px, 1fr))`, minWidth: cols.length > 1 ? 760 : 0 }}>
        <div className="wk-h wk-corner" />
        {cols.map((day, i) => <div key={day} className={`wk-h${day === today ? ' today' : ''}`}>{DOW[(new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7] ?? DOW[i]}<span>{fmtDM(day)}</span></div>)}
        <div className="wk-times">{Array.from({ length: H1 - H0 + 1 }, (_, i) => <div key={i} className="wk-time">{String(H0 + i).padStart(2, '0')}:00</div>)}</div>
        {cols.map((day) => (
          <div key={day} className={`wk-col${day === today ? ' today' : ''}${drop === day ? ' drop' : ''}`} style={{ height: (H1 - H0 + 1) * ROW }}
            onDragOver={(e) => { e.preventDefault(); setDrop(day); }} onDragLeave={() => setDrop(null)}
            onDrop={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); const mins = Math.max(0, Math.round(((e.clientY - r.top) / ROW) * 2) * 30); const h = Math.min(23, H0 + Math.floor(mins / 60)); startDrop(day, e, `${String(h).padStart(2, '0')}:${mins % 60 === 0 ? '00' : '30'}`); }}>
            {(byDay.get(day) ?? []).map((j) => {
              const hm = isoToVnLocal(j.scheduledAt).slice(11);
              const mins = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) - H0 * 60;
              const top = Math.min(Math.max(0, (mins / 60) * ROW), (H1 - H0 + 1) * ROW - 80);
              const t = db.targets.find((x) => x.id === j.targetId); const p = db.properties.find((x) => x.id === j.propertyId);
              const fam = (t?.platform ?? '').split('_')[0];
              const movable = ['QUEUED', 'HOLD', 'PLANNED', 'READY'].includes(j.state);
              return (
                <a key={j.id} href="#" className={`wk-ev ch-${fam}`} style={{ top: top + 2, height: 80 }} data-state={j.state} draggable={movable} onDragStart={(e) => e.dataTransfer.setData('text/plain', j.id)} title={label(j)} onClick={(e) => { e.preventDefault(); open(j); }}>
                  <span className="ev-top"><ChannelLogo kind={t?.platform ?? ''} size={18} />{hm}{p?.tags.includes('demo') && <span className="ev-mau">Mẫu</span>}</span>
                  <span className="ev-code">{p?.code ?? '—'}</span>
                  <PropPhoto db={db} propertyId={j.propertyId} />
                </a>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <>
      <PageHeader title="Lịch đăng đa kênh" id="S24"
        actions={<><Link className="btn btn-lg" to="/marketing/batch"><Icon name="layers" size={20} />Đăng nhiều tin</Link><Link className="btn btn-primary btn-lg" to="/marketing/calendar/new"><Icon name="plus" size={22} />Lên lịch</Link></>} />
      <div className="toolbar">
        <Btn onClick={() => setAnchor(today)}>Hôm nay</Btn>
        <Btn onClick={() => shift(-1)} aria-label="Kỳ trước"><Icon name="chevronLeft" size={20} /></Btn>
        <span className="range-lbl"><Icon name="calendar" size={20} />{rangeLabel}</span>
        <Btn onClick={() => shift(1)} aria-label="Kỳ sau"><Icon name="chevronRight" size={20} /></Btn>
        <span className="grow" />
        <div className="seg" role="group" aria-label="Chế độ xem">
          {[['day', 'Ngày'], ['week', 'Tuần'], ['month', 'Tháng']].map(([k, l]) => <button key={k} type="button" className={view === k ? 'active' : ''} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}
        </div>
        <FilterSelect icon="globe" value="vn" onChange={() => undefined} options={[['vn', 'Giờ Việt Nam']]} className="fsel-auto" />
      </div>
      <div className="leads-layout">
        <section className="panel">
          {view === 'month' ? (
            <div className="cal">
              {DOW.map((x) => <div key={x} className="cal-h">{x}</div>)}
              {days.map((day) => (
                <div key={day} className={`cal-cell${Number(day.slice(5, 7)) !== mo ? ' other' : ''}${day === today ? ' today' : ''}${drop === day ? ' drop' : ''}`}
                  onDragOver={(e) => { e.preventDefault(); setDrop(day); }} onDragLeave={() => setDrop(null)} onDrop={(e) => startDrop(day, e)}>
                  <div className="cal-day">{Number(day.slice(8))}</div>
                  {(byDay.get(day) ?? []).slice(0, 4).map((j) => <MonthEv key={j.id} j={j} />)}
                  {(byDay.get(day)?.length ?? 0) > 4 && <span className="small muted">+{byDay.get(day)!.length - 4}</span>}
                </div>
              ))}
            </div>
          ) : grid(days)}
          <p className="muted small" style={{ margin: '.6rem 0 0' }}>Giờ theo Asia/Ho_Chi_Minh, lưu UTC. Kéo thả để đổi lịch – luôn hỏi xác nhận và kiểm lại phê duyệt, giới hạn tin/ngày, giãn cách. Lịch ngoài 07:00–21:00 được ghim ở mép lưới.</p>
        </section>
        <Panel title="Kênh">
          <div className="side-list">
            {fams.map((f) => (
              <label key={f}>
                <input type="checkbox" checked={!hidden.includes(f)} onChange={(e) => setHidden(e.target.checked ? hidden.filter((x) => x !== f) : [...hidden, f])} />
                <ChannelLogo kind={f === 'facebook' ? 'facebook_page' : f === 'zalo' ? 'zalo_personal' : f} size={22} />{CHANNEL_SHORT[f === 'facebook' ? 'facebook_page' : f === 'zalo' ? 'zalo_personal' : f] ?? f}
                <span className="cnt">{countFam(f)}</span>
              </label>
            ))}
            <Link to="/marketing/calendar/new" className="sl-row" style={{ textDecoration: 'none', color: 'inherit' }}><Icon name="clock" size={22} />Chờ lên lịch<span className="cnt">{waiting}</span></Link>
          </div>
        </Panel>
      </div>
      <Panel title={`Gợi ý đăng lại (${reposts.length})`} className="mt">
        {reposts.length === 0 ? <p className="muted small" style={{ margin: 0 }}>Chưa có bài phù hợp (bài ≥ 7 ngày, nhà còn bán, còn hiệu lực xác minh). Nhà đã bán/cọc không bao giờ được đề xuất.</p> : reposts.map((p) => {
          const pr = db.properties.find((x) => x.id === p.propertyId);
          return <div key={p.id} className="row gap wrap small"><strong>{p.code}</strong> {pr?.code} · đăng {fmtDateTime(p.confirmedAt)} · giá lúc đăng {formatTy(p.snapshot.priceVnd)} → hiện {formatTy(pr?.priceVnd)} <Btn small onClick={() => { const r = run((d, c) => createRepostDraft(d, c, p.id), 'Đã tạo bản nháp làm mới – cần duyệt mới'); if (r) nav(`/marketing/review/${r.content.id}`); }}>Tạo bản làm mới</Btn></div>;
        })}
      </Panel>
      <Modal open={!!move} onClose={() => setMove(null)} title="Xác nhận đổi lịch" footer={<><Btn onClick={() => setMove(null)}>Hủy</Btn><Btn variant="primary" onClick={() => { if (move && run((d, c) => rescheduleJob(d, c, move.job.id, vnLocalToIso(`${move.day}T${moveTime}`), true), 'Đã đổi lịch')) setMove(null); }}>Đổi lịch</Btn></>}>
        {move && <><p>{move.job.code}: {fmtDateTime(move.job.scheduledAt)} → <strong>{move.day.split('-').reverse().join('/')}</strong></p><Field label="Giờ (VN)"><input type="time" value={moveTime} onChange={(e) => setMoveTime(e.target.value)} /></Field><p className="muted small">Hệ thống kiểm lại phê duyệt, cổng xác minh, giới hạn tin/ngày và giãn cách trước khi lưu.</p></>}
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

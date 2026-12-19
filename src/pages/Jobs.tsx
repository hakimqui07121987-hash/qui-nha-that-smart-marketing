import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Modal, Thumb, copyText, download, KeyVal } from '../ui/kit';
import type { PublishJob } from '../domain/types';
import { retryJob, reconcileJob, cancelJob, releaseHold, manualConfirm } from '../domain/schedule';
import { CHANNEL_LABELS } from '../domain/content';
import { fmtDateTime, ALLOWED_POST_HOSTS } from '../domain/util';
import { getBlob } from '../lib/idb';
import { makeZip } from '../lib/zip';

const FILTERS: [string, string][] = [['', 'Tất cả'], ['QUEUED', 'Trong hàng đợi'], ['MANUAL_PENDING', 'Chờ đăng thủ công'], ['HOLD', 'Tạm giữ'], ['FAILED', 'Lỗi'], ['UNKNOWN', 'Không xác định'], ['MANUAL_CONFIRMED', 'Đã đăng thủ công'], ['MOCK_SUCCEEDED', 'Mock thành công'], ['CANCELLED', 'Đã hủy']];

export function JobsPage() {
  const { db, run, workerTick } = useStore();
  const [sp] = useSearchParams();
  const [state, setState] = useState('');
  const [reco, setReco] = useState<PublishJob | null>(null);
  const [detail, setDetail] = useState<string | null>(sp.get('focus'));
  const jobs = db.jobs.filter((j) => !state || j.state === state).sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  const counts = (s: string) => db.jobs.filter((j) => j.state === s).length;
  return (
    <>
      <PageHeader title="Hàng đợi và xử lý lỗi" id="S27" desc="Worker kiểm lại cổng ngay trước khi gửi. Lỗi 429 backoff theo Retry-After; lỗi quyền cần kết nối lại; UNKNOWN phải đối soát – không gửi lại mù." actions={<Btn variant="primary" onClick={workerTick}>Chạy worker ngay</Btn>} />
      <div className="row gap wrap" style={{ marginBottom: '.75rem' }}>{FILTERS.map(([k, l]) => <Btn key={k} small variant={state === k ? 'primary' : 'default'} onClick={() => setState(k)}>{l}{k && ` (${counts(k)})`}</Btn>)}</div>
      <Card>
        {jobs.length === 0 ? <Empty>Không có job.</Empty> : <div className="table-wrap"><table><thead><tr><th>Job</th><th>Nhà / nội dung</th><th>Đích</th><th>Giờ (VN)</th><th>Trạng thái</th><th>Thông báo</th><th>Thao tác</th></tr></thead><tbody>
          {jobs.map((j) => {
            const t = db.targets.find((x) => x.id === j.targetId); const v = db.versions.find((x) => x.id === j.contentVersionId); const c = v && db.contents.find((x) => x.id === v.contentId); const p = db.properties.find((x) => x.id === j.propertyId);
            return (
              <tr key={j.id} style={detail === j.id ? { outline: '2px solid var(--gold)' } : undefined}>
                <td><button className="btn btn-ghost btn-sm" onClick={() => setDetail(detail === j.id ? null : j.id)}><strong>{j.code}</strong></button><div className="small muted">lần thử {j.attemptCount}</div></td>
                <td className="small">{p?.code ?? '—'} · {c?.code} v{v?.versionNo}</td>
                <td className="small">{t?.displayName} <Badge s={j.mode} /></td>
                <td className="small">{fmtDateTime(j.scheduledAt)}{j.nextAttemptAt && <div className="muted">thử lại {fmtDateTime(j.nextAttemptAt)}</div>}</td>
                <td><Badge s={j.state} /></td>
                <td className="small">{j.holdReason ?? j.safeMessage ?? j.cancelReason ?? ''}{j.errorCode && <div><code>{j.errorCode}</code></div>}</td>
                <td><div className="row gap wrap">
                  {j.mode === 'MOCK' && ['QUEUED', 'HOLD', 'FAILED'].includes(j.state) && <select value={j.mockScenario} onChange={(e) => run((d) => { const x = d.jobs.find((y) => y.id === j.id)!; x.mockScenario = e.target.value as any; })} style={{ width: 'auto', minHeight: 30, padding: '2px 6px' }} aria-label="Kịch bản mock"><option value="SUCCESS">Mock: thành công</option><option value="RATE_LIMIT">Mock: 429</option><option value="AUTH">Mock: 401</option><option value="TIMEOUT">Mock: timeout</option></select>}
                  {j.state === 'MANUAL_PENDING' && <Link className="btn btn-sm btn-primary" to={`/marketing/jobs/${j.id}/manual`}>Gói đăng</Link>}
                  {j.state === 'UNKNOWN' && <Btn small variant="primary" onClick={() => setReco(j)}>Đối soát</Btn>}
                  {j.state === 'FAILED' && <Btn small onClick={() => run((d, ctx) => retryJob(d, ctx, j.id, 'FAILED'), 'Đã đưa lại vào hàng đợi')}>Thử lại</Btn>}
                  {j.state === 'HOLD' && <Btn small onClick={() => run((d, ctx) => j.holdReason?.startsWith('TOKEN') ? retryJob(d, ctx, j.id, 'HOLD') : releaseHold(d, ctx, j.id), 'Đã bỏ giữ – kiểm cổng đạt')}>Bỏ giữ</Btn>}
                  {['PLANNED', 'READY', 'QUEUED', 'HOLD', 'MANUAL_PENDING', 'FAILED'].includes(j.state) && <Btn small variant="danger" onClick={() => run((d, ctx) => cancelJob(d, ctx, j.id, 'Quí hủy'), 'Đã hủy')}>Hủy</Btn>}
                  {db.posts.find((x) => x.jobId === j.id) && <Link className="btn btn-sm" to={`/marketing/posts/${db.posts.find((x) => x.jobId === j.id)!.id}`}>Bài</Link>}
                </div></td>
              </tr>
            );
          })}
        </tbody></table></div>}
      </Card>
      {detail && (() => { const j = db.jobs.find((x) => x.id === detail); if (!j) return null; return (
        <Card title={`Lịch sử lần thử ${j.code}`}>
          <KeyVal items={[['Idempotency key', <code>{j.idempotencyKey}</code>], ['Snapshot', `r${j.snapshotRevision}`], ['Remote ID', j.remoteId ?? '—'], ['Batch', j.batchId ?? '—']]} />
          {j.attempts.length === 0 ? <p className="muted">Chưa có lần thử.</p> : <div className="table-wrap" style={{ marginTop: '.5rem' }}><table><thead><tr><th>Thời gian</th><th>Kết quả</th><th>Mã</th><th>Thông báo (đã lọc)</th><th>Correlation</th></tr></thead><tbody>
            {j.attempts.map((a) => <tr key={a.id}><td className="small">{fmtDateTime(a.at)}</td><td><Badge s={a.outcome} /></td><td><code>{a.code}</code></td><td className="small">{a.safeMessage}</td><td className="small"><code>{a.correlationId.slice(-8)}</code></td></tr>)}
          </tbody></table></div>}
        </Card>); })()}
      <ReconcileModal job={reco} onClose={() => setReco(null)} />
    </>
  );
}

function ReconcileModal({ job, onClose }: { job: PublishJob | null; onClose: () => void }) {
  const { run } = useStore();
  const [remoteId, setRemoteId] = useState('');
  const [url, setUrl] = useState('');
  if (!job) return null;
  return (
    <Modal open onClose={onClose} title={`Đối soát ${job.code}`} footer={<><Btn onClick={onClose}>Đóng</Btn>
      <Btn onClick={() => run((d, c) => reconcileJob(d, c, job.id, { published: false }), 'Xác nhận chưa đăng – có thể thử lại an toàn') && onClose()}>Xác nhận CHƯA đăng</Btn>
      <Btn variant="primary" onClick={() => run((d, c) => reconcileJob(d, c, job.id, { published: true, remoteId, url }), 'Đã ghi nhận bài đăng từ đối soát') && onClose()}>Đã đăng – ghi bằng chứng</Btn></>}>
      <p>Request đã gửi nhưng hết thời gian chờ – không biết nền tảng đã đăng hay chưa. Kiểm tra trực tiếp trên kênh trước khi quyết định. <strong>Không gửi lại khi chưa đối soát.</strong></p>
      <div className="grid g2"><Field label="Remote ID (nếu đã đăng)"><input value={remoteId} onChange={(e) => setRemoteId(e.target.value)} /></Field><Field label="URL bài (HTTPS)"><input value={url} onChange={(e) => setUrl(e.target.value)} /></Field></div>
    </Modal>
  );
}

export function ManualPackPage() {
  const { id } = useParams();
  const { db, run, toast } = useStore();
  const [url, setUrl] = useState('');
  const [remoteId, setRemoteId] = useState('');
  const [noUrl, setNoUrl] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const j = db.jobs.find((x) => x.id === id);
  if (!j) return <Empty>Không tìm thấy job.</Empty>;
  const v = db.versions.find((x) => x.id === j.contentVersionId)!;
  const c = db.contents.find((x) => x.id === v.contentId)!;
  const t = db.targets.find((x) => x.id === j.targetId)!;
  const p = db.properties.find((x) => x.id === j.propertyId);
  const imgs = v.assetIds.map((a) => db.assets.find((x) => x.id === a)).filter(Boolean) as NonNullable<ReturnType<typeof db.assets.find>>[];
  const caption = `${v.title}\n\n${v.body}\n\n${v.hashtags.join(' ')}`;
  const post = db.posts.find((x) => x.jobId === j.id);
  const pack = async () => {
    const files: { name: string; data: Blob | string }[] = [{ name: 'caption.txt', data: caption }, { name: 'huong-dan.txt', data: `Đích: ${t.displayName} (${CHANNEL_LABELS[t.platform]})\nGiờ lịch: ${fmtDateTime(j.scheduledAt)} (giờ VN)\nQuy định: ${t.rules || '—'}\n\nSau khi tự đăng, quay lại ứng dụng dán URL bài để xác nhận.\nKhông đăng nếu giá/tình trạng nhà đã thay đổi.` }];
    let i = 1;
    for (const a of imgs) { if (a.blobKey) { const b = await getBlob(a.blobKey); if (b) files.push({ name: `anh-${String(i++).padStart(2, '0')}.jpg`, data: b }); } }
    download(`goi-dang-${j.code}.zip`, await makeZip(files));
    toast('info', 'Đã tải gói đăng – trạng thái job KHÔNG đổi cho đến khi xác nhận bằng chứng.');
  };
  return (
    <>
      <PageHeader title={`Gói đăng thủ công ${j.code}`} id="S28" desc="Copy caption, tải ảnh, mở đích. Quí tự đăng rồi xác nhận URL/ID. Copy hay tải gói không chuyển trạng thái “Đã đăng”." actions={<Badge s={j.state} />} />
      {j.state === 'HOLD' && <div className="banner banner-err">Job đang tạm giữ: {j.holdReason}. Không đăng bài này.</div>}
      {j.state === 'QUEUED' && <div className="banner banner-info">Chưa đến giờ đăng ({fmtDateTime(j.scheduledAt)}). Có thể chuẩn bị trước.</div>}
      <div className="grid g2">
        <Card title="Nội dung đã duyệt" actions={<Btn small onClick={async () => (await copyText(caption)) ? toast('ok', 'Đã copy caption (trạng thái không đổi)') : toast('err', 'Không copy được')}>Copy caption</Btn>}>
          <KeyVal items={[['Nhà', p?.code ?? '—'], ['Nội dung', `${c.code} v${v.versionNo}`], ['Đích', `${t.displayName} · ${CHANNEL_LABELS[t.platform]}`], ['Giờ (VN)', fmtDateTime(j.scheduledAt)], ['Quy định', t.rules || '—']]} />
          <div className="preview-box" style={{ marginTop: '.6rem', maxHeight: 380, overflow: 'auto' }}>{caption}</div>
          {imgs.length > 0 && <div className="media-grid" style={{ marginTop: '.6rem' }}>{imgs.map((a) => <div key={a.id} className="media-card"><Thumb asset={a} /></div>)}</div>}
          <div className="row gap wrap" style={{ marginTop: '.6rem' }}><Btn onClick={pack}>Tải gói (.zip)</Btn>{t.url && <a className="btn" href={t.url} target="_blank" rel="noopener noreferrer">Mở đích ↗</a>}</div>
        </Card>
        <Card title="Xác nhận đã đăng">
          {post ? <div className="banner banner-ok">Đã xác nhận: <Link to={`/marketing/posts/${post.id}`}>{post.code}</Link> <Badge s={post.status} /></div> : <div className="stack">
            <Field label="URL bài đăng (HTTPS)" hint={ALLOWED_POST_HOSTS[t.platform]?.length ? `Tên miền hợp lệ: ${ALLOWED_POST_HOSTS[t.platform].join(', ')}` : ''}><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.facebook.com/…" disabled={noUrl} /></Field>
            <Field label="Hoặc ID bài (nếu có)"><input value={remoteId} onChange={(e) => setRemoteId(e.target.value)} disabled={noUrl} /></Field>
            <label className="check small"><input type="checkbox" checked={noUrl} onChange={(e) => setNoUrl(e.target.checked)} /> Đã đăng nhưng chưa có URL – ghi “chờ bằng chứng”, bổ sung sau</label>
            <label className="check"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Tôi (Quí) xác nhận đã tự đăng đúng nội dung đã duyệt lên {t.displayName}.</label>
            <Btn variant="primary" disabled={!confirm || !['MANUAL_PENDING', 'QUEUED'].includes(j.state)} onClick={() => run((d, ctx) => manualConfirm(d, ctx, j.id, { externalUrl: url, remoteId, noUrlYet: noUrl, confirmedBySession: confirm }), (r) => r.post.status === 'PENDING_EVIDENCE' ? 'Đã ghi – chờ bổ sung URL' : 'Đã xác nhận đăng (MANUAL_CONFIRMED)')}>Xác nhận</Btn>
          </div>}
        </Card>
      </div>
    </>
  );
}

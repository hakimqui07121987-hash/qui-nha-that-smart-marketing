import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Modal, Thumb, KeyVal } from '../ui/kit';
import type { Asset, RightsStatus } from '../domain/types';
import { sniffMime, registerAsset, reviewAsset, setCover, reorderAssets, suggestCover, relinkAsset, registerDerivative, deleteDerivative, RATIOS, RIGHTS_LABELS, PRIVACY_CHECKLIST, IMAGE_MIMES, VIDEO_MIMES, createVideoJob, advanceVideoJob, retryVideoJob, cancelVideoJob, confirmSubtitles } from '../domain/media';
import { putBlob, blobUrl } from '../lib/idb';
import { sha256Hex, loadImage, thumbDataUrl, cropToRatio, copyCanvas, drawWatermark, drawCoverOverlay, redact, toBlob, videoMeta, type Rect } from '../lib/image';
import { uid, fmtDateTime, formatTy } from '../domain/util';
import { currentSnapshot } from '../domain/property';

function usePropertyParam() {
  const { db } = useStore();
  const [sp, setSp] = useSearchParams();
  const list = db.properties.filter((p) => p.status !== 'ARCHIVED');
  const pid = sp.get('property') ?? list[0]?.id ?? '';
  return { pid, setPid: (id: string) => setSp({ property: id }), list };
}

function UploadForm({ pid, type }: { pid: string; type: 'IMAGE' | 'VIDEO' }) {
  const { run, toast } = useStore();
  const [rights, setRights] = useState<RightsStatus>('OWNED');
  const [source, setSource] = useState('Quí chụp/quay tại nhà');
  const [captured, setCaptured] = useState('');
  const [flags, setFlags] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ name: string; pct: number; error?: string } | null>(null);
  const [simFail, setSimFail] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const inp = useRef<HTMLInputElement>(null);
  const upload = async (f: File, attempt = 1) => {
    setPending(f);
    try {
      setProgress({ name: f.name, pct: 5 });
      const buf = await readWithProgress(f, (pct) => setProgress({ name: f.name, pct: Math.round(pct * 0.6) }));
      if (simFail && attempt === 1 && type === 'VIDEO') { setProgress({ name: f.name, pct: 60, error: 'Mất kết nối mạng (giả lập). Thử lại an toàn – checksum chống tạo bản trùng.' }); return; }
      const sniffed = sniffMime(new Uint8Array(buf.slice(0, 16)));
      const sha = await sha256Hex(buf);
      setProgress({ name: f.name, pct: 70 });
      let width: number | null = null, height: number | null = null, durationMs: number | null = null, thumb: string | undefined;
      const blob = new Blob([buf], { type: sniffed ?? 'application/octet-stream' });
      if (sniffed && IMAGE_MIMES.includes(sniffed) && type === 'IMAGE') {
        const url = URL.createObjectURL(blob);
        try { const img = await loadImage(url); width = img.naturalWidth; height = img.naturalHeight; thumb = thumbDataUrl(img); } finally { URL.revokeObjectURL(url); }
      }
      if (sniffed && VIDEO_MIMES.includes(sniffed) && type === 'VIDEO') {
        try { const m = await videoMeta(blob); width = m.width; height = m.height; durationMs = m.durationMs; thumb = m.thumb; } catch (e) { toast('info', (e as Error).message + ' – vẫn lưu, cần kiểm tra codec.'); }
      }
      const key = 'blob_' + sha.slice(0, 24);
      const r = run((d, c) => registerAsset(d, c, { propertyId: pid, type, declaredMime: f.type || '', sniffedMime: sniffed, sha256: sha, bytes: f.size, width, height, durationMs, filename: f.name, source, capturedAt: captured || null, rightsStatus: rights, privacyFlags: flags, blobKey: key, thumbDataUrl: thumb }),
        (r) => r.existing ? 'Tệp đã có (checksum trùng) – không tạo bản sao.' : `Đã tải ${f.name} – chờ duyệt${r.warnings.length ? '. ' + r.warnings.join(' ') : ''}`);
      if (r && !r.existing) await putBlob(key, blob);
      setProgress(r ? { name: f.name, pct: 100 } : null);
      setPending(null);
    } catch (e) { setProgress({ name: f.name, pct: 0, error: (e as Error).message }); }
  };
  return (
    <Card title={type === 'IMAGE' ? 'Tải ảnh thực tế (JPEG/PNG/WebP ≤ 20 MB)' : 'Tải video (MP4/MOV ≤ 500 MB)'}>
      <div className="grid g4">
        <Field label="Quyền sử dụng"><select value={rights} onChange={(e) => setRights(e.target.value as RightsStatus)}>{(['OWNED', 'OWNER_CONSENT', 'UNKNOWN', 'NO_RIGHTS'] as RightsStatus[]).map((r) => <option key={r} value={r}>{RIGHTS_LABELS[r]}</option>)}</select></Field>
        <Field label="Nguồn"><input value={source} onChange={(e) => setSource(e.target.value)} /></Field>
        <Field label="Ngày chụp/quay"><input type="date" value={captured} onChange={(e) => setCaptured(e.target.value)} /></Field>
        <Field label="Tệp"><input ref={inp} type="file" accept={type === 'IMAGE' ? 'image/jpeg,image/png,image/webp' : 'video/mp4,video/quicktime'} multiple={type === 'IMAGE'} onChange={async (e) => { const fs = Array.from(e.target.files ?? []); for (const f of fs) await upload(f); if (inp.current) inp.current.value = ''; }} /></Field>
      </div>
      <fieldset style={{ border: 0, padding: 0, marginTop: '.5rem' }}>
        <legend className="field-label">Ảnh/video có chứa thông tin riêng tư? (đánh dấu để bắt buộc che trước khi đăng)</legend>
        <div className="row gap wrap">{PRIVACY_CHECKLIST.map((x) => <label key={x} className="check small"><input type="checkbox" checked={flags.includes(x)} onChange={(e) => setFlags(e.target.checked ? [...flags, x] : flags.filter((y) => y !== x))} />{x}</label>)}</div>
      </fieldset>
      {type === 'VIDEO' && <label className="check small" style={{ marginTop: '.4rem' }}><input type="checkbox" checked={simFail} onChange={(e) => setSimFail(e.target.checked)} /> Giả lập lỗi mạng lần tải đầu (kiểm tra retry an toàn)</label>}
      {progress && <div style={{ marginTop: '.6rem' }}><div className="small">{progress.name} – {progress.pct}%</div><div className="progress"><span style={{ width: `${progress.pct}%` }} /></div>
        {progress.error && <div className="err-text small">{progress.error} {pending && <Btn small onClick={() => upload(pending, 2)}>Thử lại</Btn>}</div>}</div>}
      <p className="muted small">Kiểm MIME thực bằng magic bytes (không tin đuôi tệp), tính SHA-256, lưu riêng tư trong trình duyệt. Tệp mới ở trạng thái “Cần duyệt”.</p>
    </Card>
  );
}

function readWithProgress(f: File, on: (pct: number) => void): Promise<ArrayBuffer> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onprogress = (e) => e.lengthComputable && on((e.loaded / e.total) * 100); r.onload = () => res(r.result as ArrayBuffer); r.onerror = () => rej(new Error('Không đọc được tệp')); r.readAsArrayBuffer(f); });
}

export function ImagesPage() {
  const { db, run } = useStore();
  const { pid, setPid, list } = usePropertyParam();
  const [review, setReview] = useState<Asset | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const p = db.properties.find((x) => x.id === pid);
  const originals = db.assets.filter((a) => a.propertyId === pid && a.type === 'IMAGE' && !a.parentId).sort((a, b) => a.order - b.order);
  const derivs = db.assets.filter((a) => a.propertyId === pid && a.type === 'IMAGE' && a.parentId);
  const sug = suggestCover(db, pid);
  const others = db.assets.filter((a) => a.propertyId !== pid && a.type === 'IMAGE' && !a.parentId && a.status !== 'REJECTED');
  const onDrop = (targetId: string) => {
    if (!drag || drag === targetId) return;
    const ids = originals.map((a) => a.id).filter((x) => x !== drag);
    ids.splice(ids.indexOf(targetId), 0, drag);
    run((d, c) => reorderAssets(d, c, pid, ids), 'Đã sắp xếp lại');
    setDrag(null);
  };
  return (
    <>
      <PageHeader title="Thư viện ảnh theo nhà" id="S16" desc="Ảnh gắn mã nhà, kiểm quyền & ảnh thực. Ảnh căn khác không dùng được nếu chưa xác minh liên kết." actions={<select value={pid} onChange={(e) => setPid(e.target.value)} style={{ width: 'auto' }} aria-label="Chọn nhà">{list.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.area}</option>)}</select>} />
      {p && <UploadForm pid={pid} type="IMAGE" />}
      <Card title={`Ảnh gốc ${p?.code ?? ''} (${originals.length})`} actions={sug && <span className="small muted">Gợi ý ảnh đại diện: {sug.filename} <Btn small onClick={() => run((d, c) => setCover(d, c, pid, sug.id), 'Đã chọn ảnh đại diện')}>Dùng</Btn></span>}>
        {originals.length === 0 ? <Empty>Chưa có ảnh. Tải ảnh thực tế ở trên.</Empty> : <div className="media-grid">
          {originals.map((a) => (
            <div key={a.id} className={`media-card${drag === a.id ? ' dragging' : ''}`} draggable onDragStart={() => setDrag(a.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => onDrop(a.id)} aria-label={`Ảnh ${a.filename}`}>
              <Thumb asset={a} />
              <div className="row between gap"><strong className="small" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.filename}</strong>{p?.coverAssetId === a.id && <Badge s="APPROVED" label="Đại diện" />}</div>
              <div className="row gap wrap"><Badge s={a.status} /><Badge s={a.rightsStatus === 'DEMO_SAMPLE' ? 'DEMO_SAMPLE' : a.rightsStatus === 'OWNED' || a.rightsStatus === 'OWNER_CONSENT' ? 'PASS' : 'FAIL'} label={RIGHTS_LABELS[a.rightsStatus]} />{a.privacyFlags.length > 0 && <Badge s="FAIL" label="Riêng tư" />}</div>
              <span className="muted">{a.width}×{a.height} · {Math.round(a.bytes / 1024)} KB</span>
              <div className="row gap wrap">
                <Btn small onClick={() => setReview(a)}>Duyệt…</Btn>
                {a.blobKey && <Link className="btn btn-sm" to={`/marketing/media/images/${a.id}/edit`}>Chỉnh</Link>}
                {a.status === 'APPROVED' && p?.coverAssetId !== a.id && <Btn small onClick={() => run((d, c) => setCover(d, c, pid, a.id), 'Đã chọn ảnh đại diện')}>Đặt đại diện</Btn>}
              </div>
              <div className="row gap"><Btn small variant="ghost" aria-label="Lên" onClick={() => { const ids = originals.map((x) => x.id); const i = ids.indexOf(a.id); if (i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; run((d, c) => reorderAssets(d, c, pid, ids)); } }}>↑</Btn><Btn small variant="ghost" aria-label="Xuống" onClick={() => { const ids = originals.map((x) => x.id); const i = ids.indexOf(a.id); if (i < ids.length - 1) { [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; run((d, c) => reorderAssets(d, c, pid, ids)); } }}>↓</Btn></div>
            </div>
          ))}
        </div>}
        <p className="muted small">Kéo thả hoặc dùng ↑↓ để đổi thứ tự. Ảnh đại diện chỉ chọn từ ảnh đã duyệt; không sửa ảnh gốc.</p>
      </Card>
      <Card title={`Bản dẫn xuất (${derivs.length})`}>
        {derivs.length === 0 ? <Empty>Chưa có bản dẫn xuất. Mở “Chỉnh” trên ảnh gốc đã tải.</Empty> : <div className="media-grid">{derivs.map((a) => (
          <div key={a.id} className="media-card"><Thumb asset={a} /><div className="small"><strong>{a.transform?.kind}</strong> {a.transform?.ratio} {a.width}×{a.height}</div><div className="row gap wrap"><Badge s={a.status} />{a.snapshotRevision !== null && <Badge s="DRAFT" label={`giá r${a.snapshotRevision}`} />}{a.sampleFlag && <Badge s="PENDING" label="chữ tạm" />}</div>
            <div className="row gap wrap"><Btn small onClick={() => setReview(a)}>Duyệt…</Btn><Btn small variant="danger" onClick={() => run((d, c) => deleteDerivative(d, c, a.id), 'Đã xóa bản dẫn xuất')}>Xóa</Btn></div></div>))}</div>}
      </Card>
      {others.length > 0 && <Card title="Ảnh của căn khác (không dùng được cho căn này)">
        <div className="media-grid">{others.slice(0, 12).map((a) => <div key={a.id} className="media-card"><Thumb asset={a} /><span className="small">{db.properties.find((x) => x.id === a.propertyId)?.code} · {a.filename}</span>
          <Btn small onClick={() => { if (confirm('Chỉ chuyển nếu đã xác minh đây là CÙNG MỘT CĂN (VD: gộp trùng). Tiếp tục?')) run((d, c) => relinkAsset(d, c, a.id, pid, true), 'Đã chuyển ảnh (cần duyệt lại)'); }}>Chuyển (đã xác minh liên kết)…</Btn></div>)}</div>
      </Card>}
      <ReviewModal asset={review} onClose={() => setReview(null)} />
    </>
  );
}

function ReviewModal({ asset, onClose }: { asset: Asset | null; onClose: () => void }) {
  const { run, db } = useStore();
  const [real, setReal] = useState(false);
  const [priv, setPriv] = useState(false);
  const [rights, setRights] = useState<RightsStatus>('OWNED');
  useEffect(() => { if (asset) { setReal(asset.realPhotoProof === 'VERIFIED'); setPriv(asset.privacyReviewed); setRights(asset.rightsStatus); } }, [asset?.id]);
  if (!asset) return null;
  const a = db.assets.find((x) => x.id === asset.id) ?? asset;
  return (
    <Modal open onClose={onClose} title={`Duyệt ${a.filename}`} footer={<><Btn variant="danger" onClick={() => run((d, c) => reviewAsset(d, c, a.id, { decision: 'REJECTED' }), 'Đã từ chối') && onClose()}>Từ chối</Btn><Btn variant="primary" onClick={() => run((d, c) => reviewAsset(d, c, a.id, { decision: 'APPROVED', realPhotoProof: real, privacyReviewed: priv, rightsStatus: rights }), 'Đã duyệt') && onClose()}>Duyệt</Btn></>}>
      <div className="row gap" style={{ alignItems: 'flex-start' }}><Thumb asset={a} size={180} />
        <KeyVal items={[['Loại', a.type], ['MIME thực', a.mime], ['SHA-256', <code>{a.sha256.slice(0, 16)}…</code>], ['Kích thước', `${a.width}×${a.height}`], ['Nguồn', a.source], ['Ngày', a.capturedAt ?? '—'], ['Gốc', a.parentId ? 'Bản dẫn xuất' : 'Ảnh gốc'], ['Riêng tư', a.privacyFlags.join(', ') || 'Không']]} />
      </div>
      <div className="stack" style={{ marginTop: '.75rem' }}>
        {a.type !== 'LOGO' && <Field label="Quyền sử dụng"><select value={rights} onChange={(e) => setRights(e.target.value as RightsStatus)}>{(Object.keys(RIGHTS_LABELS) as RightsStatus[]).map((r) => <option key={r} value={r}>{RIGHTS_LABELS[r]}</option>)}</select></Field>}
        <label className="check"><input type="checkbox" checked={real} onChange={(e) => setReal(e.target.checked)} /> Đây là ảnh/video thực tế của đúng căn này (không phải ảnh mạng/ảnh mẫu/nhà khác).</label>
        {a.privacyFlags.length > 0 && <label className="check"><input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} /> Tôi đã kiểm tra vùng che: {a.privacyFlags.join(', ')}.</label>}
        {a.privacyFlags.length > 0 && !a.parentId && <div className="banner banner-warn small">Ảnh gốc có thông tin riêng tư sẽ không được duyệt để đăng. Vào “Chỉnh” → Che thông tin riêng tư để tạo bản đã che, rồi duyệt bản đó.</div>}
      </div>
    </Modal>
  );
}

export function ImageEditPage() {
  const { id } = useParams();
  const { db, run, toast } = useStore();
  const nav = useNavigate();
  const a = db.assets.find((x) => x.id === id);
  const [src, setSrc] = useState<string | null>(null);
  const [mode, setMode] = useState<'crop' | 'watermark' | 'cover' | 'redact'>('crop');
  const [ratio, setRatio] = useState('4:5');
  const [fx, setFx] = useState(0.5); const [fy, setFy] = useState(0.5);
  const [rects, setRects] = useState<Rect[]>([]);
  const [redactMode, setRedactMode] = useState<'blur' | 'opaque'>('blur');
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { if (a?.blobKey) blobUrl(a.blobKey).then(setSrc); }, [a?.blobKey]);
  const p = a ? db.properties.find((x) => x.id === a.propertyId) : null;
  const snap = p ? currentSnapshot(db, p) : null;
  const logo = db.assets.find((x) => x.id === db.brand.approvedLogoAssetId && x.status === 'APPROVED');
  const render = async (): Promise<{ canvas: HTMLCanvasElement; detail: string; sample: boolean } | null> => {
    if (!src) return null;
    const img = await loadImage(src);
    if (mode === 'crop' || mode === 'cover') {
      const r = RATIOS[ratio];
      const c = cropToRatio(img, r.w, r.h, fx, fy);
      if (mode === 'cover' && snap) {
        drawCoverOverlay(c, { big: formatTy(snap.facts.priceVnd), small: [`${snap.facts.area} · ${snap.facts.landM2 ?? '?'} m² · ${snap.facts.bedrooms ?? '?'} PN`, `Hẻm ${snap.facts.alleyMinM ?? '?'} m · ${snap.facts.legalSummary || 'Pháp lý: cần xác minh'}`], brand: `${db.brand.name} · ${db.brand.publicPhone}` });
        return { canvas: c, detail: `ảnh bìa giá ${formatTy(snap.facts.priceVnd)} theo r${snap.revision}`, sample: false };
      }
      return { canvas: c, detail: `crop ${ratio} tâm (${fx.toFixed(2)},${fy.toFixed(2)})`, sample: false };
    }
    const c = copyCanvas(img);
    if (mode === 'watermark') {
      let logoImg: HTMLImageElement | null = null;
      if (logo?.blobKey) { const u = await blobUrl(logo.blobKey); if (u) logoImg = await loadImage(u); }
      drawWatermark(c, { logo: logoImg, text: db.brand.name.toUpperCase(), pos: db.brand.watermarkPosition, opacity: db.brand.watermarkOpacity, scale: db.brand.watermarkScale });
      return { canvas: c, detail: logoImg ? 'logo đã duyệt' : 'chữ thương hiệu tạm (chưa có logo duyệt)', sample: !logoImg };
    }
    redact(c, rects, redactMode);
    return { canvas: c, detail: `che ${rects.length} vùng (${redactMode === 'blur' ? 'làm mờ khối' : 'tô đen'})`, sample: false };
  };
  const doPreview = async () => { const r = await render(); if (r) setPreview(r.canvas.toDataURL('image/jpeg', 0.8)); };
  const save = async () => {
    if (!a) return;
    if (mode === 'redact' && !rects.length) { toast('err', 'Vẽ ít nhất 1 vùng cần che.'); return; }
    setBusy(true);
    try {
      const r = await render(); if (!r) return;
      const blob = await toBlob(r.canvas, 0.9);
      const sha = await sha256Hex(await blob.arrayBuffer());
      const key = 'blob_' + sha.slice(0, 24);
      await putBlob(key, blob);
      const thumb = r.canvas.toDataURL('image/jpeg', 0.5);
      const small = document.createElement('canvas'); const s = Math.min(1, 360 / Math.max(r.canvas.width, r.canvas.height)); small.width = r.canvas.width * s; small.height = r.canvas.height * s; small.getContext('2d')!.drawImage(r.canvas, 0, 0, small.width, small.height);
      const d = run((db2, c) => registerDerivative(db2, c, a.id, { kind: mode, ratio: mode === 'crop' || mode === 'cover' ? ratio : undefined, width: r.canvas.width, height: r.canvas.height, detail: r.detail, snapshotRevision: mode === 'cover' ? snap?.revision ?? null : null, sampleFlag: r.sample, sha256: sha, bytes: blob.size, blobKey: key, thumbDataUrl: small.toDataURL('image/jpeg', 0.7), clearsPrivacy: mode === 'redact' }), 'Đã tạo bản dẫn xuất – ảnh gốc giữ nguyên, EXIF đã loại bỏ');
      void thumb;
      if (d) nav(`/marketing/media/images?property=${a.propertyId}`);
    } finally { setBusy(false); }
  };
  if (!a) return <Empty>Không tìm thấy ảnh.</Empty>;
  if (!a.blobKey) return <Empty action={<Link className="btn" to="/marketing/media/images">Quay lại</Link>}>Ảnh mẫu demo không có tệp gốc để chỉnh. Hãy tải ảnh thật.</Empty>;
  const toRel = (e: React.MouseEvent) => { const b = imgRef.current!.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) }; };
  return (
    <>
      <PageHeader title={`Xưởng ảnh · ${a.filename}`} id="S17" desc="Crop/resize theo khung (không kéo méo), logo thương hiệu, ảnh bìa giá từ snapshot, che thông tin riêng tư. Luôn tạo bản dẫn xuất mới – không sửa ảnh gốc." actions={<Link className="btn" to={`/marketing/media/images?property=${a.propertyId}`}>← Thư viện</Link>} />
      <div className="grid g2">
        <Card title="Ảnh gốc">
          <div className="canvas-wrap" style={{ cursor: mode === 'redact' ? 'crosshair' : 'default' }}
            onMouseDown={(e) => { if (mode !== 'redact') return; e.preventDefault(); dragStart.current = toRel(e); }}
            onMouseUp={(e) => { if (mode !== 'redact' || !dragStart.current) return; const s = dragStart.current, t = toRel(e); dragStart.current = null; const r = { x: Math.min(s.x, t.x), y: Math.min(s.y, t.y), w: Math.abs(t.x - s.x), h: Math.abs(t.y - s.y) }; if (r.w > 0.01 && r.h > 0.01) setRects([...rects, r]); }}>
            {src && <img ref={imgRef} src={src} alt="Ảnh gốc" draggable={false} />}
            {mode === 'redact' && rects.map((r, i) => <div key={i} className="redact-rect" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />)}
          </div>
          <p className="muted small">{a.width}×{a.height} · {a.privacyFlags.length ? `Cảnh báo riêng tư: ${a.privacyFlags.join(', ')}` : 'Không có cảnh báo riêng tư'}</p>
        </Card>
        <Card title="Thao tác">
          <div className="row gap wrap" role="radiogroup" aria-label="Chế độ">
            {([['crop', 'Cắt khung'], ['watermark', 'Chèn logo'], ['cover', 'Ảnh bìa giá'], ['redact', 'Che riêng tư']] as const).map(([k, l]) => <Btn key={k} small variant={mode === k ? 'primary' : 'default'} aria-pressed={mode === k} onClick={() => { setMode(k); setPreview(null); }}>{l}</Btn>)}
          </div>
          <div className="stack" style={{ marginTop: '.75rem' }}>
            {(mode === 'crop' || mode === 'cover') && <>
              <Field label="Tỷ lệ"><select value={ratio} onChange={(e) => setRatio(e.target.value)}>{Object.entries(RATIOS).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select></Field>
              <Field label={`Tâm ngang ${Math.round(fx * 100)}%`}><input type="range" min={0} max={1} step={0.01} value={fx} onChange={(e) => setFx(Number(e.target.value))} /></Field>
              <Field label={`Tâm dọc ${Math.round(fy * 100)}%`}><input type="range" min={0} max={1} step={0.01} value={fy} onChange={(e) => setFy(Number(e.target.value))} /></Field>
            </>}
            {mode === 'cover' && <div className="banner banner-info small">Overlay lấy từ snapshot r{snap?.revision}: {formatTy(snap?.facts.priceVnd)}. Khi giá đổi, ảnh bìa này tự chuyển STALE và phải xuất/duyệt lại.</div>}
            {mode === 'watermark' && <div className="banner banner-info small">{logo ? 'Dùng logo đã duyệt trong Cài đặt.' : 'Chưa có logo duyệt → dùng chữ thương hiệu tạm, gắn cờ mẫu.'} Vị trí/độ mờ chỉnh ở <Link to="/marketing/settings">Cài đặt</Link>. Không xóa watermark nguồn.</div>}
            {mode === 'redact' && <>
              <p className="small">Kéo chuột trên ảnh để vẽ vùng che (CCCD, sổ, tên/số cá nhân, mặt người, biển số). {rects.length} vùng.</p>
              <div className="row gap"><select value={redactMode} onChange={(e) => setRedactMode(e.target.value as any)} style={{ width: 'auto' }}><option value="blur">Làm mờ khối</option><option value="opaque">Tô đen</option></select><Btn small onClick={() => setRects(rects.slice(0, -1))} disabled={!rects.length}>Hoàn tác</Btn><Btn small onClick={() => setRects([])} disabled={!rects.length}>Xóa hết</Btn></div>
            </>}
            <div className="row gap"><Btn onClick={doPreview}>Xem trước</Btn><Btn variant="primary" disabled={busy} onClick={save}>{busy ? 'Đang xuất…' : 'Lưu bản dẫn xuất'}</Btn></div>
            {preview && <img src={preview} alt="Xem trước" style={{ maxWidth: '100%', borderRadius: 8, border: '1px solid var(--line)' }} />}
          </div>
        </Card>
      </div>
    </>
  );
}

export function VideosPage() {
  const { db, run } = useStore();
  const { pid, setPid, list } = usePropertyParam();
  const [review, setReview] = useState<Asset | null>(null);
  const vids = db.assets.filter((a) => a.propertyId === pid && a.type === 'VIDEO');
  return (
    <>
      <PageHeader title="Kho video nhà" id="S18" desc="Video quay thực tế đúng căn, lưu riêng tư. Video chưa có quyền không được chọn để đăng." actions={<select value={pid} onChange={(e) => setPid(e.target.value)} style={{ width: 'auto' }} aria-label="Chọn nhà">{list.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.area}</option>)}</select>} />
      <UploadForm pid={pid} type="VIDEO" />
      <Card title={`Video (${vids.length})`}>
        {vids.length === 0 ? <Empty>Chưa có video cho căn này.</Empty> : <div className="media-grid">{vids.map((a) => (
          <div key={a.id} className="media-card"><Thumb asset={a} /><strong className="small">{a.filename}</strong><span className="muted">{a.durationMs ? `${Math.round(a.durationMs / 1000)}s` : '?'} · {a.width}×{a.height} · {(a.bytes / 1048576).toFixed(1)} MB</span>
            <div className="row gap wrap"><Badge s={a.status} /><Badge s={['OWNED', 'OWNER_CONSENT'].includes(a.rightsStatus) ? 'PASS' : 'FAIL'} label={RIGHTS_LABELS[a.rightsStatus]} /></div>
            <div className="row gap wrap"><Btn small onClick={() => setReview(a)}>Duyệt…</Btn><Link className="btn btn-sm" to={`/marketing/media/videos/${a.id}/edit`}>Biên tập AI</Link></div></div>))}</div>}
      </Card>
      <ReviewModal asset={review} onClose={() => setReview(null)} />
    </>
  );
}

export function VideoEditPage() {
  const { id } = useParams();
  const { db, run } = useStore();
  const a = db.assets.find((x) => x.id === id);
  const [src, setSrc] = useState<string | null>(null);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(Math.min(45, (a?.durationMs ?? 45000) / 1000));
  const [storyboard, setStoryboard] = useState('Hook mặt tiền → hẻm (đoạn hẹp nhất) → công năng → hạn chế → giá → CTA');
  const [subs, setSubs] = useState('0-3: Nhà thật Tam Bình\n3-10: Hẻm đo ở đoạn hẹp nhất\n10-20: Công năng thực tế');
  const [failNext, setFailNext] = useState(false);
  const vref = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  useEffect(() => { if (a?.blobKey) blobUrl(a.blobKey).then(setSrc); }, [a?.blobKey]);
  if (!a) return <Empty>Không tìm thấy video.</Empty>;
  const parsed = subs.split('\n').map((l) => l.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?):\s*(.+)$/)).filter(Boolean).map((m) => ({ start: Number(m![1]), end: Number(m![2]), text: m![3] }));
  const jobs = db.videoJobs.filter((j) => j.assetId === a.id);
  const cur = parsed.find((s) => t >= s.start && t < s.end);
  return (
    <>
      <PageHeader title={`Biên tập video AI · ${a.filename}`} id="S19" desc="P3 – job mô phỏng: cắt đoạn, phụ đề, xem trước, hủy, retry có ID mới. Không tạo cảnh giả; video gốc giữ nguyên. Bản demo không render file." actions={<Link className="btn" to={`/marketing/media/videos?property=${a.propertyId}`}>← Kho video</Link>} />
      <div className="grid g2">
        <Card title="Xem trước (gốc + phụ đề)">
          {src ? <div style={{ position: 'relative' }}><video ref={vref} src={src} controls style={{ width: '100%', borderRadius: 8, background: '#000' }} onTimeUpdate={(e) => { const v = e.currentTarget; setT(v.currentTime); if (v.currentTime > end) v.pause(); }} />
            {cur && <div style={{ position: 'absolute', bottom: 48, left: 0, right: 0, textAlign: 'center' }}><span style={{ background: 'rgba(0,0,0,.7)', color: '#ffd34d', padding: '2px 8px', borderRadius: 4, fontWeight: 700 }}>{cur.text}</span></div>}</div> : <Empty>Không tải được video.</Empty>}
          <Btn small onClick={() => { if (vref.current) { vref.current.currentTime = start; vref.current.play(); } }}>Phát đoạn đã cắt</Btn>
        </Card>
        <Card title="Thiết lập job">
          <div className="stack">
            <div className="grid g2"><Field label="Bắt đầu (s)"><input type="number" min={0} step={0.5} value={start} onChange={(e) => setStart(Number(e.target.value))} /></Field><Field label="Kết thúc (s)"><input type="number" min={0} step={0.5} value={end} onChange={(e) => setEnd(Number(e.target.value))} /></Field></div>
            <Field label="Storyboard"><textarea rows={2} value={storyboard} onChange={(e) => setStoryboard(e.target.value)} /></Field>
            <Field label="Phụ đề (mỗi dòng: giây_đầu-giây_cuối: nội dung)"><textarea rows={4} value={subs} onChange={(e) => setSubs(e.target.value)} /></Field>
            <label className="check small"><input type="checkbox" checked={failNext} onChange={(e) => setFailNext(e.target.checked)} /> Giả lập worker lỗi ở bước dựng</label>
            <Btn variant="primary" onClick={() => run((d, c) => createVideoJob(d, c, { assetId: a.id, storyboard, trimStart: start, trimEnd: end, subtitles: parsed }), 'Đã tạo job video')}>Tạo job</Btn>
          </div>
        </Card>
      </div>
      <Card title={`Job (${jobs.length})`}>
        {jobs.length === 0 ? <Empty>Chưa có job.</Empty> : <div className="table-wrap"><table><thead><tr><th>ID</th><th>Đoạn</th><th>Trạng thái</th><th>Phụ đề</th><th>Thao tác</th></tr></thead><tbody>
          {jobs.map((j) => <tr key={j.id}><td className="small"><code>{j.id.slice(-8)}</code>{j.retryOf && <div className="muted">retry của {j.retryOf.slice(-8)}</div>}</td><td>{j.trimStart}–{j.trimEnd}s</td><td><Badge s={j.state} />{j.error && <div className="err-text small">{j.error}</div>}</td><td>{j.subtitlesConfirmed ? <Badge s="PASS" label="Quí đã xác nhận" /> : <Badge s="PENDING" label="Chưa xác nhận" />}</td>
            <td className="row gap wrap">
              {['QUEUED', 'RUNNING'].includes(j.state) && <Btn small onClick={() => run((d, c) => advanceVideoJob(d, c, j.id, failNext))}>Chạy bước tiếp</Btn>}
              {['QUEUED', 'RUNNING'].includes(j.state) && <Btn small variant="danger" onClick={() => run((d, c) => cancelVideoJob(d, c, j.id), 'Đã hủy job')}>Hủy</Btn>}
              {j.state === 'FAILED' && <Btn small onClick={() => run((d, c) => retryVideoJob(d, c, j.id), 'Đã tạo job mới (ID mới)')}>Thử lại</Btn>}
              {j.state === 'PREVIEW_READY' && !j.subtitlesConfirmed && <Btn small variant="primary" onClick={() => run((d, c) => confirmSubtitles(d, c, j.id), 'Đã xác nhận phụ đề')}>Xác nhận phụ đề</Btn>}
            </td></tr>)}
        </tbody></table></div>}
      </Card>
    </>
  );
}

export function PrivacyPage() {
  const { db } = useStore();
  const flagged = db.assets.filter((a) => a.privacyFlags.length > 0);
  const exportsOk = db.assets.filter((a) => a.parentId && a.transform?.kind === 'redact');
  return (
    <>
      <PageHeader title="Kiểm tra quyền riêng tư media" id="S20" desc="Ảnh/video có cảnh báo riêng tư bị chặn đăng cho đến khi duyệt bản dẫn xuất đã che. Mọi bản xuất qua canvas đã loại EXIF." />
      <Card title={`Cần xử lý (${flagged.length})`}>
        {flagged.length === 0 ? <Empty>Không có tệp gắn cảnh báo riêng tư.</Empty> : <div className="media-grid">{flagged.map((a) => {
          const fixed = db.assets.some((x) => x.parentId === a.id && x.transform?.kind === 'redact' && x.status === 'APPROVED');
          return <div key={a.id} className="media-card"><Thumb asset={a} /><strong className="small">{db.properties.find((p) => p.id === a.propertyId)?.code} · {a.filename}</strong><span className="err-text">{a.privacyFlags.join(', ')}</span>{fixed ? <Badge s="PASS" label="Đã có bản che được duyệt" /> : <Badge s="FAIL" label="Chặn đăng" />}{a.blobKey && <Link className="btn btn-sm" to={`/marketing/media/images/${a.id}/edit`}>Che thông tin</Link>}</div>;
        })}</div>}
      </Card>
      <Card title={`Bản đã che (${exportsOk.length})`}>
        {exportsOk.map((a) => <div key={a.id} className="row gap small"><Thumb asset={a} size={60} /><span>{a.filename}</span><Badge s={a.status} /><span className="muted">{a.transform?.detail} · {fmtDateTime(a.createdAt)}</span></div>)}
        {exportsOk.length === 0 && <p className="muted">Chưa có.</p>}
      </Card>
    </>
  );
}

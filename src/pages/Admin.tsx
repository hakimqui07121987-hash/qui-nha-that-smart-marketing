import { useState } from 'react';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Confirm, Thumb, Tabs, download } from '../ui/kit';
import type { BrandConfig, DB } from '../domain/types';
import { SCHEMA_VERSION } from '../domain/seed';
import { sniffMime, registerAsset, reviewAsset } from '../domain/media';
import { putBlob } from '../lib/idb';
import { sha256Hex, loadImage, thumbDataUrl } from '../lib/image';
import { audit, fmtDateTime, formatVnd, hashStr, GateError, parseNum, uid } from '../domain/util';

export function SettingsPage() {
  const { db, run, resetDemo, toast } = useStore();
  const [b, setB] = useState<BrandConfig>(db.brand);
  const [reset, setReset] = useState(false);
  const logos = db.assets.filter((a) => a.type === 'LOGO');
  const save = () => run((d, c) => {
    if (!/^0\d{9}$/.test(b.publicPhone.replace(/\s/g, ''))) throw new GateError('BAD_PHONE', 'SĐT công khai không hợp lệ (10 số).', 400);
    if (b.verificationDays < 1 || b.verificationDays > 90) throw new GateError('BAD_DAYS', 'Hiệu lực xác minh 1–90 ngày.', 400);
    if (b.hashtagCount < 0 || b.hashtagCount > 10) throw new GateError('BAD_HASHTAG', 'Số hashtag 0–10.', 400);
    d.brand = { ...b, approvedLogoAssetId: d.brand.approvedLogoAssetId };
    audit(d, c, 'brand.update', 'brand', 'cập nhật cấu hình thương hiệu');
  }, 'Đã lưu cấu hình');
  const uploadLogo = async (file: File) => {
    const buf = await file.arrayBuffer();
    const sniffed = sniffMime(new Uint8Array(buf.slice(0, 16)));
    const sha = await sha256Hex(buf);
    let width: number | null = null, height: number | null = null, thumb: string | undefined;
    const url = URL.createObjectURL(file);
    try { const img = await loadImage(url); width = img.naturalWidth; height = img.naturalHeight; thumb = thumbDataUrl(img, 240); } catch { /* MIME check sẽ chặn */ } finally { URL.revokeObjectURL(url); }
    const key = 'logo-' + uid('b');
    const r = run((d, c) => registerAsset(d, c, { propertyId: 'brand', type: 'LOGO', declaredMime: file.type, sniffedMime: sniffed, sha256: sha, bytes: file.size, width, height, durationMs: null, filename: file.name, source: 'Quí tải lên', capturedAt: null, rightsStatus: 'OWNED', privacyFlags: [], blobKey: key, thumbDataUrl: thumb }), 'Đã tải logo – cần duyệt trước khi dùng');
    if (r && !r.existing) await putBlob(key, file);
  };
  return (
    <>
      <PageHeader title="Cấu hình thương hiệu" id="S33" desc="Thông tin công khai dùng trong mọi nội dung. Logo phải được duyệt trước khi dùng làm watermark." />
      <div className="grid g2">
        <Card title="Thông tin thương hiệu">
          <div className="stack">
            <Field label="Tên thương hiệu"><input value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} /></Field>
            <Field label="Slogan"><input value={b.slogan} onChange={(e) => setB({ ...b, slogan: e.target.value })} /></Field>
            <div className="grid g2">
              <Field label="SĐT công khai"><input value={b.publicPhone} onChange={(e) => setB({ ...b, publicPhone: e.target.value })} /></Field>
              <Field label="Email công khai"><input value={b.publicEmail} onChange={(e) => setB({ ...b, publicEmail: e.target.value })} /></Field>
            </div>
            <div className="grid g3">
              <Field label="Hiệu lực xác minh (ngày)"><input type="number" min={1} max={90} value={b.verificationDays} onChange={(e) => setB({ ...b, verificationDays: Number(e.target.value) })} /></Field>
              <Field label="Số hashtag"><input type="number" min={0} max={10} value={b.hashtagCount} onChange={(e) => setB({ ...b, hashtagCount: Number(e.target.value) })} /></Field>
              <Field label="Ngân sách tháng (VND)" hint={formatVnd(b.monthlyBudgetVnd)}><input inputMode="numeric" value={b.monthlyBudgetVnd} onChange={(e) => setB({ ...b, monthlyBudgetVnd: parseNum(e.target.value) ?? 0 })} /></Field>
            </div>
            <h3>Trọng số ưu tiên nhà</h3>
            <div className="grid g3">{(Object.keys(b.priorityWeights) as (keyof BrandConfig['priorityWeights'])[]).map((k) => <Field key={k} label={{ segment: 'Phân khúc lõi', freshness: 'Độ mới', demand: 'Nhu cầu', photos: 'Ảnh thật', readiness: 'Sẵn sàng' }[k]}><input type="number" min={0} max={100} value={b.priorityWeights[k]} onChange={(e) => setB({ ...b, priorityWeights: { ...b.priorityWeights, [k]: Number(e.target.value) } })} /></Field>)}</div>
            <Btn variant="primary" onClick={save}>Lưu cấu hình</Btn>
          </div>
        </Card>
        <div>
          <Card title="Logo & watermark">
            <div className="stack">
              <Field label="Tải logo (PNG/JPEG/WebP)"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadLogo(f).catch((err) => toast('err', String(err))); e.target.value = ''; }} /></Field>
              {logos.length === 0 ? <p className="muted small">Chưa có logo. Watermark sẽ dùng chữ “{db.brand.name}”.</p> : <div className="media-grid">{logos.map((a) => (
                <div key={a.id} className="media-card"><Thumb asset={a} /><div className="small">{a.filename}</div><Badge s={a.status} />{db.brand.approvedLogoAssetId === a.id && <Badge s="PASS" label="Đang dùng" />}
                  <div className="row gap wrap">
                    {a.status === 'REVIEW_REQUIRED' && <Btn small variant="primary" onClick={() => run((d, c) => { reviewAsset(d, c, a.id, { decision: 'APPROVED', realPhotoProof: true, privacyReviewed: true, rightsStatus: 'OWNED', note: 'Logo thương hiệu' }); d.brand.approvedLogoAssetId = a.id; audit(d, c, 'brand.logo_approve', a.id, a.filename); }, 'Đã duyệt và dùng logo')}>Duyệt & dùng</Btn>}
                    {a.status === 'APPROVED' && db.brand.approvedLogoAssetId !== a.id && <Btn small onClick={() => run((d, c) => { d.brand.approvedLogoAssetId = a.id; audit(d, c, 'brand.logo_select', a.id, a.filename); }, 'Đã chọn logo')}>Dùng logo này</Btn>}
                    {a.status === 'REVIEW_REQUIRED' && <Btn small variant="danger" onClick={() => run((d, c) => reviewAsset(d, c, a.id, { decision: 'REJECTED', note: 'Không dùng' }), 'Đã từ chối')}>Từ chối</Btn>}
                  </div></div>))}</div>}
              <div className="grid g3">
                <Field label="Vị trí"><select value={b.watermarkPosition} onChange={(e) => setB({ ...b, watermarkPosition: e.target.value as BrandConfig['watermarkPosition'] })}><option value="BOTTOM_RIGHT">Dưới phải</option><option value="BOTTOM_LEFT">Dưới trái</option><option value="TOP_RIGHT">Trên phải</option><option value="TOP_LEFT">Trên trái</option><option value="CENTER">Giữa</option></select></Field>
                <Field label={`Độ mờ ${Math.round(b.watermarkOpacity * 100)}%`}><input type="range" min={0.1} max={1} step={0.05} value={b.watermarkOpacity} onChange={(e) => setB({ ...b, watermarkOpacity: Number(e.target.value) })} /></Field>
                <Field label={`Kích thước ${Math.round(b.watermarkScale * 100)}%`}><input type="range" min={0.05} max={0.4} step={0.01} value={b.watermarkScale} onChange={(e) => setB({ ...b, watermarkScale: Number(e.target.value) })} /></Field>
              </div>
              <p className="small muted">Nhấn “Lưu cấu hình” để áp dụng vị trí/độ mờ/kích thước watermark.</p>
            </div>
          </Card>
          <Card title="Dữ liệu demo">
            <p className="small">Dữ liệu được lưu trong trình duyệt này (localStorage + IndexedDB). Mỗi người dùng thử có dữ liệu riêng.</p>
            <Btn variant="danger" onClick={() => setReset(true)}>Nạp lại dữ liệu demo</Btn>
          </Card>
        </div>
      </div>
      <Confirm open={reset} onClose={() => setReset(false)} danger title="Nạp lại dữ liệu demo?" confirmLabel="Nạp lại" onConfirm={() => { setReset(false); resetDemo().then(() => setB(createFreshBrand())); }}>Toàn bộ thay đổi trong trình duyệt này sẽ mất (ảnh tải lên cũng bị xóa). Nên xuất sao lưu trước.</Confirm>
    </>
  );
  function createFreshBrand() { return JSON.parse(localStorage.getItem('qnt-smart-marketing-db') || '{}').brand ?? b; }
}

interface Backup { kind: 'qnt-smart-marketing-backup'; schemaVersion: number; exportedAt: string; checksum: string; data: DB }

function validateDb(x: unknown): x is DB {
  if (!x || typeof x !== 'object') return false;
  const d = x as Record<string, unknown>;
  const arrays = ['properties', 'snapshots', 'verifications', 'assets', 'contents', 'versions', 'approvals', 'targets', 'jobs', 'posts', 'tasks', 'leads', 'followups', 'metrics', 'costs', 'audit'];
  return arrays.every((k) => Array.isArray(d[k])) && typeof d.brand === 'object' && typeof d.workspace === 'object';
}

export function AuditPage() {
  const { db, run, replaceDb, resetDemo, toast } = useStore();
  const [tab, setTab] = useState('audit');
  const [q, setQ] = useState('');
  const [pending, setPending] = useState<DB | null>(null);
  const [reset, setReset] = useState(false);
  const exportBackup = () => {
    const payload = JSON.stringify(db);
    const b: Backup = { kind: 'qnt-smart-marketing-backup', schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), checksum: hashStr(payload), data: db };
    download(`sao-luu-qnt-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b), 'application/json');
    run((d, c) => audit(d, c, 'backup.export', 'db', `checksum ${b.checksum}`), 'Đã xuất sao lưu (ảnh trong IndexedDB không kèm theo)');
  };
  const readBackup = async (f: File) => {
    try {
      if (f.size > 20 * 1024 * 1024) throw new Error('Tệp quá lớn (> 20 MB).');
      const b = JSON.parse(await f.text()) as Backup;
      if (b.kind !== 'qnt-smart-marketing-backup') throw new Error('Không phải tệp sao lưu của ứng dụng.');
      if (b.schemaVersion !== SCHEMA_VERSION) throw new Error(`Phiên bản dữ liệu ${b.schemaVersion} không khớp (cần ${SCHEMA_VERSION}).`);
      if (hashStr(JSON.stringify(b.data)) !== b.checksum) throw new Error('Checksum không khớp – tệp có thể đã bị sửa hoặc hỏng.');
      if (!validateDb(b.data)) throw new Error('Cấu trúc dữ liệu không hợp lệ.');
      setPending(b.data);
    } catch (e) { toast('err', 'Không khôi phục được: ' + (e as Error).message); }
  };
  const filtered = db.audit.filter((a) => !q || `${a.action} ${a.resource} ${a.detail} ${a.actor}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageHeader title="Nhật ký, sự kiện & sao lưu" id="S42" desc="Nhật ký append-only (đã lọc thông tin cá nhân), outbox sự kiện, lịch sử chạy AI mẫu, sao lưu/khôi phục có checksum." actions={<><Btn onClick={exportBackup}>Xuất sao lưu</Btn><label className="btn">Khôi phục…<input type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) readBackup(f); e.target.value = ''; }} /></label></>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'audit', label: `Nhật ký (${db.audit.length})` }, { key: 'outbox', label: `Outbox (${db.outbox.length})` }, { key: 'ai', label: `AI runs (${db.aiRuns.length})` }, { key: 'system', label: 'Hệ thống' }]} />
      {tab === 'audit' && <Card>
        <Field label="Lọc"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="hành động, đối tượng…" /></Field>
        <div className="table-wrap" style={{ marginTop: '.5rem' }}><table><thead><tr><th>Thời gian</th><th>Người</th><th>Hành động</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead><tbody>
          {filtered.slice(0, 300).map((a) => <tr key={a.id}><td className="small">{fmtDateTime(a.at)}</td><td className="small">{a.actor}</td><td><code>{a.action}</code></td><td className="small">{a.resource}</td><td className="small">{a.detail}</td></tr>)}
        </tbody></table></div>
        {filtered.length > 300 && <p className="small muted">Hiển thị 300 dòng mới nhất.</p>}
      </Card>}
      {tab === 'outbox' && <Card>
        <p className="small muted">Sự kiện domain (transactional outbox). Bản demo không có consumer ngoài – sự kiện được lưu để kiểm tra luồng.</p>
        <div className="table-wrap"><table><thead><tr><th>Thời gian</th><th>Loại</th><th>Aggregate</th><th>Revision</th><th>Payload</th></tr></thead><tbody>
          {db.outbox.slice(0, 200).map((o) => <tr key={o.id}><td className="small">{fmtDateTime(o.createdAt)}</td><td><code>{o.type}</code></td><td className="small">{o.aggregateId.slice(-10)}</td><td>{o.revision ?? '—'}</td><td className="small"><code>{JSON.stringify(o.payload).slice(0, 120)}</code></td></tr>)}
        </tbody></table></div>
      </Card>}
      {tab === 'ai' && <Card>
        <p className="small muted">Bản demo không gọi nhà cung cấp AI. Mọi nội dung sinh bằng mẫu DNA (TEMPLATE_FALLBACK) và được ghi lại ở đây.</p>
        <div className="table-wrap"><table><thead><tr><th>Thời gian</th><th>Loại</th><th>Provider</th><th>Prompt version</th><th>Input digest</th><th>Cờ an toàn</th><th>ms</th></tr></thead><tbody>
          {db.aiRuns.slice(0, 200).map((r) => <tr key={r.id}><td className="small">{fmtDateTime(r.createdAt)}</td><td>{r.kind}</td><td><Badge s="MOCK" label={r.provider} /></td><td className="small">{r.promptVersion}</td><td><code>{r.inputDigest}</code></td><td className="small">{r.safetyFlags.join(', ') || '—'}</td><td>{r.latencyMs}</td></tr>)}
        </tbody></table></div>
      </Card>}
      {tab === 'system' && <Card>
        <div className="grid g3">
          <div className="stat"><span className="stat-label">Workspace</span><span className="stat-value">{db.workspace.mode}</span><span className="stat-sub">{db.workspace.name} · {db.workspace.timezone}</span></div>
          <div className="stat"><span className="stat-label">Schema</span><span className="stat-value">v{db.schemaVersion}</span><span className="stat-sub">Kích thước ~{Math.round(JSON.stringify(db).length / 1024)} KB</span></div>
          <div className="stat"><span className="stat-label">Connector live</span><span className="stat-value">TẮT</span><span className="stat-sub">Chỉ MANUAL + MOCK trong bản demo</span></div>
        </div>
        <Btn variant="danger" style={{ marginTop: '.75rem' }} onClick={() => setReset(true)}>Nạp lại dữ liệu demo</Btn>
      </Card>}
      <Confirm open={!!pending} onClose={() => setPending(null)} title="Khôi phục sao lưu?" confirmLabel="Khôi phục" danger onConfirm={() => { if (pending) { replaceDb(pending); run((d, c) => audit(d, c, 'backup.restore', 'db', 'khôi phục từ tệp'), 'Đã khôi phục dữ liệu'); } setPending(null); }}>
        Tệp hợp lệ (checksum khớp, {pending?.properties.length ?? 0} nhà, {pending?.posts.length ?? 0} bài, {pending?.leads.length ?? 0} lead). Dữ liệu hiện tại sẽ bị thay thế.
      </Confirm>
      <Confirm open={reset} onClose={() => setReset(false)} danger title="Nạp lại dữ liệu demo?" confirmLabel="Nạp lại" onConfirm={() => { setReset(false); resetDemo(); }}>Toàn bộ thay đổi trong trình duyệt này sẽ mất.</Confirm>
    </>
  );
}

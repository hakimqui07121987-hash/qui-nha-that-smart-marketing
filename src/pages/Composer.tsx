import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Issues, Modal, Thumb, copyText, download, KeyVal, Tabs } from '../ui/kit';
import type { ChannelKind, Content, ContentVersion, VideoScript } from '../domain/types';
import {
  CHANNEL_LABELS, CHANNEL_LIMITS, STYLES, createContent, createFacebookPair, latestVersion, editContent, validateVersion, approveVersion, rejectVersion,
  submitForReview, createVariants, regenerateFromCurrent, makeHeadlines, makeHashtags, dedupeHashtags, markdownToSafeHtml, archiveContent, activeApprovalFor, getVersion,
} from '../domain/content';
import { verificationStatus, snapshotAt, FACT_LABELS, AREAS, PROPERTY_TYPES } from '../domain/property';
import { formatTy, fmtDateTime, formatVnd } from '../domain/util';

const SALE_CHANNELS: (ChannelKind | 'facebook_pair')[] = ['facebook_pair', 'facebook_page', 'facebook_group', 'facebook_personal', 'zalo_personal', 'zalo_group', 'zalo_oa', 'website', 'classifieds', 'tiktok', 'youtube'];

export function ComposerPage() {
  const { db, now, run } = useStore();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const eligibleFirst = db.properties.filter((p) => p.status !== 'STOPPED' && p.status !== 'ARCHIVED');
  const [pid, setPid] = useState(sp.get('property') ?? eligibleFirst[0]?.id ?? '');
  const [channel, setChannel] = useState<ChannelKind | 'facebook_pair'>('facebook_pair');
  const [style, setStyle] = useState('chan_thanh');
  const [audience, setAudience] = useState('Gia đình cần nhà ở thật');
  const [assetIds, setAssetIds] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const p = db.properties.find((x) => x.id === pid);
  const vs = p ? verificationStatus(db, p, now) : null;
  const assets = db.assets.filter((a) => a.propertyId === pid && a.type === 'IMAGE');
  useEffect(() => { setAssetIds([]); }, [pid]);
  const generate = () => {
    if (!p) return;
    const r = run((d, c) => channel === 'facebook_pair' ? createFacebookPair(d, c, p.id, style, audience, assetIds) : [createContent(d, c, { purpose: 'SALE', propertyId: p.id, channelKind: channel, style, audience, assetIds })], (r) => `Đã tạo ${r.length} bản nháp (chưa duyệt)`);
    if (r) nav(`/marketing/review/${r[0].content.id}`);
  };
  const contents = db.contents.filter((c) => !filter || latestVersion(db, c.id).status === filter);
  return (
    <>
      <PageHeader title="Trình soạn tin AI" id="S10" desc="Bản nháp sinh từ snapshot đã xác minh + mẫu DNA. Không thêm dữ kiện; thiếu thì để trống. Bản demo dùng mẫu (fallback) – chưa gọi AI provider." />
      <div className="grid g2">
        <Card title="Tạo bản nháp bán nhà">
          <div className="stack">
            <Field label="Căn nhà">
              <select value={pid} onChange={(e) => setPid(e.target.value)}>
                {eligibleFirst.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.area} · {formatTy(x.priceVnd)} {verificationStatus(db, x, now).eligible ? '✓' : '(chưa đạt cổng – chỉ nháp)'}</option>)}
              </select>
            </Field>
            {vs && !vs.eligible && <div className="banner banner-warn small">Chưa đạt cổng xác minh: có thể soạn nháp nhưng không duyệt được. {vs.blockingReasons[0]}</div>}
            <div className="grid g2">
              <Field label="Kênh / đích"><select value={channel} onChange={(e) => setChannel(e.target.value as any)}>{SALE_CHANNELS.map((c) => <option key={c} value={c}>{c === 'facebook_pair' ? 'Facebook Fanpage + Nhóm (2 bản riêng)' : CHANNEL_LABELS[c]}</option>)}</select></Field>
              <Field label="Văn phong"><select value={style} onChange={(e) => setStyle(e.target.value)}>{Object.entries(STYLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            </div>
            <Field label="Đối tượng"><input value={audience} onChange={(e) => setAudience(e.target.value)} /></Field>
            <Field label="Ảnh thực đã duyệt" hint="Chỉ ảnh của chính căn này, đã duyệt quyền và riêng tư.">
              {assets.length === 0 ? <span className="muted small">Chưa có ảnh. <Link to={`/marketing/media/images?property=${pid}`}>Tải ảnh</Link></span> : (
                <div className="media-grid">{assets.map((a) => <label key={a.id} className="media-card" style={{ opacity: a.status === 'APPROVED' ? 1 : .55 }}>
                  <Thumb asset={a} /><span className="row gap"><input type="checkbox" disabled={a.status !== 'APPROVED'} checked={assetIds.includes(a.id)} onChange={(e) => setAssetIds(e.target.checked ? [...assetIds, a.id] : assetIds.filter((x) => x !== a.id))} />{a.transform ? a.transform.kind : 'gốc'} <Badge s={a.status} /></span>
                </label>)}</div>)}
            </Field>
            <Btn variant="primary" disabled={!p} onClick={generate}>Tạo bản nháp</Btn>
          </div>
        </Card>
        <Card title="Lối tắt">
          <ul className="stack" style={{ margin: 0, paddingLeft: '1rem' }}>
            <li><Link to="/marketing/scripts">Studio kịch bản TikTok/YouTube</Link> (S13)</li>
            <li><Link to="/marketing/owner-campaign">Bài tìm nguồn chính chủ</Link> (S14)</li>
            <li><Link to="/marketing/batch">Chuẩn bị đăng nhiều tin</Link> (S26)</li>
          </ul>
          <h3>Quy tắc kiểm duyệt tự động</h3>
          <ul className="small" style={{ paddingLeft: '1rem' }}>
            <li>Giá, diện tích, số PN phải khớp snapshot đã xác minh.</li>
            <li>Chặn SĐT chủ/khách, CCCD, địa chỉ chi tiết, giá nội bộ.</li>
            <li>Chặn “giá sốc”, “siêu phẩm”, “cam kết tăng giá”, hối thúc, “bao sổ”.</li>
            <li>Bắt buộc nêu nhược điểm quan trọng; ảnh phải đúng căn, có quyền, đã che riêng tư.</li>
          </ul>
        </Card>
      </div>
      <Card title={`Nội dung (${contents.length})`} actions={<select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 'auto' }} aria-label="Lọc trạng thái"><option value="">Tất cả trạng thái</option>{['DRAFT', 'REVIEW_PENDING', 'APPROVED', 'SUPERSEDED', 'ARCHIVED'].map((s) => <option key={s} value={s}>{s}</option>)}</select>}>
        <ContentTable contents={contents} />
      </Card>
    </>
  );
}

export function ContentTable({ contents }: { contents: Content[] }) {
  const { db } = useStore();
  if (!contents.length) return <Empty>Chưa có nội dung.</Empty>;
  return (
    <div className="table-wrap"><table><thead><tr><th>Mã</th><th>Mục đích</th><th>Nhà</th><th>Kênh</th><th>Tiêu đề</th><th>Phiên bản</th><th>Trạng thái</th></tr></thead><tbody>
      {contents.map((c) => { const v = latestVersion(db, c.id); const p = db.properties.find((x) => x.id === c.propertyId); return (
        <tr key={c.id}><td><Link to={`/marketing/review/${c.id}`}><strong>{c.code}</strong></Link>{c.variantOf && <div className="small muted">biến thể</div>}</td><td className="small">{c.purpose === 'SALE' ? 'Bán nhà' : c.purpose === 'OWNER_ACQUISITION' ? 'Tìm chính chủ' : 'Kiến thức'}</td><td>{p?.code ?? '—'}</td><td className="small">{CHANNEL_LABELS[c.channelKind]}</td><td className="small" style={{ maxWidth: 320 }}>{v.title}</td><td>v{v.versionNo}</td><td><Badge s={v.status} />{v.stale && <> <Badge s="STALE" label="Dữ liệu cũ" /></>}{c.locked && <> <Badge s="STOPPED" label="Khóa" /></>}</td></tr>); })}
    </tbody></table></div>
  );
}

export function ReviewPage() {
  const { id } = useParams();
  const { db, now, run } = useStore();
  const nav = useNavigate();
  const c = db.contents.find((x) => x.id === id || x.code === id);
  const v = c ? latestVersion(db, c.id) : null;
  const [draft, setDraft] = useState<Partial<ContentVersion>>({});
  const [tagInput, setTagInput] = useState('');
  const [scope, setScope] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [varOpen, setVarOpen] = useState(false);
  useEffect(() => { setDraft({}); setConfirm(false); }, [v?.id]);
  useEffect(() => { if (c) setScope(db.targets.filter((t) => t.active && compatible(c.channelKind, t.platform)).map((t) => t.id)); }, [c?.id]);
  const cur = v ? { ...v, ...draft } as ContentVersion : null;
  const val = useMemo(() => (v ? validateVersion(db, v.id, now, scope) : null), [db, v?.id, now, scope.join(',')]);
  if (!c || !v || !cur || !val) return <Empty>Không tìm thấy nội dung.</Empty>;
  const p = db.properties.find((x) => x.id === c.propertyId);
  const snap = p ? snapshotAt(db, p.id, v.snapshotRevision) : undefined;
  const dirty = Object.keys(draft).length > 0;
  const versions = db.versions.filter((x) => x.contentId === c.id).sort((a, b) => b.versionNo - a.versionNo);
  const ap = activeApprovalFor(db, v.id);
  const assets = db.assets.filter((a) => a.propertyId === c.propertyId && a.type !== 'LOGO');
  const save = () => run((d, ctx) => editContent(d, ctx, c.id, draft, v.id), (nv) => nv.id === v.id ? 'Đã lưu bản nháp' : `Đã tạo phiên bản v${nv.versionNo} – bản duyệt cũ mất hiệu lực`);
  const limit = CHANNEL_LIMITS[c.channelKind];
  return (
    <>
      <PageHeader title={`Kiểm duyệt & phê duyệt ${c.code}`} id="S15" desc={<>{CHANNEL_LABELS[c.channelKind]} · {p ? <Link to={`/marketing/properties/${p.id}`}>{p.code}</Link> : 'không gắn nhà'} · v{v.versionNo} · snapshot r{v.snapshotRevision ?? '—'} · hash <code>{v.contentHash.slice(0, 10)}</code></>}
        actions={<>
          <Badge s={v.status} />
          <Link className="btn" to={`/marketing/contents/${c.id}/preview`}>Xem trước</Link>
          {c.purpose === 'SALE' && <Btn onClick={() => setVarOpen(true)}>Biến thể…</Btn>}
          {v.status === 'APPROVED' && <Link className="btn btn-primary" to={`/marketing/calendar/new?version=${v.id}`}>Lên lịch</Link>}
        </>} />
      {v.stale && <div className="banner banner-err">Dữ liệu nhà đã thay đổi sau khi soạn (bản này theo r{v.snapshotRevision}, hiện r{p?.revision}). <Btn small onClick={() => run((d, ctx) => regenerateFromCurrent(d, ctx, c.id), (nv) => `Đã tạo v${nv.versionNo} theo dữ liệu mới – cần duyệt lại`)}>Tạo lại theo dữ liệu mới</Btn></div>}
      {c.locked && <div className="banner banner-err">Nội dung đã khóa vì nhà dừng quảng bá. Chỉ xem lịch sử.</div>}
      {v.status === 'APPROVED' && ap && <div className="banner banner-ok">Đã duyệt lúc {fmtDateTime(ap.decidedAt)} · phạm vi {ap.scopeTargetIds.length} đích · phiên bản bất biến. Sửa sẽ tạo v{v.versionNo + 1} và phải duyệt lại.</div>}
      <div className="grid g2">
        <Card title="Nội dung phiên bản" actions={<span className={`small ${cur.body.length > limit ? 'err-text' : 'muted'}`}>{cur.body.length}/{limit} ký tự</span>}>
          <div className="stack">
            <Field label="Tiêu đề"><input value={cur.title} disabled={c.locked} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
            {cur.headlines.length > 0 && <div className="small"><span className="muted">Gợi ý tiêu đề (FR-09):</span> {cur.headlines.map((h) => <button key={h} className="chip" onClick={() => setDraft({ ...draft, title: h })} disabled={c.locked}>{h}</button>)}
              {p && snap && <Btn small variant="ghost" onClick={() => setDraft({ ...draft, headlines: makeHeadlines(snap.facts, 5) })}>Tạo 5 tiêu đề</Btn>}</div>}
            <Field label="Nội dung"><textarea rows={14} value={cur.body} disabled={c.locked} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></Field>
            <Field label="Hashtag (FR-16)">
              <div>{cur.hashtags.map((h) => <span key={h} className="chip">{h}<button aria-label={`Xóa ${h}`} disabled={c.locked} onClick={() => setDraft({ ...draft, hashtags: cur.hashtags.filter((x) => x !== h) })}>✕</button></span>)}</div>
              <div className="row gap"><input value={tagInput} onChange={(e) => setTagInput(e.target.value)} placeholder="#ThemHashtag" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setDraft({ ...draft, hashtags: dedupeHashtags([...cur.hashtags, tagInput]) }); setTagInput(''); } }} />
                <Btn small onClick={() => { setDraft({ ...draft, hashtags: dedupeHashtags([...cur.hashtags, tagInput]) }); setTagInput(''); }}>Thêm</Btn>
                {snap && <Btn small variant="ghost" onClick={() => setDraft({ ...draft, hashtags: makeHashtags(snap.facts, db.brand.hashtagCount) })}>Gợi ý lại</Btn>}</div>
            </Field>
            {c.purpose === 'SALE' && <Field label="Ảnh/video gắn bài" hint="Ảnh căn khác, chưa duyệt, thiếu quyền hoặc chưa che riêng tư sẽ bị chặn.">
              {assets.length === 0 ? <span className="muted small">Chưa có ảnh cho căn này.</span> : <div className="media-grid">{assets.map((a) => (
                <label key={a.id} className="media-card"><Thumb asset={a} /><span className="row gap wrap"><input type="checkbox" disabled={c.locked} checked={cur.assetIds.includes(a.id)} onChange={(e) => { const ids = e.target.checked ? [...cur.assetIds, a.id] : cur.assetIds.filter((x) => x !== a.id); setDraft({ ...draft, assetIds: ids, coverAssetId: ids.includes(cur.coverAssetId ?? '') ? cur.coverAssetId : ids[0] ?? null }); }} />{a.transform?.kind ?? (a.type === 'VIDEO' ? 'video' : 'gốc')}<Badge s={a.status} /></span>
                  {cur.assetIds.includes(a.id) && <label className="check small"><input type="radio" name="cover" checked={cur.coverAssetId === a.id} onChange={() => setDraft({ ...draft, coverAssetId: a.id })} /> Ảnh bìa</label>}</label>))}</div>}
            </Field>}
            {cur.script && <ScriptView script={cur.script} />}
            {cur.website && <WebsiteEditor v={cur} disabled={c.locked} onChange={(w) => setDraft({ ...draft, website: w })} />}
            <div className="row gap wrap sticky-actions">
              <Btn variant="primary" disabled={!dirty || c.locked} onClick={save}>{v.status === 'DRAFT' && !v.stale ? 'Lưu nháp' : 'Lưu thành phiên bản mới'}</Btn>
              {dirty && <Btn variant="ghost" onClick={() => setDraft({})}>Hủy sửa</Btn>}
              <Btn onClick={async () => (await copyText(`${cur.title}\n\n${cur.body}\n\n${cur.hashtags.join(' ')}`)) && run(() => null, 'Đã copy (không đổi trạng thái)')}>Copy</Btn>
              {v.status === 'DRAFT' && !dirty && <Btn disabled={c.locked || v.stale} onClick={() => run((d, ctx) => submitForReview(d, ctx, v.id), 'Đã gửi duyệt')}>Gửi duyệt</Btn>}
              <span className="grow" />
              <Btn variant="danger" small onClick={() => { if (run((d, ctx) => archiveContent(d, ctx, c.id), 'Đã lưu trữ')) nav('/marketing/composer'); }}>Lưu trữ</Btn>
            </div>
          </div>
        </Card>
        <div>
          <Card title="Kết quả kiểm duyệt (rule engine)" actions={<Badge s={val.ok ? 'PASS' : 'FAIL'} label={val.ok ? 'Đạt' : 'Bị chặn'} />}>
            {dirty && <div className="banner banner-warn small">Có thay đổi chưa lưu – kiểm duyệt áp dụng cho phiên bản đã lưu.</div>}
            <Issues issues={val.issues} />
            <p className="muted small">AI chỉ gợi ý; quyết định chặn do rule engine. Digest <code>{val.digest.slice(0, 10)}</code></p>
          </Card>
          {['DRAFT', 'REVIEW_PENDING'].includes(v.status) && !c.locked && <Card title="Phê duyệt phiên bản">
            <Field label="Phạm vi đích được phép đăng">
              <div className="stack">{db.targets.filter((t) => t.active).map((t) => <label key={t.id} className="check"><input type="checkbox" checked={scope.includes(t.id)} onChange={(e) => setScope(e.target.checked ? [...scope, t.id] : scope.filter((x) => x !== t.id))} />{t.displayName} <Badge s={t.mode} />{!compatible(c.channelKind, t.platform) && <span className="muted small">(khác kênh soạn)</span>}</label>)}</div>
            </Field>
            <label className="check" style={{ marginTop: '.6rem' }}><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Tôi đã đọc toàn bộ nội dung, đối chiếu dữ kiện và ảnh. Duyệt đúng phiên bản v{v.versionNo} (hash {v.contentHash.slice(0, 8)}).</label>
            <div className="row gap wrap" style={{ marginTop: '.6rem' }}>
              <Btn variant="primary" disabled={!val.ok || !confirm || dirty || !scope.length} onClick={() => run((d, ctx) => approveVersion(d, ctx, v.id, { validationDigest: val.digest, scopeTargetIds: scope, confirm }), 'Đã duyệt phiên bản – có thể lên lịch')}>Duyệt v{v.versionNo}</Btn>
              <Btn variant="danger" onClick={() => setRejectOpen(true)}>Từ chối…</Btn>
            </div>
          </Card>}
          {snap && <Card title={`Đối chiếu dữ kiện (snapshot r${snap.revision})`}>
            <div className="table-wrap"><table><thead><tr><th>Trường</th><th>Giá trị đã xác minh</th><th>Dùng</th></tr></thead><tbody>
              {(['priceVnd', 'landM2', 'bedrooms', 'bathrooms', 'floors', 'alleyMinM', 'legalSummary', 'drawbacks'] as const).map((k) => <tr key={k}><td>{FACT_LABELS[k]}</td><td>{k === 'priceVnd' ? formatVnd(snap.facts.priceVnd) : snap.facts[k] === null || snap.facts[k] === '' ? <span className="muted">null</span> : String(snap.facts[k])}</td><td>{cur.usedFactIds.includes(`${snap.facts.code}.${k}`) ? '✓' : cur.missingFields.includes(k) ? <span className="warn-text">thiếu</span> : '—'}</td></tr>)}
            </tbody></table></div>
            {cur.warnings.map((w) => <p key={w} className="warn-text small">⚠️ {w}</p>)}
          </Card>}
          <Card title="Lịch sử phiên bản">
            {versions.map((x) => <div key={x.id} className="row gap wrap small" style={{ padding: '.25rem 0' }}><strong>v{x.versionNo}</strong><Badge s={x.status} />{x.stale && <Badge s="STALE" label="cũ" />}<span className="muted">{fmtDateTime(x.createdAt)} · r{x.snapshotRevision ?? '—'} · {x.contentHash.slice(0, 8)}</span>{x.rejectReason && <span className="err-text">Lý do: {x.rejectReason}</span>}</div>)}
          </Card>
        </div>
      </div>
      <Modal open={rejectOpen} onClose={() => setRejectOpen(false)} title="Từ chối phiên bản" footer={<><Btn onClick={() => setRejectOpen(false)}>Hủy</Btn><Btn variant="danger" disabled={!reason.trim()} onClick={() => { if (run((d, ctx) => rejectVersion(d, ctx, v.id, reason), (nv) => `Đã từ chối – tạo bản nháp v${nv.versionNo}`)) { setRejectOpen(false); setReason(''); } }}>Từ chối</Btn></>}>
        <Field label="Lý do (bắt buộc)"><textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
      <VariantModal open={varOpen} onClose={() => setVarOpen(false)} contentId={c.id} />
    </>
  );
}

function compatible(ck: ChannelKind, tk: ChannelKind) {
  const fam = (k: string) => k.split('_')[0];
  return fam(ck) === fam(tk);
}

function VariantModal({ open, onClose, contentId }: { open: boolean; onClose: () => void; contentId: string }) {
  const { run } = useStore();
  const nav = useNavigate();
  const [styles, setStyles] = useState<string[]>(['chan_thanh', 'ngan_gon', 'ke_chuyen']);
  return (
    <Modal open={open} onClose={onClose} title="Tạo biến thể nội dung (FR-10)" footer={<><Btn onClick={onClose}>Hủy</Btn><Btn variant="primary" disabled={!styles.length} onClick={() => { if (run((d, c) => createVariants(d, c, contentId, styles), (r) => `Đã tạo ${r.length} biến thể (giữ cùng snapshot)`)) { onClose(); nav(`/marketing/contents/${contentId}/variants`); } }}>Tạo {styles.length} biến thể</Btn></>}>
      <p className="muted small">Biến thể giữ fact_id và snapshot revision của bản gốc; mỗi biến thể là nội dung độc lập, sửa một bản không ảnh hưởng bản khác. Không publish hàng loạt mặc định.</p>
      {Object.entries(STYLES).map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={styles.includes(k)} onChange={(e) => setStyles(e.target.checked ? [...styles, k] : styles.filter((x) => x !== k))} />{l}</label>)}
    </Modal>
  );
}

function ScriptView({ script }: { script: VideoScript }) {
  return (
    <div>
      <h3>Kịch bản {script.kind === 'tiktok' ? 'TikTok' : script.kind === 'youtube_long' ? 'YouTube dài' : 'YouTube Shorts'} · {script.durationSec}s</h3>
      <div className="table-wrap"><table><thead><tr><th>Cảnh</th><th>Giây</th><th>Góc quay</th><th>Lời thoại</th><th>Phụ đề</th><th>Footage</th></tr></thead><tbody>
        {script.scenes.map((s, i) => <tr key={i}><td><strong>{s.title}</strong></td><td>{s.start}–{s.end}</td><td className="small">{s.shot}</td><td className="small">{s.voiceover}</td><td className="small">{s.subtitle}</td><td><Badge s={s.footageStatus === 'CO_SAN' ? 'PASS' : 'PENDING'} label={s.footageStatus === 'CO_SAN' ? 'Có sẵn' : 'Cần quay'} /></td></tr>)}
      </tbody></table></div>
      {script.chapters && <p className="small"><strong>Chương:</strong> {script.chapters.map((c) => `${c.at} ${c.title}`).join(' · ')}</p>}
      {script.requiredFootage.length > 0 && <div className="banner banner-warn small"><strong>Chưa có video thật – danh sách cần quay:</strong><ul style={{ margin: '.3rem 0 0' }}>{script.requiredFootage.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      <p className="small muted">Kiểm tra: {script.checks.join(' · ')}</p>
    </div>
  );
}

function WebsiteEditor({ v, onChange, disabled }: { v: ContentVersion; onChange: (w: NonNullable<ContentVersion['website']>) => void; disabled: boolean }) {
  const w = v.website!;
  const html = markdownToSafeHtml(w.markdown);
  return (
    <div className="stack">
      <h3>Website (FR-13) – xuất bản nháp, URL do website cấp</h3>
      <div className="grid g2">
        <Field label="Slug"><input value={w.slug} disabled={disabled} onChange={(e) => onChange({ ...w, slug: e.target.value })} /></Field>
        <Field label={`Meta title (${w.metaTitle.length}/65)`}><input value={w.metaTitle} disabled={disabled} onChange={(e) => onChange({ ...w, metaTitle: e.target.value })} /></Field>
      </div>
      <Field label={`Meta description (${w.metaDescription.length}/160)`}><textarea rows={2} value={w.metaDescription} disabled={disabled} onChange={(e) => onChange({ ...w, metaDescription: e.target.value })} /></Field>
      <Field label="Markdown"><textarea rows={6} value={w.markdown} disabled={disabled} onChange={(e) => onChange({ ...w, markdown: e.target.value })} /></Field>
      <details><summary>Xem HTML đã sanitize</summary><div className="preview-box" dangerouslySetInnerHTML={{ __html: html }} /></details>
      <div className="row gap"><Btn small onClick={() => download(`${w.slug}.md`, w.markdown)}>Tải .md</Btn><Btn small onClick={() => download(`${w.slug}.html`, `<!doctype html><meta charset="utf-8"><title>${w.metaTitle.replace(/</g, '&lt;')}</title><meta name="description" content="${w.metaDescription.replace(/"/g, '&quot;')}">\n${html}`, 'text/html;charset=utf-8')}>Tải .html</Btn></div>
    </div>
  );
}

export function VariantsPage() {
  const { id } = useParams();
  const { db } = useStore();
  const base = db.contents.find((c) => c.id === id);
  if (!base) return <Empty>Không tìm thấy nội dung.</Empty>;
  const family = [base, ...db.contents.filter((c) => c.variantOf === base.id)];
  return (
    <>
      <PageHeader title={`Biến thể & tiêu đề ${base.code}`} id="S11" desc="So sánh các biến thể cùng snapshot. Chọn bản dùng để duyệt/lên lịch riêng." actions={<Link className="btn" to={`/marketing/review/${base.id}`}>← Bản gốc</Link>} />
      <div className="grid g3">
        {family.map((c) => { const v = latestVersion(db, c.id); return (
          <Card key={c.id} title={<>{c.code} <span className="muted small">{STYLES[c.variantStyle] ?? c.variantStyle}</span></>} actions={<Badge s={v.status} />}>
            <p><strong>{v.title}</strong></p>
            <div className="preview-box small" style={{ maxHeight: 320, overflow: 'auto' }}>{v.body}</div>
            <p className="small muted">r{v.snapshotRevision} · {v.usedFactIds.length} fact · {v.hashtags.join(' ')}</p>
            <Link className="btn btn-sm" to={`/marketing/review/${c.id}`}>Chọn &amp; mở</Link>
          </Card>); })}
      </div>
    </>
  );
}

export function PreviewPage() {
  const { id } = useParams();
  const { db } = useStore();
  const c = db.contents.find((x) => x.id === id);
  if (!c) return <Empty>Không tìm thấy nội dung.</Empty>;
  const v = latestVersion(db, c.id);
  const imgs = v.assetIds.map((a) => db.assets.find((x) => x.id === a)).filter(Boolean);
  const limit = CHANNEL_LIMITS[c.channelKind];
  return (
    <>
      <PageHeader title={`Xem trước theo kênh ${c.code}`} id="S12" desc="Bản xem trước độc lập, không sao chép giao diện nền tảng. Giới hạn ký tự theo cấu hình kênh." actions={<Link className="btn" to={`/marketing/review/${c.id}`}>← Kiểm duyệt</Link>} />
      <div className="grid g2">
        <Card title={CHANNEL_LABELS[c.channelKind]}>
          {c.channelKind === 'tiktok' || c.channelKind === 'youtube' ? (
            <div className="phone-preview" aria-label="Xem trước video dọc"><div style={{ fontWeight: 700 }}>{db.brand.name}</div><div>{v.script?.hook ?? v.title}</div><div className="small" style={{ opacity: .8 }}>{v.hashtags.slice(0, 4).join(' ')}</div></div>
          ) : (
            <div className="fb-preview">
              <div className="pv-head"><div className="avatar">QNT</div><div><strong>{db.brand.name}</strong><div className="small muted">Bản xem trước · {CHANNEL_LABELS[c.channelKind]}</div></div></div>
              <div className="pv-body">{v.body}{'\n\n'}{v.hashtags.join(' ')}</div>
              {imgs.length > 0 && <div className="pv-media">{imgs.slice(0, 4).map((a) => <Thumb key={a!.id} asset={a!} />)}</div>}
            </div>
          )}
        </Card>
        <Card title="Thông số">
          <KeyVal items={[['Độ dài', <span className={v.body.length > limit ? 'err-text' : ''}>{v.body.length} / {limit}</span>], ['Hashtag', v.hashtags.length], ['Ảnh', imgs.length], ['Trạng thái', <Badge s={v.status} />], ['Snapshot', `r${v.snapshotRevision ?? '—'}`]]} />
          {c.channelKind === 'facebook_group' && <p className="banner banner-info small">Đích nhóm mặc định đăng thủ công theo quy định nhóm.</p>}
          {c.channelKind.startsWith('zalo') && <p className="banner banner-info small">Zalo: chỉ chuẩn bị nội dung, không tự gửi tin nhắn cho ai.</p>}
        </Card>
      </div>
    </>
  );
}

export function ScriptsPage() {
  const { db, now, run } = useStore();
  const nav = useNavigate();
  const props = db.properties.filter((p) => p.status !== 'STOPPED' && p.status !== 'ARCHIVED');
  const [pid, setPid] = useState(props[0]?.id ?? '');
  const [kind, setKind] = useState<VideoScript['kind']>('tiktok');
  const [dur, setDur] = useState(40);
  const list = db.contents.filter((c) => c.channelKind === 'tiktok' || c.channelKind === 'youtube');
  return (
    <>
      <PageHeader title="Studio kịch bản video" id="S13" desc="Hook, cảnh, lời thoại, phụ đề, CTA. Góc quay không che nhược điểm; chưa có video thì xuất danh sách cần quay." />
      <Card title="Tạo kịch bản">
        <div className="grid g4">
          <Field label="Căn nhà"><select value={pid} onChange={(e) => setPid(e.target.value)}>{props.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.area}</option>)}</select></Field>
          <Field label="Dạng"><select value={kind} onChange={(e) => { const k = e.target.value as VideoScript['kind']; setKind(k); setDur(k === 'tiktok' ? 40 : k === 'youtube_shorts' ? 55 : 300); }}><option value="tiktok">TikTok (30–45s)</option><option value="youtube_shorts">YouTube Shorts</option><option value="youtube_long">YouTube dài (có chương)</option></select></Field>
          <Field label="Thời lượng (giây)"><input type="number" min={15} max={1200} value={dur} onChange={(e) => setDur(Number(e.target.value))} /></Field>
          <div className="row" style={{ alignItems: 'flex-end' }}><Btn variant="primary" disabled={!pid} onClick={() => { const r = run((d, c) => createContent(d, c, { purpose: 'SALE', propertyId: pid, channelKind: kind === 'tiktok' ? 'tiktok' : 'youtube', scriptKind: kind, durationSec: dur }), 'Đã tạo kịch bản nháp'); if (r) nav(`/marketing/review/${r.content.id}`); }}>Tạo kịch bản</Btn></div>
        </div>
      </Card>
      <Card title={`Kịch bản (${list.length})`}><ContentTable contents={list} /></Card>
    </>
  );
}

export function OwnerCampaignPage() {
  const { db, run } = useStore();
  const nav = useNavigate();
  const [area, setArea] = useState('Tam Bình');
  const [type, setType] = useState('Nhà phố hẻm');
  const [tone, setTone] = useState('chan_thanh');
  const [channel, setChannel] = useState<ChannelKind>('facebook_group');
  const list = db.contents.filter((c) => c.purpose === 'OWNER_ACQUISITION');
  return (
    <>
      <PageHeader title="Bài tìm nguồn chính chủ" id="S14" desc="Mẫu riêng không cần mã nhà, không giả tin bán, không thu thập dữ liệu cá nhân trái phép." />
      <Card title="Tạo bài kêu gọi chủ nhà">
        <div className="grid g4">
          <Field label="Khu vực"><select value={area} onChange={(e) => setArea(e.target.value)}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></Field>
          <Field label="Loại nhà muốn nhận"><select value={type} onChange={(e) => setType(e.target.value)}>{PROPERTY_TYPES.map((a) => <option key={a}>{a}</option>)}</select></Field>
          <Field label="Giọng điệu"><select value={tone} onChange={(e) => setTone(e.target.value)}><option value="chan_thanh">Chân thành</option><option value="ngan_gon">Ngắn gọn</option></select></Field>
          <Field label="Kênh"><select value={channel} onChange={(e) => setChannel(e.target.value as ChannelKind)}>{(['facebook_group', 'facebook_page', 'zalo_personal', 'tiktok'] as ChannelKind[]).map((k) => <option key={k} value={k}>{CHANNEL_LABELS[k]}</option>)}</select></Field>
        </div>
        <Btn variant="primary" style={{ marginTop: '.75rem' }} onClick={() => { const r = run((d, c) => createContent(d, c, { purpose: 'OWNER_ACQUISITION', propertyId: null, channelKind: channel, ownerArea: area, ownerType: type, style: tone }), 'Đã tạo bản nháp tìm chính chủ'); if (r) nav(`/marketing/review/${r.content.id}`); }}>Tạo bản nháp</Btn>
      </Card>
      <Card title={`Bài tìm nguồn (${list.length})`}><ContentTable contents={list} /></Card>
    </>
  );
}

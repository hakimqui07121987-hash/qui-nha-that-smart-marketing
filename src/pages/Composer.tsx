import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Issues, Modal, Thumb, copyText, download, KeyVal, Tabs } from '../ui/kit';
import type { Asset, ChannelKind, Content, ContentVersion, Property, VideoScript } from '../domain/types';
import { Icon } from '../ui/icons';
import { Panel, Photo, PropPhoto, Pill, ChannelCell, MoreMenu, FilterSelect, coverAsset, type Tone } from '../ui/shared';
import {
  CHANNEL_LABELS, CHANNEL_LIMITS, STYLES, createContent, createFacebookPair, latestVersion, editContent, validateVersion, approveVersion, rejectVersion,
  submitForReview, createVariants, generateSaleDraft, verifiedPriceDrop, findPrices, regenerateFromCurrent, makeHeadlines, makeHashtags, dedupeHashtags, markdownToSafeHtml, archiveContent, activeApprovalFor, getVersion,
} from '../domain/content';
import { verificationStatus, snapshotAt, publicFacts, FACT_LABELS, AREAS, PROPERTY_TYPES } from '../domain/property';
import { formatTy, fmtDateTime, formatVnd } from '../domain/util';

const TARGET_CHANNELS: [ChannelKind | 'facebook_pair', string][] = [
  ['facebook_page', 'Facebook mẫu (Fanpage)'], ['facebook_pair', 'Facebook Fanpage + Nhóm (2 bản)'], ['facebook_group', 'Nhóm Facebook'], ['zalo_personal', 'Zalo nhật ký'],
  ['zalo_oa', 'Zalo OA'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['website', 'Website'], ['classifieds', 'Tin BĐS'],
];

/** Kiểm tra nhanh dữ kiện trong văn bản so với dữ liệu nhà (hiển thị ngay khi soạn; kiểm duyệt đầy đủ ở bước Gửi duyệt). */
function quickChecks(text: string, p: Property | undefined, assets: Asset[]) {
  const prices = findPrices(text).map((x) => x.value).filter((x): x is number => x !== null);
  const price = !p || p.priceVnd === null ? 'na' : !prices.length ? 'none' : prices.every((x) => x === p.priceVnd) ? 'ok' : 'bad';
  const areas = Array.from(text.matchAll(/(\d+(?:[.,]\d+)?)\s*m(?:²|2)(?![\w])/gi)).map((m) => parseFloat(m[1].replace(',', '.')));
  const area = !p || p.landM2 === null ? 'na' : !areas.length ? 'none' : areas.every((a) => Math.abs(a - p.landM2!) < 0.01) ? 'ok' : 'bad';
  const imgs = assets.filter((a) => a.type === 'IMAGE');
  const image = !imgs.length ? 'none' : imgs.some((a) => a.status === 'APPROVED' && ['OWNED', 'OWNER_CONSENT'].includes(a.rightsStatus)) ? 'ok' : 'pending';
  return { price, area, image };
}

function RichText({ value, onChange, disabled, label }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const hist = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const [, force] = useState(0);
  const set = (v: string) => { hist.current.past.push(value); hist.current.future = []; onChange(v); force((x) => x + 1); };
  const wrap = (l: string, r = l) => {
    const el = ref.current; if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    set(value.slice(0, s) + l + value.slice(s, e) + r + value.slice(e));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + l.length, e + l.length); });
  };
  const lines = (fn: (line: string, i: number) => string) => {
    const el = ref.current; if (!el) return;
    const s = value.lastIndexOf('\n', el.selectionStart - 1) + 1;
    let e = value.indexOf('\n', el.selectionEnd); if (e < 0) e = value.length;
    set(value.slice(0, s) + value.slice(s, e).split('\n').map(fn).join('\n') + value.slice(e));
  };
  const undo = () => { const p = hist.current.past.pop(); if (p === undefined) return; hist.current.future.push(value); onChange(p); force((x) => x + 1); };
  const redo = () => { const f = hist.current.future.pop(); if (f === undefined) return; hist.current.past.push(value); onChange(f); force((x) => x + 1); };
  const tool = (icon: string, title: string, on: () => void, dis = false) => <button type="button" title={title} aria-label={title} disabled={disabled || dis} onClick={on}><Icon name={icon} size={19} /></button>;
  return (
    <div className="rte">
      <div className="rte-bar" role="toolbar" aria-label="Định dạng nội dung">
        {tool('bold', 'In đậm', () => wrap('**'))}
        {tool('italic', 'In nghiêng', () => wrap('_'))}
        {tool('underline', 'Gạch chân', () => wrap('__'))}
        <span className="sep" />
        {tool('listBul', 'Danh sách gạch đầu dòng', () => lines((l) => (l.startsWith('• ') ? l.slice(2) : `• ${l}`)))}
        {tool('listNum', 'Danh sách đánh số', () => lines((l, i) => (/^\d+\. /.test(l) ? l.replace(/^\d+\. /, '') : `${i + 1}. ${l}`)))}
        <span className="sep" />
        {tool('undo', 'Hoàn tác', undo, !hist.current.past.length)}
        {tool('redo', 'Làm lại', redo, !hist.current.future.length)}
      </div>
      <textarea ref={ref} value={value} disabled={disabled} aria-label={label} onChange={(e) => set(e.target.value)} />
    </div>
  );
}

const CHECK_PILL: Record<string, [Tone, string]> = { ok: ['green', 'Khớp'], bad: ['red', 'Chưa khớp'], none: ['amber', 'Chưa nêu'], na: ['gray', 'Thiếu dữ liệu'], pending: ['amber', 'Chờ duyệt'] };

export function ComposerPage() {
  const { db, now, run } = useStore();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const editing = db.contents.find((c) => c.id === sp.get('content'));
  const editingV = editing ? latestVersion(db, editing.id) : null;
  const choices = db.properties.filter((p) => p.status !== 'STOPPED' && p.status !== 'ARCHIVED' && !p.mergedInto).sort((a, b) => a.code.localeCompare(b.code));
  const [pid, setPid] = useState(editing?.propertyId ?? sp.get('property') ?? choices[0]?.id ?? '');
  const [channel, setChannel] = useState<ChannelKind | 'facebook_pair'>(editing?.channelKind ?? 'facebook_page');
  const [style, setStyle] = useState(editing?.variantStyle ?? 'ngan_gon');
  const [audience, setAudience] = useState(editing?.audience ?? 'Gia đình cần nhà ở thật');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [gen, setGen] = useState(0);
  const [filter, setFilter] = useState('');
  useEffect(() => { if (editing?.propertyId) setPid(editing.propertyId); if (editing) { setChannel(editing.channelKind); setStyle(editing.variantStyle); setAudience(editing.audience); } }, [editing?.id]);
  const p = db.properties.find((x) => x.id === pid);
  const vs = p ? verificationStatus(db, p, now) : null;
  const assets = db.assets.filter((a) => a.propertyId === pid && a.type === 'IMAGE');
  // Nạp nội dung: từ bản đang sửa, hoặc sinh bản nháp (chưa lưu) từ dữ liệu nhà đã xác minh + mẫu DNA.
  useEffect(() => {
    if (editingV) { setTitle(editingV.title); setBody(editingV.body); setTags(editingV.hashtags); return; }
    if (!p) { setTitle(''); setBody(''); setTags([]); return; }
    const d = generateSaleDraft(publicFacts(p), channel === 'facebook_pair' ? 'facebook_page' : channel, style, audience, db.brand, verifiedPriceDrop(p));
    setTitle(d.title); setBody(d.body); setTags(d.hashtags);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingV?.id, pid, gen]);
  const dirtyEdit = !!editingV && (title !== editingV.title || body !== editingV.body || tags.join(' ') !== editingV.hashtags.join(' '));
  const checks = quickChecks(`${title}\n${body}`, p, assets);
  const cover = coverAsset(db, pid);
  const firstLine = [p?.priceVnd != null ? formatTy(p.priceVnd) : null, p?.landM2 != null ? `${p.landM2} m²` : null, p?.bedrooms != null ? `${p.bedrooms} PN` : null].filter(Boolean).join(' · ');
  const persist = (): string | null => {
    if (editing && editingV) {
      if (!dirtyEdit) return editing.id;
      const r = run((d, c) => editContent(d, c, editing.id, { title, body, hashtags: tags }, editingV.id), (nv) => (nv.id === editingV.id ? 'Đã lưu nháp' : `Đã lưu thành phiên bản r${nv.versionNo}`));
      return r ? editing.id : null;
    }
    if (!p) return null;
    const r = run((d, c) => {
      if (channel === 'facebook_pair') {
        const pair = createFacebookPair(d, c, p.id, style, audience);
        editContent(d, c, pair[0].content.id, { title, body, hashtags: tags });
        return pair[0].content;
      }
      return createContent(d, c, { purpose: 'SALE', propertyId: p.id, channelKind: channel, style, audience, draft: { title, body, hashtags: tags } }).content;
    }, (c) => `Đã lưu nháp ${c.code}${channel === 'facebook_pair' ? ' (kèm bản cho Nhóm)' : ''} – chưa duyệt`);
    if (r) { setSp({ content: r.id }); return r.id; }
    return null;
  };
  const sendReview = () => {
    const id = persist(); if (!id) return;
    const ok = run((d, c) => { const lv = latestVersion(d, id); if (lv.status === 'DRAFT') submitForReview(d, c, lv.id); return lv; }, 'Đã gửi duyệt');
    if (ok) nav(`/marketing/review/${id}`);
  };
  const contents = db.contents.filter((c) => !filter || latestVersion(db, c.id).status === filter);
  const locked = !!editing?.locked || (!!editingV && !['DRAFT', 'REVIEW_PENDING', 'APPROVED'].includes(editingV.status));
  return (
    <>
      <PageHeader title="Soạn tin AI" id="S10" desc={editing && editingV ? <>Đang sửa <Link to={`/marketing/review/${editing.id}`}>{editing.code}</Link> · r{editingV.versionNo} · <Badge s={editingV.status} /> · <Link to="/marketing/composer">Soạn bài mới</Link></> : undefined}
        actions={<>
          <Btn className="btn-lg" disabled={!p || locked || (!!editing && !dirtyEdit)} onClick={persist}><Icon name="file" size={20} />Lưu nháp</Btn>
          <Btn variant="primary" className="btn-lg" disabled={!p || locked} onClick={sendReview}><Icon name="send" size={20} />Gửi duyệt</Btn>
        </>} />
      <div className="compose">
        <Panel title="Nguồn nhà">
          <div className="stack">
            {!editing && <Field label="Chọn căn"><select value={pid} onChange={(e) => setPid(e.target.value)}>
              {choices.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.area} · {formatTy(x.priceVnd)}{verificationStatus(db, x, now).eligible ? '' : ' (chưa đạt xác minh)'}</option>)}
            </select></Field>}
            {p && <div className="src-card">
              <PropPhoto db={db} propertyId={p.id} w={128} h={128} />
              <div className="facts">
                <Link className="code" to={`/marketing/properties/${p.id}`}>{p.code}</Link>
                <span><Icon name="pin" size={18} />{p.area}</span>
                <span><Icon name="tag" size={18} />{formatTy(p.priceVnd)}</span>
                <span><Icon name="area" size={18} />{p.landM2 ?? '?'} m²</span>
                <span><Icon name="bed" size={18} />{p.bedrooms ?? '?'} PN</span>
                <span><Icon name="road" size={18} />Hẻm {p.alleyMinM != null ? `${p.alleyMinM.toLocaleString('vi-VN')}m` : '?'}</span>
              </div>
            </div>}
            {vs && !vs.eligible && <div className="banner banner-warn small">Chưa đạt cổng xác minh: có thể soạn nháp nhưng không duyệt được. {vs.blockingReasons[0]}</div>}
            <Field label="Kênh đăng mục tiêu"><select value={channel} disabled={!!editing} onChange={(e) => setChannel(e.target.value as ChannelKind | 'facebook_pair')}>{TARGET_CHANNELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Phong cách / giọng điệu"><select value={style} disabled={!!editing} onChange={(e) => setStyle(e.target.value)}>{Object.entries(STYLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Khách hướng tới"><input value={audience} disabled={!!editing} onChange={(e) => setAudience(e.target.value)} /></Field>
            <Btn variant="primary" className="btn-lg" disabled={!p || !!editing} onClick={() => setGen((g) => g + 1)}><Icon name="sparkles" size={20} />Tạo bản nháp</Btn>
            <p className="small muted" style={{ margin: 0 }}>Bản demo sinh nội dung từ dữ liệu đã xác minh và mẫu DNA Quí Nhà Thật, chưa gọi dịch vụ AI. Không thêm dữ kiện; thiếu thì để trống.</p>
          </div>
        </Panel>
        <Panel title="Nội dung tin">
          <div className="stack" style={{ height: 'calc(100% - 3rem)' }}>
            <Field label="Tiêu đề"><input value={title} disabled={locked} onChange={(e) => setTitle(e.target.value)} /></Field>
            <RichText value={body} onChange={setBody} disabled={locked} label="Nội dung tin" />
            <Field label="Hashtag" hint="Cách nhau bằng dấu cách"><input value={tags.join(' ')} disabled={locked} onChange={(e) => setTags(e.target.value.split(/\s+/).filter(Boolean))} /></Field>
            <div className="small muted">{body.length}/{CHANNEL_LIMITS[channel === 'facebook_pair' ? 'facebook_page' : channel]} ký tự</div>
          </div>
        </Panel>
        <Panel title="Xem trước bài đăng" actions={<span className="ai-chip">AI mô phỏng</span>}>
          <div className="post-pv">
            <h4>{title || 'Chưa có tiêu đề'}</h4>
            {firstLine && <div className="pv-line">• {firstLine}</div>}
            <div className="pv-tags">{tags.join(' ')}</div>
            <Photo asset={cover} w="100%" h={260} />
          </div>
          <div className="checks">
            <h3>Kiểm tra dữ kiện</h3>
            <div className="check-row"><Icon name="tag" size={20} />Giá khớp <Pill tone={CHECK_PILL[checks.price][0]} icon={checks.price === 'ok' ? 'check' : undefined}>{CHECK_PILL[checks.price][1]}</Pill></div>
            <div className="check-row"><Icon name="area" size={20} />Diện tích khớp <Pill tone={CHECK_PILL[checks.area][0]} icon={checks.area === 'ok' ? 'check' : undefined}>{CHECK_PILL[checks.area][1]}</Pill></div>
            <div className="check-row"><Icon name="image" size={20} />Ảnh {checks.image === 'ok' ? 'đã duyệt' : 'chờ duyệt'} <Pill tone={checks.image === 'ok' ? 'green' : 'amber'}>{checks.image === 'ok' ? 'Đạt' : checks.image === 'none' ? 'Chưa có ảnh' : 'Chờ duyệt'}</Pill></div>
          </div>
        </Panel>
      </div>
      <div className="sub-links" style={{ marginTop: '1.2rem' }}>
        <Link to="/marketing/scripts">Kịch bản TikTok/YouTube</Link>
        <Link to="/marketing/owner-campaign">Bài tìm nguồn chính chủ</Link>
        <Link to="/marketing/batch">Chuẩn bị đăng nhiều tin</Link>
      </div>
      <Panel title={`Nội dung đã soạn (${contents.length})`} actions={<FilterSelect value={filter} onChange={setFilter} options={[['', 'Tất cả trạng thái'], ['DRAFT', 'Bản nháp'], ['REVIEW_PENDING', 'Chờ duyệt'], ['APPROVED', 'Đã duyệt'], ['SUPERSEDED', 'Thay thế'], ['ARCHIVED', 'Lưu trữ']]} className="fsel-auto" />}>
        <ContentTable contents={contents} />
      </Panel>
    </>
  );
}

export function ContentTable({ contents }: { contents: Content[] }) {
  const { db } = useStore();
  if (!contents.length) return <Empty>Chưa có nội dung.</Empty>;
  return (
    <div className="table-wrap"><table className="dtable"><thead><tr><th>Mã</th><th>Nhà</th><th>Kênh</th><th>Tiêu đề</th><th>Phiên bản</th><th>Trạng thái</th><th aria-label="Thao tác" /></tr></thead><tbody>
      {contents.map((c) => { const v = latestVersion(db, c.id); const p = db.properties.find((x) => x.id === c.propertyId); return (
        <tr key={c.id}>
          <td><Link className="code-link" to={`/marketing/review/${c.id}`}>{c.code}</Link><div className="small muted">{c.purpose === 'SALE' ? 'Bán nhà' : c.purpose === 'OWNER_ACQUISITION' ? 'Tìm chính chủ' : 'Kiến thức'}{c.variantOf ? ' · biến thể' : ''}</div></td>
          <td>{p?.code ?? '—'}</td>
          <td><ChannelCell kind={c.channelKind} label={CHANNEL_LABELS[c.channelKind]} /></td>
          <td style={{ maxWidth: 340 }}>{v.title}</td>
          <td>r{v.versionNo}</td>
          <td><Badge s={v.status} />{v.stale && <> <Badge s="STALE" label="Dữ liệu cũ" /></>}{c.locked && <> <Badge s="STOPPED" label="Khóa" /></>}</td>
          <td><MoreMenu items={[{ label: 'Kiểm duyệt', to: `/marketing/review/${c.id}` }, ...(v.status === 'DRAFT' && !c.locked && c.purpose === 'SALE' ? [{ label: 'Sửa trong Soạn tin', to: `/marketing/composer?content=${c.id}` }] : []), { label: 'Xem trước theo kênh', to: `/marketing/contents/${c.id}/preview` }]} /></td>
        </tr>); })}
    </tbody></table></div>
  );
}

type Cat = 'facts' | 'image' | 'security' | 'content';
const PRICE_CODES = ['PRICE_MISMATCH', 'PRICE_NOT_SHOWN', 'UNVERIFIED_PRICE_DROP', 'INTERNAL_PRICE'];
function catOf(code: string): Cat | 'price' {
  if (PRICE_CODES.includes(code)) return 'price';
  if (/^(AREA_|BEDROOM_|VERIFICATION|PROPERTY_|CONTENT_LOCKED|DRAWBACKS)/.test(code)) return 'facts';
  if (/^(ASSET_|NO_MEDIA|FOOTAGE)/.test(code)) return 'image';
  if (/^PII_/.test(code)) return 'security';
  return 'content';
}
const CATS: { key: Cat; label: string; desc: string; icon: string }[] = [
  { key: 'facts', label: 'Dữ kiện', desc: 'Diện tích, số phòng, xác minh, nhược điểm', icon: 'database' },
  { key: 'image', label: 'Hình ảnh', desc: 'Ảnh đúng căn, có quyền sử dụng, đã duyệt', icon: 'image' },
  { key: 'security', label: 'Bảo mật', desc: 'Không lộ SĐT chủ/khách, CCCD, địa chỉ chi tiết', icon: 'shield' },
  { key: 'content', label: 'Nội dung', desc: 'Từ cấm, lời kêu gọi, độ dài, định dạng', icon: 'file' },
];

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
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [varOpen, setVarOpen] = useState(false);
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  useEffect(() => { setDraft({}); setConfirm(false); if (v?.status === 'DRAFT') setEditOpen(true); }, [v?.id]);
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
  const save = () => run((d, ctx) => editContent(d, ctx, c.id, draft, v.id), (nv) => nv.id === v.id ? 'Đã lưu bản nháp' : `Đã tạo phiên bản r${nv.versionNo} – bản duyệt cũ mất hiệu lực`);
  const limit = CHANNEL_LIMITS[c.channelKind];
  const blocks = val.issues.filter((i) => i.severity === 'BLOCK');
  const warns = val.issues.filter((i) => i.severity === 'WARN');
  const priceIssues = val.issues.filter((i) => catOf(i.code) === 'price');
  const priceBlock = priceIssues.find((i) => i.severity === 'BLOCK');
  const crmPrice = snap?.facts.priceVnd ?? p?.priceVnd ?? null;
  const postPrices = findPrices(`${v.title}\n${v.body}`).map((x) => x.value).filter((x): x is number => x !== null);
  const postPrice = postPrices.find((x) => x !== crmPrice) ?? postPrices[0] ?? null;
  const priceOk = postPrice !== null && postPrice === crmPrice;
  const cover = db.assets.find((a) => a.id === v.coverAssetId) ?? coverAsset(db, c.propertyId);
  const bodyNoPrice = v.body.split('\n').filter((l) => !/^\s*(💰\s*)?giá\b/i.test(l)).join('\n').trim();
  const statusPill = v.status === 'REVIEW_PENDING' ? (val.ok ? <Pill tone="blue">Chờ duyệt</Pill> : <Pill tone="amber">Chờ chỉnh sửa</Pill>)
    : v.status === 'DRAFT' ? <Pill tone="gray">Bản nháp</Pill> : v.status === 'APPROVED' ? <Pill tone="green">Đã duyệt</Pill> : <Badge s={v.status} />;
  const canDecide = ['DRAFT', 'REVIEW_PENDING'].includes(v.status) && !c.locked;
  return (
    <>
      <PageHeader title="Kiểm duyệt bài đăng" id="S15" badge={statusPill}
        desc={<>{c.code} · {CHANNEL_LABELS[c.channelKind]} · {p ? <Link to={`/marketing/properties/${p.id}`}>{p.code}</Link> : 'không gắn nhà'}</>}
        actions={<>
          <Link className="btn" to={`/marketing/contents/${c.id}/preview`}><Icon name="eye" size={19} />Xem trước theo kênh</Link>
          {c.purpose === 'SALE' && <Btn onClick={() => setVarOpen(true)}>Biến thể…</Btn>}
          {v.status === 'APPROVED' && <Link className="btn btn-primary" to={`/marketing/calendar/new?version=${v.id}`}><Icon name="calendar" size={19} />Lên lịch</Link>}
        </>} />
      {v.stale && <div className="banner banner-err">Dữ liệu nhà đã thay đổi sau khi soạn (bản này theo r{v.snapshotRevision}, hiện r{p?.revision}). <Btn small onClick={() => run((d, ctx) => regenerateFromCurrent(d, ctx, c.id), (nv) => `Đã tạo r${nv.versionNo} theo dữ liệu mới – cần duyệt lại`)}>Tạo lại theo dữ liệu mới</Btn></div>}
      {c.locked && <div className="banner banner-err">Nội dung đã khóa vì nhà dừng quảng bá. Chỉ xem lịch sử.</div>}
      {v.status === 'APPROVED' && ap && <div className="banner banner-ok">Đã duyệt lúc {fmtDateTime(ap.decidedAt)} · phạm vi {ap.scopeTargetIds.length} đích · phiên bản bất biến. Sửa sẽ tạo r{v.versionNo + 1} và phải duyệt lại.</div>}
      <div className="review-layout">
        <Panel title="Bản xem trước bài đăng" actions={<span className="meta-chip">Phiên bản: r{v.versionNo} | Người gửi: {db.user.name.replace(/\s*\(demo\)/i, '')}</span>}>
          <div className="listing">
            <h3>{v.title}</h3>
            <Photo asset={cover} />
            <div className="l-body">{bodyNoPrice}</div>
            {p && <div className="l-specs">
              <span><Icon name="area" size={20} />{snap?.facts.landM2 ?? p.landM2 ?? '?'} m²</span>
              <span><Icon name="bed" size={20} />{snap?.facts.bedrooms ?? p.bedrooms ?? '?'} PN</span>
              <span><Icon name="road" size={20} />Hẻm {(snap?.facts.alleyMinM ?? p.alleyMinM)?.toLocaleString('vi-VN') ?? '?'}m</span>
            </div>}
            {c.purpose === 'SALE' && <div className={`l-price ${priceOk ? 'ok' : ''}`}><Icon name="tag" size={24} />Giá: <b>{postPrice !== null ? formatTy(postPrice) : 'chưa nêu'}</b></div>}
            {v.hashtags.length > 0 && <p className="small" style={{ color: 'var(--g-700)', marginBottom: 0 }}>{v.hashtags.join(' ')}</p>}
          </div>
        </Panel>
        <Panel title="Kết quả kiểm tra">
          {priceBlock ? (
            <div className="alert-big"><Icon name="alertTri" size={44} /><div><strong>Giá chưa khớp</strong><span>{priceBlock.reason}</span></div></div>
          ) : blocks.length ? (
            <div className="alert-big"><Icon name="alertTri" size={44} /><div><strong>{blocks.length} lỗi cần sửa</strong><span>{blocks[0].reason}</span></div></div>
          ) : warns.length ? (
            <div className="alert-big warn"><Icon name="alertCircle" size={44} /><div><strong>Cần rà soát</strong><span>Không có lỗi chặn; còn {warns.length} mục nên xem lại trước khi duyệt.</span></div></div>
          ) : (
            <div className="alert-big ok"><Icon name="checkCircle" size={44} /><div><strong>Đạt kiểm tra tự động</strong><span>Dữ kiện, ảnh, bảo mật và nội dung đều đạt.</span></div></div>
          )}
          {c.purpose === 'SALE' && <div className="price-cmp">
            <div className="price-box"><span className="pb-ic"><Icon name="database" size={26} /></span><div>Giá trong CRM<b>{formatTy(crmPrice)}</b></div></div>
            <div className={`price-box ${priceOk ? '' : 'bad'}`}><span className="pb-ic"><Icon name="file" size={26} /></span><div>Giá trong bài<b>{postPrice !== null ? formatTy(postPrice) : 'Chưa nêu'}</b></div></div>
          </div>}
          <div className="sev-sum">
            <span className="s-red"><Icon name="alertCircle" size={22} />{blocks.length} lỗi nghiêm trọng</span>
            <span className="bar-sep" />
            <span className="s-amb"><Icon name="alertTri" size={22} />{warns.length} mục cần rà soát</span>
          </div>
          {CATS.map((k) => {
            const its = val.issues.filter((i) => catOf(i.code) === k.key);
            const res = its.some((i) => i.severity === 'BLOCK') ? 'bad' : its.length ? 'warn' : 'ok';
            const open = openCat === k.key;
            return (
              <div key={k.key}>
                <button type="button" className="rv-cat" aria-expanded={its.length ? open : undefined} onClick={() => its.length && setOpenCat(open ? null : k.key)}>
                  <span className="c-ic"><Icon name={k.icon} size={24} /></span>
                  <span><strong>{k.label}</strong><span className="c-desc">{k.desc}</span></span>
                  <span className={`c-res ${res}`}>{res === 'ok' ? <><Icon name="checkCircle" size={20} />Đạt</> : res === 'warn' ? <><Icon name="alertTri" size={20} />Cần rà soát</> : <><Icon name="alertCircle" size={20} />Không đạt</>}{its.length > 0 && <Icon name={open ? 'chevronDown' : 'chevronRight'} size={18} />}</span>
                </button>
                {open && <div style={{ margin: '-.3rem 0 .8rem' }}><Issues issues={its} /></div>}
              </div>
            );
          })}
          {canDecide && v.status === 'REVIEW_PENDING' && <div className="rv-actions">
            <Btn variant="primary" onClick={() => setRejectOpen(true)}><Icon name="refresh" size={20} />Gửi lại chỉnh sửa</Btn>
            <Btn className="btn-disabled-soft" disabled={!val.ok || dirty} title={val.ok ? 'Chọn phạm vi đăng và xác nhận' : 'Còn lỗi nghiêm trọng – chưa thể phê duyệt'} onClick={() => setApproveOpen(true)}><Icon name="checkCircle" size={20} />Phê duyệt</Btn>
          </div>}
          {canDecide && v.status === 'DRAFT' && <div className="rv-actions">
            <Btn variant="primary" disabled={v.stale || dirty} onClick={() => run((d, ctx) => submitForReview(d, ctx, v.id), 'Đã gửi duyệt')}><Icon name="send" size={20} />Gửi duyệt</Btn>
            <Btn className="btn-disabled-soft" disabled={!val.ok || dirty} onClick={() => setApproveOpen(true)}><Icon name="checkCircle" size={20} />Phê duyệt</Btn>
          </div>}
          {v.status === 'APPROVED' && <div className="rv-actions"><Link className="btn btn-primary" to={`/marketing/calendar/new?version=${v.id}`}><Icon name="calendar" size={20} />Lên lịch đăng</Link><Btn onClick={() => setEditOpen(true)}><Icon name="pencil" size={20} />Sửa (tạo bản mới)</Btn></div>}
        </Panel>
      </div>

      <details className="panel mt" open={editOpen} onToggle={(e) => setEditOpen((e.target as HTMLDetailsElement).open)}>
        <summary className="panel-head" style={{ cursor: 'pointer' }}><h2>Chỉnh sửa nội dung, đối chiếu dữ kiện & lịch sử phiên bản</h2></summary>
        <div className="grid g2">
          <Card title="Nội dung phiên bản" actions={<span className={`small ${cur.body.length > limit ? 'err-text' : 'muted'}`}>{cur.body.length}/{limit} ký tự</span>}>
            <div className="stack">
              <Field label="Tiêu đề"><input value={cur.title} disabled={c.locked} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
              {cur.headlines.length > 0 && <div className="small"><span className="muted">Gợi ý tiêu đề:</span> {cur.headlines.map((h) => <button key={h} className="chip" onClick={() => setDraft({ ...draft, title: h })} disabled={c.locked}>{h}</button>)}
                {p && snap && <Btn small variant="ghost" onClick={() => setDraft({ ...draft, headlines: makeHeadlines(snap.facts, 5) })}>Tạo 5 tiêu đề</Btn>}</div>}
              <Field label="Nội dung"><textarea rows={12} value={cur.body} disabled={c.locked} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></Field>
              <Field label="Hashtag">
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
                <span className="grow" />
                <Btn variant="danger" small onClick={() => { if (run((d, ctx) => archiveContent(d, ctx, c.id), 'Đã lưu trữ')) nav('/marketing/composer'); }}>Lưu trữ</Btn>
              </div>
            </div>
          </Card>
          <div>
            {snap && <Card title={`Đối chiếu dữ kiện (dữ liệu nhà r${snap.revision})`}>
              <div className="table-wrap"><table><thead><tr><th>Trường</th><th>Giá trị đã xác minh</th><th>Dùng</th></tr></thead><tbody>
                {(['priceVnd', 'landM2', 'bedrooms', 'bathrooms', 'floors', 'alleyMinM', 'legalSummary', 'drawbacks'] as const).map((k) => <tr key={k}><td>{FACT_LABELS[k]}</td><td>{k === 'priceVnd' ? formatVnd(snap.facts.priceVnd) : snap.facts[k] === null || snap.facts[k] === '' ? <span className="muted">null</span> : String(snap.facts[k])}</td><td>{cur.usedFactIds.includes(`${snap.facts.code}.${k}`) ? '✓' : cur.missingFields.includes(k) ? <span className="warn-text">thiếu</span> : '—'}</td></tr>)}
              </tbody></table></div>
              {cur.warnings.map((w) => <p key={w} className="warn-text small">⚠️ {w}</p>)}
            </Card>}
            <Card title="Lịch sử phiên bản">
              {versions.map((x) => <div key={x.id} className="row gap wrap small" style={{ padding: '.25rem 0' }}><strong>r{x.versionNo}</strong><Badge s={x.status} />{x.stale && <Badge s="STALE" label="cũ" />}<span className="muted">{fmtDateTime(x.createdAt)} · dữ liệu nhà r{x.snapshotRevision ?? '—'} · {x.contentHash.slice(0, 8)}</span>{x.rejectReason && <span className="err-text">Lý do: {x.rejectReason}</span>}</div>)}
            </Card>
          </div>
        </div>
      </details>

      <Modal open={approveOpen} onClose={() => setApproveOpen(false)} title={`Phê duyệt phiên bản r${v.versionNo}`} footer={<>
        <Btn onClick={() => setApproveOpen(false)}>Hủy</Btn>
        <Btn variant="primary" disabled={!val.ok || !confirm || dirty || !scope.length} onClick={() => { if (run((d, ctx) => approveVersion(d, ctx, v.id, { validationDigest: val.digest, scopeTargetIds: scope, confirm }), 'Đã duyệt phiên bản – có thể lên lịch')) setApproveOpen(false); }}>Phê duyệt</Btn>
      </>}>
        <Field label="Phạm vi đích được phép đăng">
          <div className="stack">{db.targets.filter((t) => t.active).map((t) => <label key={t.id} className="check"><input type="checkbox" checked={scope.includes(t.id)} onChange={(e) => setScope(e.target.checked ? [...scope, t.id] : scope.filter((x) => x !== t.id))} />{t.displayName} <Badge s={t.mode} />{!compatible(c.channelKind, t.platform) && <span className="muted small">(khác kênh soạn)</span>}</label>)}</div>
        </Field>
        {!val.ok && <div className="banner banner-err small">Phạm vi đã chọn còn lỗi chặn – xem kết quả kiểm tra.</div>}
        <label className="check" style={{ marginTop: '.6rem' }}><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Tôi đã đọc toàn bộ nội dung, đối chiếu dữ kiện và ảnh. Duyệt đúng phiên bản r{v.versionNo} (mã {v.contentHash.slice(0, 8)}).</label>
      </Modal>
      <Modal open={rejectOpen} onClose={() => setRejectOpen(false)} title="Gửi lại chỉnh sửa" footer={<><Btn onClick={() => setRejectOpen(false)}>Hủy</Btn><Btn variant="primary" disabled={!reason.trim()} onClick={() => { if (run((d, ctx) => rejectVersion(d, ctx, v.id, reason), (nv) => `Đã gửi lại – tạo bản nháp r${nv.versionNo} để sửa`)) { setRejectOpen(false); setReason(''); setEditOpen(true); } }}>Gửi lại</Btn></>}>
        <p className="small muted">Phiên bản r{v.versionNo} sẽ bị từ chối và hệ thống tạo bản nháp r{v.versionNo + 1} để sửa.</p>
        <Field label="Cần sửa gì (bắt buộc)"><textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={priceBlock ? `Sửa giá trong bài về đúng ${formatTy(crmPrice)} theo CRM` : ''} /></Field>
        {priceBlock && !reason && <Btn small variant="ghost" onClick={() => setReason(`Sửa giá trong bài về đúng ${formatTy(crmPrice)} theo CRM`)}>Dùng gợi ý</Btn>}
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

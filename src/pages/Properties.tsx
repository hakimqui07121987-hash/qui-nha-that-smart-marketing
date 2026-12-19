import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Modal, KeyVal, Confirm, Thumb, Tabs, STATUS_VI, download } from '../ui/kit';
import { Icon } from '../ui/icons';
import { PropPhoto, Pill, MoreMenu, FilterSelect, SearchBox } from '../ui/shared';
import { verifyPill, canCreatePost } from './common';
import type { Property, PropertyQuery, PublicFacts, VerificationItemKey, StopReason } from '../domain/types';
import {
  AREAS, PROPERTY_TYPES, SEGMENT, queryProperties, verificationStatus, VERIFICATION_ITEMS, submitVerification, applyPropertyChange, createProperty,
  previewSync, applySync, simulateCrmChange, computePriority, stopMarketing, stopLabel, FACT_LABELS, publicFacts,
} from '../domain/property';
import { formatTy, fmtDateTime, fmtDate, parsePriceVnd, parseNum, uid, isoToVnLocal, vnLocalToIso, addDays, formatVnd, audit, toCsv } from '../domain/util';
import { CHANNEL_LABELS, latestVersion } from '../domain/content';

const STATUSES = ['STAGING', 'PENDING_VERIFICATION', 'VERIFIED', 'STALE', 'STOPPED'];

const PAGE = 10;
const SEGMENTS: Record<string, [number | null, number | null]> = { core: [3_800_000_000, 6_500_000_000], up: [6_500_000_001, 12_000_000_000], premium: [12_000_000_001, null] };

export function PropertiesPage() {
  const { db, now, run } = useStore();
  const nav = useNavigate();
  const [q, setQ] = useState<PropertyQuery>({});
  const [segment, setSegment] = useState('');
  const [verify, setVerify] = useState('');
  const [adv, setAdv] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [addMenu, setAddMenu] = useState(false);
  const [filterName, setFilterName] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const seg = SEGMENTS[segment];
  const query: PropertyQuery = { ...q, priceMin: seg ? seg[0] : q.priceMin ?? null, priceMax: seg ? seg[1] : q.priceMax ?? null };
  const res = useMemo(() => queryProperties(db, query), [db, JSON.stringify(query)]);
  const all = [...res.matches, ...(segment ? [] : res.unknownPrice)].filter((p) => !p.mergedInto)
    .filter((p) => {
      if (!verify) return true;
      const ok = canCreatePost(db, p, now);
      return verify === 'ok' ? ok : verify === 'no' ? !ok && p.status !== 'STOPPED' : p.status === 'STOPPED';
    })
    .sort((a, b) => a.code.localeCompare(b.code));
  const pages = Math.max(1, Math.ceil(all.length / PAGE));
  const cur = Math.min(page, pages);
  const rows = all.slice((cur - 1) * PAGE, cur * PAGE);
  const setArea = (a: string) => setQ((x) => ({ ...x, areas: x.areas?.includes(a) ? x.areas.filter((y) => y !== a) : [...(x.areas ?? []), a] }));
  const allSel = rows.length > 0 && rows.every((p) => sel.includes(p.id));
  const exportSel = () => download('kho-nha-da-chon.csv', toCsv(db.properties.filter((p) => sel.includes(p.id)).map((p) => ({ ma: p.code, khu_vuc: p.area, loai: p.propertyType, gia: p.priceVnd ?? '', dien_tich: p.landM2 ?? '', pn: p.bedrooms ?? '', hem_m: p.alleyMinM ?? '', trang_thai: p.status }))), 'text/csv;charset=utf-8');
  return (
    <>
      <PageHeader title="Kho nhà marketing" id="S03"
        actions={<>
          <Btn className="btn-lg" onClick={() => setSyncOpen(true)}><Icon name="refresh" size={22} />Đồng bộ CRM</Btn>
          <div className="more">
            <button type="button" className="btn btn-create btn-lg" aria-haspopup="menu" aria-expanded={addMenu} onClick={() => setAddMenu((v) => !v)}><Icon name="plus" size={22} />Nhập nguồn</button>
            {addMenu && <div className="more-menu" role="menu" onMouseLeave={() => setAddMenu(false)}>
              <Link role="menuitem" to="/marketing/import">Nhập từ tệp CSV/Excel hoặc văn bản</Link>
              <button role="menuitem" type="button" onClick={() => { setAddMenu(false); setCreateOpen(true); }}>Thêm nhà thủ công</button>
              <Link role="menuitem" to="/marketing/duplicates">Xử lý nguồn trùng</Link>
              <Link role="menuitem" to="/marketing/properties/priority">Ưu tiên nguồn quảng bá</Link>
            </div>}
          </div>
        </>} />
      <div className="filters boxed">
        <SearchBox value={q.text ?? ''} onChange={(v) => { setQ({ ...q, text: v }); setPage(1); }} placeholder="Tìm mã nhà, khu vực" />
        <FilterSelect value={segment} onChange={(v) => { setSegment(v); setPage(1); }} options={[['', 'Phân khúc'], ['core', 'Lõi 3,8–6,5 tỷ'], ['up', 'Nâng cấp 6,5–12 tỷ'], ['premium', 'Chọn lọc trên 12 tỷ']]} />
        <FilterSelect value={q.status ?? ''} onChange={(v) => { setQ({ ...q, status: v || undefined }); setPage(1); }} options={[['', 'Tình trạng'], ...STATUSES.map((s) => [s, STATUS_VI[s] ?? s] as [string, string])]} />
        <FilterSelect value={verify} onChange={(v) => { setVerify(v); setPage(1); }} options={[['', 'Xác minh'], ['ok', 'Đạt cổng xác minh'], ['no', 'Chưa đạt / cần xác minh'], ['stop', 'Đã cọc / dừng']]} />
        <FilterSelect value={q.types?.[0] ?? ''} onChange={(v) => { setQ({ ...q, types: v ? [v] : [] }); setPage(1); }} options={[['', 'Loại nhà'], ...PROPERTY_TYPES.map((t) => [t, t] as [string, string])]} />
      </div>
      <div className="row between wrap" style={{ margin: '-.4rem 0 .8rem' }}>
        <button className="btn btn-ghost btn-sm" aria-expanded={adv} onClick={() => setAdv((v) => !v)}><Icon name="sliders" size={16} />Lọc nâng cao</button>
        {sel.length > 0 && <div className="row gap"><span className="small">Đã chọn <strong>{sel.length}</strong> nhà</span><Btn small onClick={exportSel}>Xuất CSV</Btn><Btn small variant="ghost" onClick={() => setSel([])}>Bỏ chọn</Btn></div>}
      </div>
      {adv && <Card className="mb">
        <div className="grid g4">
          <Field label="Hẻm tối thiểu (m)"><input type="number" min={0} step={0.5} value={q.alleyMin ?? ''} onChange={(e) => setQ({ ...q, alleyMin: e.target.value ? Number(e.target.value) : null })} /></Field>
          <Field label="Diện tích tối thiểu (m²)"><input type="number" min={0} value={q.landMin ?? ''} onChange={(e) => setQ({ ...q, landMin: e.target.value ? Number(e.target.value) : null })} /></Field>
          <Field label="Tag"><input value={q.tag ?? ''} onChange={(e) => setQ({ ...q, tag: e.target.value || undefined })} /></Field>
          <Field label="Lưu bộ lọc"><div className="row gap"><input placeholder="Tên bộ lọc" value={filterName} onChange={(e) => setFilterName(e.target.value)} aria-label="Tên bộ lọc" /><Btn small disabled={!filterName.trim()} onClick={() => run((d) => { d.savedFilters.push({ id: uid('flt'), name: filterName.trim(), query: { ...query } }); }, 'Đã lưu bộ lọc') && setFilterName('')}>Lưu</Btn></div></Field>
        </div>
        <div className="row gap wrap" style={{ marginTop: '.6rem' }}>
          <span className="small muted">Khu vực:</span>
          {AREAS.slice(0, 11).map((a) => <button key={a} className={`btn btn-sm ${q.areas?.includes(a) ? 'btn-primary' : ''}`} onClick={() => setArea(a)} aria-pressed={!!q.areas?.includes(a)}>{a}</button>)}
          <Btn small variant="ghost" onClick={() => { setQ({ areas: ['Tam Bình'], types: ['Nhà phố hẻm'] }); setSegment('core'); }}>Phân khúc lõi Tam Bình</Btn>
          <Btn small variant="ghost" onClick={() => { setQ({}); setSegment(''); setVerify(''); }}>Xóa lọc</Btn>
        </div>
        {db.savedFilters.length > 0 && <div className="row gap wrap" style={{ marginTop: '.5rem' }}>{db.savedFilters.map((f) => <span className="chip" key={f.id}><button style={{ color: 'var(--g-800)', border: 0, background: 'none', cursor: 'pointer' }} onClick={() => { setQ(f.query); setSegment(''); }}>{f.name}</button><button aria-label={`Xóa ${f.name}`} onClick={() => run((d) => { d.savedFilters = d.savedFilters.filter((x) => x.id !== f.id); })}>✕</button></span>)}</div>}
      </Card>}
      <section className="panel">
        {all.length === 0 ? <Empty>Không có nhà khớp bộ lọc.</Empty> : (
          <div className="table-wrap"><table className="dtable"><thead><tr>
            <th style={{ width: 44 }}><input type="checkbox" aria-label="Chọn tất cả trang này" checked={allSel} onChange={(e) => setSel(e.target.checked ? Array.from(new Set([...sel, ...rows.map((p) => p.id)])) : sel.filter((x) => !rows.some((p) => p.id === x)))} style={{ width: 20, height: 20 }} /></th>
            <th>Mã nhà</th><th>Hình ảnh</th><th>Khu vực</th><th>Giá chào</th><th>Diện tích</th><th>PN</th><th>Xác minh</th><th>Hành động</th>
          </tr></thead><tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td><input type="checkbox" aria-label={`Chọn ${p.code}`} checked={sel.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((x) => x !== p.id))} style={{ width: 20, height: 20 }} /></td>
                <td><Link className="code-link" to={`/marketing/properties/${p.id}`}>{p.code}</Link></td>
                <td><PropPhoto db={db} propertyId={p.id} w={130} h={76} /></td>
                <td>{p.area}</td>
                <td>{p.priceVnd === null ? <Pill tone="amber">Chưa có giá</Pill> : formatTy(p.priceVnd)}</td>
                <td>{p.landM2 ?? '?'} m²</td>
                <td>{p.bedrooms ?? '?'} PN</td>
                <td>{verifyPill(db, p, now)}</td>
                <td><div className="row gap">
                  {canCreatePost(db, p, now) ? <Link className="btn btn-primary btn-sm" style={{ minWidth: 104, minHeight: 38, fontSize: '1rem' }} to={`/marketing/composer?property=${p.id}`}>Tạo tin</Link> : <span style={{ minWidth: 104 }} />}
                  <MoreMenu items={[
                    { label: 'Xem chi tiết', to: `/marketing/properties/${p.id}` },
                    { label: 'Xác minh 7 mục', to: `/marketing/properties/${p.id}/verification` },
                    { label: 'Thư viện ảnh', to: `/marketing/media/images?property=${p.id}` },
                    { label: 'Dừng quảng bá…', to: `/marketing/properties/${p.id}/stop`, danger: true },
                  ]} />
                </div></td>
              </tr>
            ))}
          </tbody></table></div>
        )}
        <div className="row between wrap" style={{ marginTop: '1rem' }}>
          <span>Hiển thị {all.length ? (cur - 1) * PAGE + 1 : 0} – {Math.min(cur * PAGE, all.length)} trên {all.length} nhà</span>
          <div className="pager">
            <button aria-label="Trang trước" disabled={cur <= 1} onClick={() => setPage(cur - 1)}><Icon name="chevronLeft" size={20} /></button>
            {Array.from({ length: pages }, (_, i) => <button key={i} className={i + 1 === cur ? 'active' : ''} aria-current={i + 1 === cur ? 'page' : undefined} onClick={() => setPage(i + 1)}>{i + 1}</button>)}
            <button aria-label="Trang sau" disabled={cur >= pages} onClick={() => setPage(cur + 1)}><Icon name="chevronRight" size={20} /></button>
          </div>
        </div>
      </section>
      <SyncModal open={syncOpen} onClose={() => setSyncOpen(false)} />
      <CreatePropertyModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={(id) => nav(`/marketing/properties/${id}`)} />
    </>
  );
}

function SyncModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { db, run } = useStore();
  const pv = useMemo(() => previewSync(db), [db]);
  const [crmId, setCrmId] = useState('CRM-001');
  const [newPrice, setNewPrice] = useState('4,75 tỷ');
  const label: Record<string, string> = { CREATE: 'Tạo mới', UPDATE: 'Cập nhật', UNCHANGED: 'Không đổi', STOP: 'Dừng quảng bá', OLD_REVISION: 'Revision cũ – bỏ qua' };
  return (
    <Modal open={open} onClose={onClose} wide title="Đồng bộ kho nhà CRM (adapter demo)" footer={<><Btn onClick={onClose}>Đóng</Btn><Btn variant="primary" disabled={!pv.items.some((i) => ['CREATE', 'UPDATE', 'STOP'].includes(i.action))} onClick={() => run((d) => applySync(d, { now: new Date() }, pv.hash), (r) => `Đồng bộ xong: tạo ${r.created}, cập nhật ${r.updated}, dừng ${r.stopped}`)}>Áp dụng đồng bộ</Btn></>}>
      <div className="banner banner-info">SMART CRM 1.0 hiện là demo frontend, chưa có API dùng chung. Adapter demo đọc dữ liệu CRM giả lập; upsert theo CRM ID + revision, không ghi đè bằng bản nháp marketing. <span className="screen-id">S31 · FR-01</span></div>
      <div className="table-wrap"><table><thead><tr><th>CRM ID</th><th>Rev CRM</th><th>Mã</th><th>Giá CRM</th><th>Tình trạng</th><th>Hành động</th><th>Trường đổi</th></tr></thead><tbody>
        {pv.items.map((i) => <tr key={i.crm.crmPropertyId}><td>{i.crm.crmPropertyId}</td><td>r{i.crm.revision}</td><td>{i.crm.code}</td><td>{formatTy(i.crm.priceVnd)}</td><td>{i.crm.availability}</td><td><Badge s={i.action === 'UNCHANGED' ? 'DRAFT' : i.action === 'STOP' ? 'STOPPED' : 'QUEUED'} label={label[i.action]} /></td><td className="small">{i.changedFields.map((f) => FACT_LABELS[f] ?? f).join(', ')}</td></tr>)}
      </tbody></table></div>
      <h3>Giả lập thay đổi phía CRM</h3>
      <div className="row gap wrap">
        <select value={crmId} onChange={(e) => setCrmId(e.target.value)} style={{ width: 'auto' }} aria-label="Bản ghi CRM">{db.crmSource.map((c) => <option key={c.crmPropertyId}>{c.crmPropertyId}</option>)}</select>
        <input value={newPrice} onChange={(e) => setNewPrice(e.target.value)} style={{ width: 140 }} aria-label="Giá mới" />
        <Btn onClick={() => { const v = parsePriceVnd(newPrice); if (!v) return; run((d) => simulateCrmChange(d, crmId, { priceVnd: v }), `CRM ${crmId} đổi giá → ${formatTy(v)} (revision tăng). Bấm “Áp dụng đồng bộ”.`); }}>CRM đổi giá</Btn>
        <Btn onClick={() => run((d) => simulateCrmChange(d, crmId, { availability: 'SOLD' }), `CRM ${crmId} chuyển ĐÃ BÁN.`)}>CRM báo đã bán</Btn>
      </div>
    </Modal>
  );
}

const emptyForm = { code: '', crmPropertyId: '', title: '', area: 'Tam Bình', propertyType: 'Nhà phố hẻm', price: '', landM2: '', bedrooms: '', bathrooms: '', floors: '', alleyMinM: '', condition: '', drawbacks: '', legalSummary: '', publicLocation: '', exactAddress: '' };
function CreatePropertyModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { run } = useStore();
  const [f, setF] = useState(emptyForm);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof emptyForm) => (e: any) => setF({ ...f, [k]: e.target.value });
  const submit = () => {
    const price = f.price ? parsePriceVnd(f.price) : null;
    if (f.price && price === null) { setErr('Giá không hợp lệ (VD: 4,85 tỷ)'); return; }
    if (!f.area) { setErr('Cần khu vực'); return; }
    const r = run((d, c) => createProperty(d, c, {
      code: f.code || undefined, crmPropertyId: f.crmPropertyId || null, title: f.title, area: f.area, propertyType: f.propertyType, priceVnd: price,
      landM2: parseNum(f.landM2), bedrooms: parseNum(f.bedrooms), bathrooms: parseNum(f.bathrooms), floors: parseNum(f.floors), alleyMinM: parseNum(f.alleyMinM),
      condition: f.condition, drawbacks: f.drawbacks, legalSummary: f.legalSummary, publicLocation: f.publicLocation || `${f.area}, TP. Thủ Đức`, exactAddress: f.exactAddress, source: 'MANUAL',
    }), (r) => `Đã tạo ${r.property.code}${r.duplicateCases.length ? ` – ${r.duplicateCases.length} ứng viên trùng cần duyệt` : ''}`);
    if (r) { setF(emptyForm); setErr(null); onClose(); onCreated(r.property.id); }
  };
  return (
    <Modal open={open} onClose={onClose} wide title="Thêm nhà (staging)" footer={<><Btn onClick={onClose}>Hủy</Btn><Btn variant="primary" onClick={submit}>Lưu vào staging</Btn></>}>
      {err && <div className="banner banner-err">{err}</div>}
      <PropertyFields f={f} set={set} />
      <Field label="Địa chỉ chi tiết (riêng tư – không bao giờ công khai)"><input value={f.exactAddress} onChange={set('exactAddress')} /></Field>
    </Modal>
  );
}

function PropertyFields({ f, set }: { f: typeof emptyForm; set: (k: keyof typeof emptyForm) => (e: any) => void }) {
  return (
    <div className="grid g3">
      <Field label="Mã (để trống tự sinh)"><input value={f.code} onChange={set('code')} placeholder="QNT-0xx" /></Field>
      <Field label="CRM ID"><input value={f.crmPropertyId} onChange={set('crmPropertyId')} /></Field>
      <Field label="Tiêu đề nội bộ"><input value={f.title} onChange={set('title')} /></Field>
      <Field label="Khu vực"><select value={f.area} onChange={set('area')}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></Field>
      <Field label="Loại nhà"><select value={f.propertyType} onChange={set('propertyType')}>{PROPERTY_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field label="Giá chính chủ" hint="VD: 4,85 tỷ / 4850 triệu"><input value={f.price} onChange={set('price')} /></Field>
      <Field label="Diện tích đất (m²)"><input inputMode="decimal" value={f.landM2} onChange={set('landM2')} /></Field>
      <Field label="Phòng ngủ"><input inputMode="numeric" value={f.bedrooms} onChange={set('bedrooms')} /></Field>
      <Field label="WC"><input inputMode="numeric" value={f.bathrooms} onChange={set('bathrooms')} /></Field>
      <Field label="Số tầng"><input inputMode="numeric" value={f.floors} onChange={set('floors')} /></Field>
      <Field label="Hẻm đoạn hẹp nhất (m)"><input inputMode="decimal" value={f.alleyMinM} onChange={set('alleyMinM')} /></Field>
      <Field label="Vị trí công khai"><input value={f.publicLocation} onChange={set('publicLocation')} placeholder="Gần chợ…, không ghi số nhà" /></Field>
      <Field label="Hiện trạng / ưu điểm"><textarea value={f.condition} onChange={set('condition')} /></Field>
      <Field label="Nhược điểm quan trọng (bắt buộc nói rõ)"><textarea value={f.drawbacks} onChange={set('drawbacks')} /></Field>
      <Field label="Pháp lý (tóm tắt công khai)"><textarea value={f.legalSummary} onChange={set('legalSummary')} /></Field>
    </div>
  );
}

export function PropertyDetailPage() {
  const { id } = useParams();
  const { db, now, run } = useStore();
  const p = db.properties.find((x) => x.id === id);
  const [tab, setTab] = useState('info');
  const [edit, setEdit] = useState(false);
  const [showPrivate, setShowPrivate] = useState(false);
  if (!p) return <Empty>Không tìm thấy nhà.</Empty>;
  const vs = verificationStatus(db, p, now);
  const priv = db.privates.find((x) => x.propertyId === p.id);
  const snaps = db.snapshots.filter((s) => s.propertyId === p.id).sort((a, b) => b.revision - a.revision);
  const contents = db.contents.filter((c) => c.propertyId === p.id);
  const posts = db.posts.filter((x) => x.propertyId === p.id);
  const assets = db.assets.filter((a) => a.propertyId === p.id && !a.parentId);
  const leads = db.leads.filter((l) => l.propertyId === p.id);
  const f = publicFacts(p);
  return (
    <>
      <PageHeader title={`${p.code} · ${p.title}`} id="S04" desc={<>{p.area} · {formatTy(p.priceVnd)} · revision r{p.revision} · nguồn {p.source} {p.crmPropertyId && `· ${p.crmPropertyId}`}</>}
        actions={<>
          <Badge s={p.status} />
          <Link className="btn" to={`/marketing/properties/${p.id}/verification`}>Cổng xác minh</Link>
          {p.status !== 'STOPPED' && <Btn onClick={() => setEdit(true)}>Sửa dữ liệu</Btn>}
          {p.status !== 'STOPPED' && <Link className="btn btn-primary" to={`/marketing/composer?property=${p.id}`}>Soạn tin</Link>}
          {p.status !== 'STOPPED' && <Link className="btn btn-danger" to={`/marketing/properties/${p.id}/stop`}>Dừng quảng bá</Link>}
        </>} />
      {!vs.eligible && <div className="banner banner-warn"><strong>Chưa đủ điều kiện đăng:</strong> {vs.blockingReasons.join(' · ')}. Vẫn có thể lưu nháp.</div>}
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'info', label: 'Dữ liệu' }, { key: 'history', label: `Lịch sử revision (${snaps.length})` }, { key: 'content', label: `Nội dung (${contents.length})` }, { key: 'posts', label: `Tin đã đăng (${posts.length})` }, { key: 'media', label: `Ảnh/video (${assets.length})` }]} />
      {tab === 'info' && <div className="grid g2">
        <Card title="Dữ kiện công khai (snapshot hiện tại)">
          <KeyVal items={(Object.keys(f) as (keyof PublicFacts)[]).filter((k) => k !== 'code').map((k) => [FACT_LABELS[k] ?? k, k === 'priceVnd' ? formatVnd(f.priceVnd) : f[k] === null || f[k] === '' ? <span className="muted">chưa có (null)</span> : String(f[k])])} />
        </Card>
        <div>
          <Card title="Thông tin riêng tư" actions={<Btn small onClick={() => { if (!showPrivate) run((d, c) => audit(d, c, 'property.private.view', p.code, 'xem thông tin riêng tư')); setShowPrivate((v) => !v); }}>{showPrivate ? 'Ẩn' : 'Hiện (ghi audit)'}</Btn>}>
            <p className="muted small">Không bao giờ xuất hiện trong nội dung công khai, AI hay export mặc định.</p>
            {showPrivate ? <KeyVal items={[['Địa chỉ chi tiết', priv?.exactAddress || '—'], ['Tham chiếu chủ', priv?.ownerRef || '—'], ['Ghi chú nội bộ', priv?.internalNote || '—']]} /> : <p>••••••</p>}
          </Card>
          <Card title="Lịch sử giá">
            <ul style={{ margin: 0, paddingLeft: '1rem' }}>{p.priceHistory.map((h, i) => <li key={i}>r{h.revision}: {formatTy(h.priceVnd)} – {fmtDate(h.at)} {h.verified ? <Badge s="PASS" label="đã xác minh" /> : <Badge s="PENDING" label="chưa xác minh" />}</li>)}</ul>
          </Card>
          <Card title={`Khách quan tâm (${leads.length})`}>
            {leads.length === 0 ? <p className="muted">Chưa có.</p> : leads.map((l) => <div key={l.id}><Link to={`/marketing/leads/${l.id}`}>{l.code} {l.alias}</Link> <Badge s={l.temperature ?? 'COLD'} /></div>)}
          </Card>
        </div>
      </div>}
      {tab === 'history' && <Card title="Snapshot theo revision (append-only)">
        <div className="table-wrap"><table><thead><tr><th>Rev</th><th>Thời điểm</th><th>Giá</th><th>DT</th><th>PN</th><th>Nhược điểm</th></tr></thead><tbody>
          {snaps.map((s) => <tr key={s.id}><td>r{s.revision}</td><td>{fmtDateTime(s.createdAt)}</td><td>{formatTy(s.facts.priceVnd)}</td><td>{s.facts.landM2}</td><td>{s.facts.bedrooms ?? '—'}</td><td className="small">{s.facts.drawbacks}</td></tr>)}
        </tbody></table></div>
      </Card>}
      {tab === 'content' && <Card title="Nội dung liên quan">
        {contents.length === 0 ? <Empty>Chưa có nội dung.</Empty> : <div className="table-wrap"><table><thead><tr><th>Mã</th><th>Kênh</th><th>Phiên bản</th><th>Trạng thái</th><th></th></tr></thead><tbody>
          {contents.map((c) => { const v = latestVersion(db, c.id); return <tr key={c.id}><td>{c.code}</td><td>{CHANNEL_LABELS[c.channelKind]}</td><td>v{v.versionNo} (r{v.snapshotRevision})</td><td><Badge s={v.status} />{v.stale && <Badge s="STALE" label="Dữ liệu cũ" />}</td><td><Link to={`/marketing/review/${c.id}`}>Mở</Link></td></tr>; })}
        </tbody></table></div>}
      </Card>}
      {tab === 'posts' && <Card title="Tin đã đăng">
        {posts.length === 0 ? <Empty>Chưa có.</Empty> : posts.map((x) => <div key={x.id} className="row gap"><Link to={`/marketing/posts/${x.id}`}>{x.code}</Link><Badge s={x.status} /><Badge s={x.mode} /><span className="muted small">{fmtDateTime(x.confirmedAt)} · giá lúc đăng {formatTy(x.snapshot.priceVnd)}</span></div>)}
      </Card>}
      {tab === 'media' && <Card title="Ảnh/video" actions={<Link className="btn btn-sm" to={`/marketing/media/images?property=${p.id}`}>Mở thư viện</Link>}>
        {assets.length === 0 ? <Empty>Chưa có ảnh/video.</Empty> : <div className="media-grid">{assets.map((a) => <div key={a.id} className="media-card"><Thumb asset={a} /><div>{a.filename}</div><Badge s={a.status} />{p.coverAssetId === a.id && <Badge s="APPROVED" label="Ảnh đại diện" />}</div>)}</div>}
      </Card>}
      <EditPropertyModal p={p} open={edit} onClose={() => setEdit(false)} />
    </>
  );
}

function EditPropertyModal({ p, open, onClose }: { p: Property; open: boolean; onClose: () => void }) {
  const { run } = useStore();
  const init = { code: p.code, crmPropertyId: p.crmPropertyId ?? '', title: p.title, area: p.area, propertyType: p.propertyType, price: p.priceVnd ? formatTy(p.priceVnd) : '', landM2: String(p.landM2 ?? ''), bedrooms: String(p.bedrooms ?? ''), bathrooms: String(p.bathrooms ?? ''), floors: String(p.floors ?? ''), alleyMinM: String(p.alleyMinM ?? ''), condition: p.condition, drawbacks: p.drawbacks, legalSummary: p.legalSummary, publicLocation: p.publicLocation, exactAddress: '' };
  const [f, setF] = useState(init);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof emptyForm) => (e: any) => setF({ ...f, [k]: e.target.value });
  const save = () => {
    const price = f.price ? parsePriceVnd(f.price) : null;
    if (f.price && price === null) { setErr('Giá không hợp lệ'); return; }
    const r = run((d, c) => applyPropertyChange(d, c, p.id, { title: f.title, area: f.area, propertyType: f.propertyType, priceVnd: price, landM2: parseNum(f.landM2), bedrooms: parseNum(f.bedrooms), bathrooms: parseNum(f.bathrooms), floors: parseNum(f.floors), alleyMinM: parseNum(f.alleyMinM), condition: f.condition, drawbacks: f.drawbacks, legalSummary: f.legalSummary, publicLocation: f.publicLocation }, { source: 'MANUAL' }),
      (r) => r.changedFields.length ? `Đã lưu r${r.newRevision}: ${r.changedFields.map((x) => FACT_LABELS[x]).join(', ')}. ${r.tasksCreated} việc sửa/gỡ bài được tạo.` : 'Không có thay đổi.');
    if (r) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide title={`Sửa dữ liệu ${p.code}`} footer={<><Btn onClick={onClose}>Hủy</Btn><Btn variant="primary" onClick={save}>Lưu revision mới</Btn></>}>
      <div className="banner banner-warn">Sửa giá/hiện trạng/pháp lý sẽ tạo revision mới: mất hiệu lực xác minh liên quan, giữ lịch chưa gửi, thu hồi phê duyệt, ảnh có giá cũ thành STALE, tạo việc sửa tin đã đăng.</div>
      {err && <div className="banner banner-err">{err}</div>}
      <PropertyFields f={f} set={set} />
    </Modal>
  );
}

export function VerificationPage() {
  const { id } = useParams();
  const { db, now, run } = useStore();
  const p = db.properties.find((x) => x.id === id);
  const [items, setItems] = useState<Record<string, { result: 'PASS' | 'PENDING' | 'FAIL'; evidenceRef: string; note: string; expires: string; severity: 'NORMAL' | 'CRITICAL'; include: boolean }>>({});
  const [confirm, setConfirm] = useState(false);
  if (!p) return <Empty>Không tìm thấy nhà.</Empty>;
  const vs = verificationStatus(db, p, now);
  const def = (k: string) => items[k] ?? { result: 'PASS' as const, evidenceRef: '', note: '', expires: isoToVnLocal(addDays(now.toISOString(), db.brand.verificationDays)).slice(0, 10), severity: 'NORMAL' as const, include: false };
  const upd = (k: string, patch: Partial<ReturnType<typeof def>>) => setItems({ ...items, [k]: { ...def(k), ...patch } });
  const selected = VERIFICATION_ITEMS.filter((it) => def(it.key).include);
  const submit = () => run((d, c) => submitVerification(d, c, p.id, selected.map((it) => { const x = def(it.key); return { key: it.key as VerificationItemKey, result: x.result, evidenceRef: x.evidenceRef, note: x.note, severity: x.severity, expiresAt: vnLocalToIso(x.expires + 'T23:59') }; }), confirm), (r) => r.eligible ? 'Đã lưu – nhà ĐẠT cổng xác minh.' : `Đã lưu – còn ${r.blockingReasons.length} điểm chặn.`) && (setItems({}), setConfirm(false));
  return (
    <>
      <PageHeader title={`Cổng xác minh ${p.code}`} id="S08" desc="Mỗi mục có người duyệt, ngày, hạn và bằng chứng riêng tư. Thiếu/quá hạn/lỗi nghiêm trọng → khóa đăng." actions={<Link className="btn" to={`/marketing/properties/${p.id}`}>← Hồ sơ nhà</Link>} />
      <div className={`banner ${vs.eligible ? 'banner-ok' : 'banner-err'}`}>{vs.eligible ? '✓ Đạt cổng xác minh – được phép duyệt tin và lên lịch.' : <>Bị khóa đăng: {vs.blockingReasons.join(' · ')}</>}</div>
      <Card title="Checklist">
        <div className="table-wrap"><table><thead><tr><th>Mục</th><th>Hiện tại</th><th>Cập nhật</th><th>Kết quả</th><th>Bằng chứng (riêng tư)</th><th>Hết hạn</th><th>Ghi chú</th></tr></thead><tbody>
          {vs.items.map((it) => { const x = def(it.key); return (
            <tr key={it.key}>
              <td><strong>{it.label}</strong><div className="small muted">{it.hint}</div></td>
              <td><Badge s={it.state} />{it.record && <div className="small muted">{fmtDate(it.record.verifiedAt)} → {fmtDate(it.record.expiresAt)}{it.record.invalidatedReason && <><br />{it.record.invalidatedReason}</>}</div>}</td>
              <td><input type="checkbox" checked={x.include} onChange={(e) => upd(it.key, { include: e.target.checked })} aria-label={`Cập nhật ${it.label}`} /></td>
              <td><select disabled={!x.include} value={x.result} onChange={(e) => upd(it.key, { result: e.target.value as any })}><option value="PASS">Đạt</option><option value="PENDING">Đang chờ</option><option value="FAIL">Không đạt</option></select>
                {x.result === 'FAIL' && <select value={x.severity} onChange={(e) => upd(it.key, { severity: e.target.value as any })} style={{ marginTop: 4 }}><option value="NORMAL">Thường</option><option value="CRITICAL">Nghiêm trọng</option></select>}</td>
              <td><input disabled={!x.include} value={x.evidenceRef} onChange={(e) => upd(it.key, { evidenceRef: e.target.value })} placeholder="VD: Ghi âm/Zalo ngày…" /></td>
              <td><input disabled={!x.include} type="date" value={x.expires} onChange={(e) => upd(it.key, { expires: e.target.value })} /></td>
              <td><input disabled={!x.include} value={x.note} onChange={(e) => upd(it.key, { note: e.target.value })} /></td>
            </tr>); })}
        </tbody></table></div>
        <div className="row gap wrap" style={{ marginTop: '.75rem' }}>
          <Btn small onClick={() => { const n: typeof items = {}; VERIFICATION_ITEMS.forEach((it) => (n[it.key] = { ...def(it.key), include: true, evidenceRef: def(it.key).evidenceRef || `Hồ sơ demo ${p.code}/${it.key}` })); setItems(n); }}>Chọn tất cả (điền bằng chứng mẫu)</Btn>
          <label className="check"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Tôi xác nhận đã kiểm tra thực tế các mục được chọn. Checklist không thay thế kiểm tra pháp lý chuyên môn.</label>
          <span className="grow" />
          <Btn variant="primary" disabled={!selected.length || !confirm} onClick={submit}>Lưu bản xác minh ({selected.length})</Btn>
        </div>
      </Card>
    </>
  );
}

export function PriorityPage() {
  const { db, now, run } = useStore();
  const r = useMemo(() => computePriority(db, now), [db, now]);
  const w = db.brand.priorityWeights;
  const total = w.segment + w.freshness + w.demand + w.photos + w.readiness;
  return (
    <>
      <PageHeader title="Ưu tiên nguồn nhà" id="S09" desc="Gợi ý thứ tự đăng dựa trên tiêu chí có giải thích. Không dự đoán chắc chắn bán được." />
      <Card title="Trọng số" actions={<span className="muted small">Tổng {total} điểm</span>}>
        <div className="grid g4">
          {(Object.keys(w) as (keyof typeof w)[]).map((k) => (
            <Field key={k} label={{ segment: 'Phân khúc lõi', freshness: 'Mới xác minh', demand: 'Phù hợp nhu cầu', photos: 'Ảnh đủ', readiness: 'Sẵn sàng' }[k]}>
              <input type="number" min={0} max={100} value={w[k]} onChange={(e) => run((d) => { d.brand.priorityWeights[k] = Math.max(0, Math.min(100, Number(e.target.value) || 0)); })} />
            </Field>
          ))}
        </div>
      </Card>
      <Card title={`Đề xuất thứ tự (${r.ranked.length})`}>
        {r.ranked.length === 0 ? <Empty>Chưa có căn đạt cổng an toàn.</Empty> : r.ranked.map((x, i) => (
          <div key={x.property.id} className="card" style={{ marginTop: i ? '.6rem' : 0 }}>
            <div className="row between wrap gap"><div><strong>#{i + 1} <Link to={`/marketing/properties/${x.property.id}`}>{x.property.code}</Link></strong> {x.property.area} · {formatTy(x.property.priceVnd)}</div><div><strong>{x.total}</strong>/{total} điểm {x.missing.length > 0 && <Badge s="PENDING" label={`Thiếu: ${x.missing.join(', ')}`} />}</div></div>
            <div className="grid g3" style={{ marginTop: '.5rem' }}>
              {x.criteria.map((c) => <div key={c.key}><div className="small"><strong>{c.label}</strong>: {c.score === null ? <span className="warn-text">thiếu dữ liệu</span> : `${c.score}/${c.max}`}</div><div className="score-bar"><span style={{ width: `${c.score === null ? 0 : (c.score / Math.max(1, c.max)) * 100}%` }} /></div><div className="small muted">{c.explain}</div></div>)}
            </div>
          </div>
        ))}
      </Card>
      <Card title={`Bị loại khỏi gợi ý – không đạt cổng (${r.excluded.length})`}>
        {r.excluded.map((x) => <div key={x.property.id}><Link to={`/marketing/properties/${x.property.id}/verification`}>{x.property.code}</Link> <span className="small muted">{x.reasons.join(' · ')}</span></div>)}
      </Card>
    </>
  );
}

export function StopPage() {
  const { id } = useParams();
  const { db, run } = useStore();
  const nav = useNavigate();
  const p = db.properties.find((x) => x.id === id);
  const [reason, setReason] = useState<StopReason>('DEPOSITED');
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  if (!p) return <Empty>Không tìm thấy nhà.</Empty>;
  const pending = db.jobs.filter((j) => j.propertyId === p.id && ['PLANNED', 'READY', 'QUEUED', 'HOLD', 'MANUAL_PENDING'].includes(j.state));
  const active = db.posts.filter((x) => x.propertyId === p.id && ['ACTIVE', 'NEEDS_UPDATE', 'UPDATED', 'PENDING_EVIDENCE', 'UNKNOWN'].includes(x.status));
  return (
    <>
      <PageHeader title={`Dừng quảng bá ${p.code}`} id="S32" desc="Hủy job chưa gửi, khóa bản nháp/duyệt, tạo việc gỡ hoặc đính chính bài đã đăng. Không tự đánh dấu đã gỡ." />
      {p.status === 'STOPPED' ? <div className="banner banner-info">Nhà đã dừng quảng bá ({stopLabel(p.stopReason)}). Chỉ xử lý lịch sử. <Link to="/marketing/tasks/property-changes">Xem việc gỡ bài</Link></div> : (
        <Card title="Xác nhận dừng">
          <div className="grid g2">
            <Field label="Lý do"><select value={reason} onChange={(e) => setReason(e.target.value as StopReason)}><option value="DEPOSITED">Đã cọc</option><option value="SOLD">Đã bán</option><option value="STOPPED">Chủ ngừng bán</option></select></Field>
            <Field label="Ghi chú"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
          <h3>Ảnh hưởng</h3>
          <ul><li>{pending.length} lịch/job chưa gửi sẽ bị <strong>HỦY</strong>: {pending.map((j) => j.code).join(', ') || '—'}</li><li>{active.length} bài đang hiển thị chuyển <strong>CẦN GỠ</strong> + tạo việc: {active.map((x) => x.code).join(', ') || '—'}</li><li>Tất cả nội dung của căn bị khóa, phê duyệt bị thu hồi.</li></ul>
          <Btn variant="danger" onClick={() => setOpen(true)}>Dừng quảng bá…</Btn>
        </Card>
      )}
      <Confirm open={open} onClose={() => setOpen(false)} danger title="Xác nhận dừng quảng bá" confirmLabel="Dừng quảng bá" onConfirm={() => { if (run((d, c) => stopMarketing(d, c, p.id, reason, note, true), (r) => `Đã dừng: hủy ${r.cancelled} job, ${r.removalTasks} bài cần gỡ.`)) nav('/marketing/tasks/property-changes'); }}>
        Nhà {p.code} sẽ chuyển trạng thái “{stopLabel(reason)}”. Thao tác ghi audit và không thể hoàn tác tự động.
      </Confirm>
    </>
  );
}

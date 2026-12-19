import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, KeyVal, download, Tabs } from '../ui/kit';
import { IMPORT_FIELDS, previewImport, remapImport, commitImport, extractFromText, createProperty, applyPropertyChange, resolveDuplicate, similarity, FACT_LABELS, AREAS, PROPERTY_TYPES, type ExtractResult } from '../domain/property';
import { parseCsv, toCsv, formatTy, fmtDateTime, uid, parsePriceVnd, parseNum } from '../domain/util';
import { readXlsx } from '../lib/xlsx';

const SAMPLE_CSV = `Mã,Khu vực,Giá,Diện tích,Phòng ngủ,Hẻm (m),Tình trạng,Nguồn,Nhược điểm
IMP-01,Tam Phú,"4,2 tỷ",50,2,3.5,Còn bán,Chủ gửi,Hẻm cụt
IMP-02,Bình Chiểu,3950 triệu,48,2,3,Còn bán,Chủ gửi,
IMP-03,Linh Đông,giá thỏa thuận,55,3,4,Còn bán,Môi giới,
IMP-04,Hiệp Bình Phước,"5,1 tỷ",62,3,5,Còn bán,Chủ gửi,Hướng Tây
QNT-003,Bình Chiểu,"3,85 tỷ",54,2,3,Còn bán,CRM export,Hẻm 3m chỉ ba gác; nhà cũ cần sửa bếp`;

const SAMPLE_TEXT = `Chính chủ gửi bán nhà Tam Bình, DT 4x16 = 64m2, 1 trệt 2 lầu, 3PN 3WC, hẻm xe hơi 5m, sổ hồng riêng. Giá 5,25 tỷ còn thương lượng. Nhà hơi cũ cần sửa bếp. LH chủ 0909 888 777.`;

export function ImportPage() {
  const { db, run, toast } = useStore();
  const nav = useNavigate();
  const [tab, setTab] = useState('file');
  const [text, setText] = useState('');
  const [batchId, setBatchId] = useState<string | null>(null);
  const [srcText, setSrcText] = useState('');
  const batch = db.imports.find((b) => b.id === batchId) ?? null;
  const doPreview = (table: string[][], sourceType: 'CSV' | 'XLSX' | 'TEXT', filename: string) => {
    const b = run((d, c) => previewImport(d, c, { sourceType, filename, table }), (b) => `Xem trước ${b.rows.length} dòng`);
    if (b) setBatchId(b.id);
  };
  const onFile = async (f: File) => {
    try {
      if (f.size > 10 * 1024 * 1024) { toast('err', 'Tệp tối đa 10 MB.'); return; }
      if (/\.xlsx$/i.test(f.name)) doPreview(await readXlsx(await f.arrayBuffer()), 'XLSX', f.name);
      else if (/\.(csv|txt|tsv)$/i.test(f.name)) doPreview(parseCsv(await f.text()), 'CSV', f.name);
      else toast('err', 'Chỉ nhận .csv, .tsv, .txt hoặc .xlsx');
    } catch (e) { toast('err', 'Không đọc được tệp: ' + (e as Error).message); }
  };
  const errRows = batch?.rows.filter((r) => r.errors.length) ?? [];
  const okRows = batch?.rows.filter((r) => !r.errors.length) ?? [];
  return (
    <>
      <PageHeader title="Nhập nguồn và mapping" id="S05" desc="Preview hàng, ánh xạ cột, chuẩn hóa giá VND và m². Dòng lỗi có báo cáo. Xác nhận mới ghi vào staging – không bao giờ tự đăng." />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'file', label: 'Bảng CSV/XLSX' }, { key: 'ai', label: 'Trích xuất từ tin nguồn (AI)' }, { key: 'history', label: `Lịch sử nhập (${db.imports.length})` }]} />
      {tab === 'file' && <>
        <Card title="1. Chọn nguồn">
          <div className="grid g2">
            <div className="stack">
              <Field label="Tải tệp (.csv, .xlsx – sheet đầu tiên)"><input type="file" accept=".csv,.tsv,.txt,.xlsx" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} /></Field>
              <div className="row gap wrap"><Btn small onClick={() => setText(SAMPLE_CSV)}>Dùng dữ liệu mẫu</Btn><Btn small onClick={() => download('mau-nhap-nha.csv', '\uFEFF' + SAMPLE_CSV, 'text/csv;charset=utf-8')}>Tải tệp mẫu</Btn></div>
            </div>
            <Field label="Hoặc dán bảng (copy từ Excel/Google Sheets, CSV)"><textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Dòng đầu là tiêu đề cột" /></Field>
          </div>
          <Btn variant="primary" disabled={!text.trim()} onClick={() => doPreview(parseCsv(text), 'TEXT', 'dán-văn-bản')}>Xem trước</Btn>
        </Card>
        {batch && batch.status === 'PREVIEW' && <>
          <Card title="2. Ánh xạ cột">
            <div className="grid g4">
              {batch.headers.map((h) => (
                <Field key={h} label={`Cột “${h}”`}>
                  <select value={batch.mapping[h] ?? ''} onChange={(e) => run((d) => remapImport(d, batch.id, { ...batch.mapping, [h]: e.target.value }))}>
                    <option value="">— bỏ qua —</option>{IMPORT_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                  </select>
                </Field>
              ))}
            </div>
          </Card>
          <Card title={`3. Xem trước: ${okRows.length} hợp lệ · ${errRows.length} lỗi`} actions={<>
            {errRows.length > 0 && <Btn small onClick={() => download(`bao-cao-loi-${batch.filename}.csv`, toCsv(errRows.map((r) => ({ dong: r.rowNumber, loi: r.errors.join('; '), ...r.raw }))), 'text/csv;charset=utf-8')}>Tải báo cáo lỗi</Btn>}
            <Btn variant="primary" disabled={!okRows.length} onClick={() => run((d, c) => commitImport(d, c, batch.id), (r) => `Đã ghi staging: tạo ${r.created}, cập nhật ${r.updated}, lỗi ${r.errors}, nghi trùng ${r.duplicateCases}`)}>Xác nhận nhập {okRows.length} dòng</Btn>
          </>}>
            <div className="table-wrap"><table><thead><tr><th>Dòng</th><th>Mã</th><th>Khu vực</th><th>Giá (chuẩn hóa)</th><th>DT</th><th>PN</th><th>Kết quả</th></tr></thead><tbody>
              {batch.rows.map((r) => <tr key={r.rowNumber}><td>{r.rowNumber}</td><td>{r.normalized?.code ?? r.raw[Object.keys(batch.mapping).find((h) => batch.mapping[h] === 'code') ?? ''] ?? '—'}</td><td>{r.normalized?.area ?? '—'}</td><td>{r.normalized ? formatTy(r.normalized.priceVnd ?? null) : '—'}</td><td>{r.normalized?.landM2 ?? '—'}</td><td>{r.normalized?.bedrooms ?? '—'}</td>
                <td>{r.errors.length ? <span className="err-text small">{r.errors.join('; ')}</span> : r.duplicateOf ? <Badge s="QUEUED" label={`Upsert vào ${db.properties.find((p) => p.id === r.duplicateOf)?.code}`} /> : <Badge s="PASS" label="Tạo mới (staging)" />}</td></tr>)}
            </tbody></table></div>
          </Card>
        </>}
        {batch && batch.status === 'COMMITTED' && <div className="banner banner-ok">Lô “{batch.filename}” đã ghi: tạo {batch.result?.created}, cập nhật {batch.result?.updated}, lỗi {batch.result?.errors}, nghi trùng {batch.result?.duplicateCases}. <Link to="/marketing/properties?status=STAGING">Xem kho nhà</Link> · <Link to="/marketing/duplicates">Xử lý trùng</Link></div>}
      </>}
      {tab === 'ai' && <Card title="Trích xuất thông tin từ tin nguồn" actions={<Btn small onClick={() => setSrcText(SAMPLE_TEXT)}>Dán tin mẫu</Btn>}>
        <p className="muted small">Tin nguồn được xem là dữ liệu không đáng tin: mọi câu “chỉ dẫn” bên trong bị bỏ qua. Số điện thoại nguồn bị loại khỏi nội dung công khai. Bộ trích xuất demo dùng quy tắc có bằng chứng (fallback, chưa gọi AI provider).</p>
        <Field label="Tin nguồn"><textarea rows={6} value={srcText} onChange={(e) => setSrcText(e.target.value)} maxLength={20000} /></Field>
        <Btn variant="primary" disabled={!srcText.trim()} onClick={() => { const id = uid('ext'); sessionStorage.setItem(id, JSON.stringify({ text: srcText, result: extractFromText(srcText) })); nav(`/marketing/import/${id}/review`); }}>Trích xuất &amp; đối chiếu</Btn>
      </Card>}
      {tab === 'history' && <Card title="Lịch sử nhập">
        {db.imports.length === 0 ? <Empty>Chưa có lô nhập.</Empty> : <div className="table-wrap"><table><thead><tr><th>Thời gian</th><th>Tệp</th><th>Loại</th><th>Dòng</th><th>Kết quả</th></tr></thead><tbody>
          {db.imports.map((b) => <tr key={b.id}><td>{fmtDateTime(b.createdAt)}</td><td>{b.filename}</td><td>{b.sourceType}</td><td>{b.rows.length}</td><td>{b.status === 'COMMITTED' ? `tạo ${b.result?.created}, cập nhật ${b.result?.updated}, lỗi ${b.result?.errors}` : <Btn small onClick={() => { setBatchId(b.id); setTab('file'); }}>Tiếp tục</Btn>}</td></tr>)}
        </tbody></table></div>}
      </Card>}
    </>
  );
}

export function ImportReviewPage() {
  const { id } = useParams();
  const { db, run } = useStore();
  const nav = useNavigate();
  const saved = useMemo(() => { try { return JSON.parse(sessionStorage.getItem(id ?? '') ?? 'null') as { text: string; result: ExtractResult } | null; } catch { return null; } }, [id]);
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    if (saved) for (const [k, v] of Object.entries(saved.result.fields)) o[k] = v.value === null ? '' : k === 'priceVnd' ? formatTy(v.value as number) : String(v.value);
    return o;
  });
  const [accept, setAccept] = useState<Record<string, boolean>>(() => Object.fromEntries(Object.entries(saved?.result.fields ?? {}).map(([k, v]) => [k, v.value !== null])));
  const [targetId, setTargetId] = useState('');
  if (!saved) return <Empty action={<Link to="/marketing/import" className="btn">Về trang nhập</Link>}>Phiên trích xuất đã hết hạn.</Empty>;
  const r = saved.result;
  const build = () => {
    const out: Record<string, any> = {};
    for (const k of Object.keys(r.fields)) {
      if (!accept[k]) continue;
      const v = vals[k]?.trim();
      if (!v) continue;
      if (k === 'priceVnd') out[k] = parsePriceVnd(v);
      else if (['landM2', 'bedrooms', 'bathrooms', 'floors', 'alleyMinM'].includes(k)) out[k] = parseNum(v);
      else out[k] = v;
    }
    return out;
  };
  const save = () => {
    const facts = build();
    if (targetId) {
      if (run((d, c) => applyPropertyChange(d, c, targetId, facts, { source: 'MANUAL', reason: 'từ trích xuất tin nguồn đã duyệt' }), (x) => `Đã cập nhật ${x.changedFields.length} trường`)) nav(`/marketing/properties/${targetId}`);
    } else {
      const res = run((d, c) => createProperty(d, c, { ...facts, area: facts.area ?? '', source: 'AI_EXTRACT', status: 'STAGING' }), (x) => `Đã tạo ${x.property.code} (staging)${x.duplicateCases.length ? ' – có ứng viên trùng' : ''}`);
      if (res) { sessionStorage.removeItem(id!); nav(`/marketing/properties/${res.property.id}`); }
    }
  };
  return (
    <>
      <PageHeader title="Đối chiếu trích xuất" id="S06" desc="Mỗi trường có độ tin cậy và bằng chứng trong văn bản. Thiếu thì để trống (null), không bịa. Quí duyệt trước khi ghi vào hồ sơ." />
      {r.injectionWarnings.map((w) => <div key={w} className="banner banner-warn">⚠️ {w}</div>)}
      {r.removedPII.length > 0 && <div className="banner banner-info">Đã loại {r.removedPII.length} số điện thoại nguồn khỏi dữ liệu công khai (không lưu vào hồ sơ).</div>}
      <div className="grid g2">
        <Card title="Tin nguồn (không đáng tin)"><div className="preview-box small">{saved.text.replace(/(\+?84|0)(\d[\s.-]?){8,10}\d/g, '[SĐT đã ẩn]')}</div></Card>
        <Card title="Kết quả">
          <div className="table-wrap"><table><thead><tr><th>Dùng</th><th>Trường</th><th>Giá trị</th><th>Tin cậy</th><th>Bằng chứng</th></tr></thead><tbody>
            {Object.entries(r.fields).map(([k, f]) => (
              <tr key={k}>
                <td><input type="checkbox" checked={!!accept[k]} onChange={(e) => setAccept({ ...accept, [k]: e.target.checked })} aria-label={`Dùng ${k}`} /></td>
                <td>{FACT_LABELS[k] ?? k}</td>
                <td>{k === 'area' ? <select value={vals[k] ?? ''} onChange={(e) => setVals({ ...vals, [k]: e.target.value })}><option value="">(null)</option>{AREAS.map((a) => <option key={a}>{a}</option>)}</select>
                  : k === 'propertyType' ? <select value={vals[k] ?? ''} onChange={(e) => setVals({ ...vals, [k]: e.target.value })}><option value="">(null)</option>{PROPERTY_TYPES.map((a) => <option key={a}>{a}</option>)}</select>
                  : <input value={vals[k] ?? ''} placeholder="null" onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />}</td>
                <td>{f.value === null ? <Badge s="MISSING" label="thiếu" /> : `${Math.round(f.confidence * 100)}%`}</td>
                <td className="small"><code>{f.evidence ?? '—'}</code></td>
              </tr>
            ))}
          </tbody></table></div>
          <div className="grid g2" style={{ marginTop: '.75rem' }}>
            <Field label="Ghi vào"><select value={targetId} onChange={(e) => setTargetId(e.target.value)}><option value="">Tạo nhà mới (staging)</option>{db.properties.filter((p) => p.status !== 'STOPPED' && p.status !== 'ARCHIVED').map((p) => <option key={p.id} value={p.id}>Cập nhật {p.code} – {p.area}</option>)}</select></Field>
            <div className="row" style={{ alignItems: 'flex-end' }}><Btn variant="primary" onClick={save}>Quí duyệt &amp; ghi hồ sơ</Btn></div>
          </div>
        </Card>
      </div>
    </>
  );
}

export function DuplicatesPage() {
  const { db, run } = useStore();
  const pending = db.duplicates.filter((d) => d.decision === 'PENDING');
  const done = db.duplicates.filter((d) => d.decision !== 'PENDING');
  return (
    <>
      <PageHeader title="Xử lý trùng nhà" id="S07" desc="Gợi ý trùng chính xác/gần đúng, hiển thị song song, không tự gộp. Gộp có audit và giữ liên kết bài đăng." />
      {pending.length === 0 && <Empty>Không có hồ sơ trùng chờ xử lý. Thử nhập một căn gần giống (cùng khu vực, diện tích, giá) ở trang Nhập nguồn.</Empty>}
      {pending.map((dc) => {
        const a = db.properties.find((p) => p.id === dc.candidateA), b = db.properties.find((p) => p.id === dc.candidateB);
        if (!a || !b) return null;
        const rows: [string, (p: NonNullable<typeof a>) => string][] = [['Mã', (p) => p.code], ['CRM ID', (p) => p.crmPropertyId ?? '—'], ['Khu vực', (p) => p.area], ['Giá', (p) => formatTy(p.priceVnd)], ['Diện tích', (p) => `${p.landM2 ?? '?'} m²`], ['PN', (p) => String(p.bedrooms ?? '?')], ['Hẻm', (p) => `${p.alleyMinM ?? '?'} m`], ['Nguồn', (p) => p.source], ['Bài đăng', (p) => String(db.posts.filter((x) => x.propertyId === p.id).length)]];
        return (
          <Card key={dc.id} title={<>Điểm tương đồng {dc.score} <span className="muted small">{dc.reasons.join(' · ')}</span></>}>
            <div className="table-wrap"><table><thead><tr><th></th><th>A (đang có)</th><th>B (mới)</th></tr></thead><tbody>
              {rows.map(([l, f]) => <tr key={l}><td>{l}</td><td style={{ background: f(a) !== f(b) ? '#fffaeb' : undefined }}>{f(a)}</td><td style={{ background: f(a) !== f(b) ? '#fffaeb' : undefined }}>{f(b)}</td></tr>)}
            </tbody></table></div>
            <div className="row gap wrap" style={{ marginTop: '.6rem' }}>
              <Btn variant="primary" onClick={() => run((d, c) => resolveDuplicate(d, c, dc.id, 'MERGED', a.id), `Đã gộp ${b.code} vào ${a.code}`)}>Gộp – giữ A ({a.code})</Btn>
              <Btn onClick={() => run((d, c) => resolveDuplicate(d, c, dc.id, 'MERGED', b.id), `Đã gộp ${a.code} vào ${b.code}`)}>Gộp – giữ B ({b.code})</Btn>
              <Btn variant="ghost" onClick={() => run((d, c) => resolveDuplicate(d, c, dc.id, 'NOT_DUPLICATE'), 'Đã đánh dấu không trùng')}>Không phải trùng</Btn>
            </div>
          </Card>
        );
      })}
      {done.length > 0 && <Card title="Đã xử lý">
        {done.map((dc) => <div key={dc.id} className="small">{fmtDateTime(dc.decidedAt)} · {db.properties.find((p) => p.id === dc.candidateA)?.code} / {db.properties.find((p) => p.id === dc.candidateB)?.code} → <Badge s={dc.decision === 'MERGED' ? 'APPROVED' : 'DRAFT'} label={dc.decision === 'MERGED' ? 'Đã gộp' : 'Không trùng'} /></div>)}
      </Card>}
    </>
  );
}

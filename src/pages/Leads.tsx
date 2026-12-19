import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Modal, KeyVal, copyText, download } from '../ui/kit';
import type { Lead, Followup } from '../domain/types';
import { READINESS_LABELS, STAGE_LABELS, TEMP_LABELS, SYNC_LABELS, createLead, updateLead, classifyLead, syncLead, exportLeadsForCrm, importCrmMapping, createFollowup, completeFollowup, rescheduleFollowup, overdueFollowups, draftReply, findDuplicateLead, CRM_HAS_API, type LeadInput, type ReplyDraft } from '../domain/leads';
import { CHANNEL_LABELS } from '../domain/content';
import { Icon, CHANNEL_SHORT } from '../ui/icons';
import { StatCard, Panel, Pill, ChannelCell, MoreMenu, FilterSelect, SearchBox, type Tone } from '../ui/shared';
import { fmtDateTime, formatTy, parsePriceVnd, maskContact, deobfuscate, vnLocalToIso, isoToVnLocal, addDays, audit, vnDateKey } from '../domain/util';

const SOURCES: [Lead['source'], string][] = [...(Object.entries(CHANNEL_LABELS) as [Lead['source'], string][]), ['walk_in', 'Khách đến trực tiếp'], ['referral', 'Giới thiệu'], ['other', 'Khác']];
const srcLabel = (s: string) => SOURCES.find((x) => x[0] === s)?.[1] ?? s;
const tempTone = (t: string | null) => (t === 'HOT' ? 'FAIL' : t === 'WARM' ? 'PENDING' : 'DRAFT');
const FU_TYPES: Record<Followup['type'], string> = { CALL: 'Gọi lại', CONSULT: 'Tư vấn', VIEWING: 'Hẹn xem nhà', OTHER: 'Khác' };

const TEMP_PILL: Record<string, [Tone, string, string]> = { HOT: ['red', 'Nóng', 'flame'], WARM: ['amber', 'Ấm', 'thermo'], COLD: ['blue', 'Lạnh', 'snow'] };
const BUDGETS: [string, string, number, number][] = [['lt', 'Dưới 3,8 tỷ', 0, 3_799_999_999], ['core', '3,8 – 6,5 tỷ', 3_800_000_000, 6_500_000_000], ['up', '6,5 – 12 tỷ', 6_500_000_001, 12_000_000_000], ['top', 'Trên 12 tỷ', 12_000_000_001, Infinity]];
const famKind = (f: string) => (f === 'facebook' ? 'facebook_page' : f === 'zalo' ? 'zalo_personal' : f);

export function LeadsPage() {
  const { db, now } = useStore();
  const nav = useNavigate();
  const [q, setQ] = useState(''); const [stage, setStage] = useState(''); const [temp, setTemp] = useState(''); const [chan, setChan] = useState(''); const [budget, setBudget] = useState('');
  const text = q.trim().toLowerCase();
  const b = BUDGETS.find((x) => x[0] === budget);
  const leads = [...db.leads].sort((a, z) => a.code.localeCompare(z.code)).filter((l) => (!stage || l.stage === stage) && (!temp || l.temperature === temp) && (!chan || l.source.split('_')[0] === chan)
    && (!b || (l.budgetVnd !== null && l.budgetVnd >= b[2] && l.budgetVnd <= b[3]))
    && (!text || `${l.code} ${l.alias} ${l.areaWanted} ${l.note}`.toLowerCase().includes(text)));
  const overdue = overdueFollowups(db, now);
  const today = vnDateKey(now.toISOString());
  const nextFu = (leadId: string) => db.followups.filter((f) => f.leadId === leadId && f.status === 'OPEN').sort((a, z) => a.dueAt.localeCompare(z.dueAt))[0];
  const care = db.followups.filter((f) => f.status === 'OPEN' && vnDateKey(f.dueAt) <= today).sort((a, z) => (db.leads.find((l) => l.id === a.leadId)?.code ?? '').localeCompare(db.leads.find((l) => l.id === z.leadId)?.code ?? ''));
  const count = (t: string) => db.leads.filter((l) => l.temperature === t).length;
  const fams = Array.from(new Set(db.leads.map((l) => l.source.split('_')[0])));
  const short = (alias: string) => alias.replace(/^Khách mẫu\s*/i, '').slice(0, 2).toUpperCase() || '?';
  return (
    <>
      <PageHeader title="Khách quan tâm" id="S34"
        actions={<><Link className="btn btn-lg" to="/marketing/leads/sync"><Icon name="refresh" size={20} />Đồng bộ CRM</Link><Btn variant="primary" className="btn-lg" onClick={() => nav('/marketing/leads/new')}><Icon name="plus" size={22} />Ghi nhận khách</Btn></>} />
      <div className="kpis">
        <StatCard icon="users" value={db.leads.length} label="Khách quan tâm mẫu" />
        <StatCard icon="flame" tone="red" value={count('HOT')} label="Nóng" />
        <StatCard icon="thermo" tone="amber" value={count('WARM')} label="Ấm" />
        <StatCard icon="snow" tone="blue" value={count('COLD')} label="Lạnh" />
      </div>
      {overdue.length > 0 && <div className="banner banner-warn">{overdue.length} việc chăm sóc quá hạn. <Link to="/marketing/followups">Xem ngay</Link></div>}
      <div className="leads-layout">
        <section className="panel">
          <div className="filters">
            <FilterSelect label="Kênh" value={chan} onChange={setChan} options={[['', 'Tất cả'], ...fams.map((f) => [f, CHANNEL_SHORT[famKind(f)] ?? f] as [string, string])]} />
            <FilterSelect label="Trạng thái" value={stage} onChange={setStage} options={[['', 'Tất cả'], ...Object.entries(STAGE_LABELS)]} />
            <FilterSelect label="Nhu cầu" value={budget} onChange={setBudget} options={[['', 'Tất cả'], ...BUDGETS.map((x) => [x[0], x[1]] as [string, string])]} />
            <FilterSelect label="Mức độ" value={temp} onChange={setTemp} options={[['', 'Tất cả'], ['HOT', 'Nóng'], ['WARM', 'Ấm'], ['COLD', 'Lạnh']]} />
            <SearchBox value={q} onChange={setQ} placeholder="Tìm khách, mã khách" />
          </div>
          {leads.length === 0 ? <Empty>Không có khách khớp bộ lọc.</Empty> : <div className="table-wrap"><table className="dtable"><thead><tr><th>Mã khách</th><th>Khách hàng</th><th>Nhu cầu</th><th>Nguồn tin</th><th>Mức độ</th><th>Việc tiếp theo</th><th aria-label="Thao tác" /></tr></thead><tbody>
            {leads.map((l) => {
              const post = db.posts.find((x) => x.id === l.postId);
              const fu = nextFu(l.id);
              const tp = l.temperature ? TEMP_PILL[l.temperature] : null;
              return (
                <tr key={l.id}>
                  <td><Link className="code-link" to={`/marketing/leads/${l.id}`}>{l.code}</Link></td>
                  <td><div className="lead-cell"><span className="avatar-q" aria-hidden="true" style={{ width: 44, height: 44, fontSize: '1rem' }}>{short(l.alias)}</span><div><strong>{l.alias}</strong><span>{[l.areaWanted, l.budgetVnd ? formatTy(l.budgetVnd) : null, l.bedroomsWanted ? `${l.bedroomsWanted} PN` : null].filter(Boolean).join(' · ') || 'Chưa rõ nhu cầu'}</span></div></div></td>
                  <td>Mua</td>
                  <td><div className="src-cell">{post ? <Link className="code-link" to={`/marketing/posts/${post.id}`}>{post.code}</Link> : <span className="muted">—</span>}<ChannelCell kind={l.source} /></div></td>
                  <td>{tp ? <Pill tone={tp[0]} icon={tp[2]}>{tp[1]}</Pill> : '—'}</td>
                  <td>{fu ? <span className="next-cell"><Icon name="calendar" size={19} className="ic" /><span>{fu.note || FU_TYPES[fu.type]}<div className="small muted">{vnDateKey(fu.dueAt) === today ? `Hôm nay ${isoToVnLocal(fu.dueAt).slice(11)}` : fmtDateTime(fu.dueAt)}</div></span></span> : <span className="muted">—</span>}</td>
                  <td><MoreMenu items={[{ label: 'Xem & phân loại', to: `/marketing/leads/${l.id}` }, { label: 'Soạn trả lời', to: `/marketing/leads/${l.id}/reply` }, { label: 'Việc chăm sóc', to: '/marketing/followups' }]} /></td>
                </tr>
              );
            })}
          </tbody></table></div>}
          <p className="small muted" style={{ margin: '.8rem 0 0' }}>Khách mẫu dùng bí danh, không lưu số điện thoại. Chỉ lưu liên hệ khi khách đồng ý; liên hệ luôn được che và không xuất hiện trong nhật ký hay tệp xuất.</p>
        </section>
        <Panel title="Cần chăm sóc hôm nay">
          {care.length === 0 ? <Empty>Hôm nay không có việc chăm sóc.</Empty> : (
            <div className="stack">
              {care.map((f) => {
                const l = db.leads.find((x) => x.id === f.leadId);
                if (!l) return null;
                const late = new Date(f.dueAt) < now;
                return (
                  <Link key={f.id} className="care-item" to={`/marketing/leads/${l.id}`}>
                    <span className="av"><Icon name={f.type === 'VIEWING' ? 'house' : f.type === 'CALL' ? 'clock' : 'user'} size={24} /></span>
                    <span><strong>{l.alias}</strong><span>{f.note || FU_TYPES[f.type]} · {isoToVnLocal(f.dueAt).slice(11)}{late && vnDateKey(f.dueAt) < today ? ' (quá hạn)' : ''}</span></span>
                    <Icon name="chevronRight" size={20} className="ic-go" />
                  </Link>
                );
              })}
            </div>
          )}
          <Link to="/marketing/followups" className="btn" style={{ width: '100%', marginTop: '.9rem', justifyContent: 'center' }}>Xem tất cả việc chăm sóc</Link>
        </Panel>
      </div>
    </>
  );
}

const blankInput = (): LeadInput & { budget: string } => ({ alias: '', contact: '', consent: false, consentSource: '', source: 'facebook_page', postId: null, propertyId: null, budgetVnd: null, budget: '', areaWanted: '', bedroomsWanted: null, readiness: 'UNKNOWN', financeFit: 'UNKNOWN', timeline: '', note: '' });

export function LeadDetailPage() {
  const { id } = useParams();
  const { db, now, run, toast } = useStore();
  const nav = useNavigate();
  const isNew = id === 'new';
  const lead = isNew ? null : db.leads.find((x) => x.id === id || x.code === id);
  const [f, setF] = useState(blankInput);
  const [dupWarn, setDupWarn] = useState<Lead | null>(null);
  const [reveal, setReveal] = useState(false);
  const [fu, setFu] = useState({ type: 'CALL' as Followup['type'], at: isoToVnLocal(addDays(now.toISOString(), 1)).slice(0, 11) + '09:00', note: '' });
  if (!isNew && !lead) return <Empty>Không tìm thấy lead.</Empty>;

  if (isNew) {
    const cls = classifyLead({ readiness: f.readiness!, financeFit: f.financeFit!, budgetVnd: parsePriceVnd(f.budget), timeline: f.timeline ?? '' });
    const submit = (force: boolean) => {
      const input: LeadInput = { ...f, budgetVnd: parsePriceVnd(f.budget) };
      if (!force) { const d = findDuplicateLead(db, input); if (d) { setDupWarn(d); return; } }
      const r = run((d, c) => createLead(d, c, input, { force }), (r) => `Đã tạo ${r.lead.code} – kèm việc phản hồi`);
      if (r) nav(`/marketing/leads/${r.lead.id}`);
    };
    return (
      <>
        <PageHeader title="Thêm khách quan tâm" id="S35" desc="Không bắt buộc tên thật. Chỉ nhập liên hệ khi khách đã đồng ý và ghi rõ nguồn đồng ý." />
        <div className="grid g2">
          <Card title="Thông tin khách">
            <div className="stack">
              <Field label="Bí danh *"><input value={f.alias} onChange={(e) => setF({ ...f, alias: e.target.value })} placeholder="VD: Anh T. – Tam Bình" /></Field>
              <Field label="Liên hệ (SĐT/email/Zalo)" hint="Được che khi hiển thị; không ghi vào nhật ký."><input value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Field>
              <label className="check"><input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} /> Khách đồng ý để Quí lưu liên hệ và liên lạc lại</label>
              <Field label="Nguồn đồng ý"><input value={f.consentSource} onChange={(e) => setF({ ...f, consentSource: e.target.value })} placeholder="VD: khách nhắn Zalo đề nghị gọi lại" /></Field>
              <div className="grid g2">
                <Field label="Nguồn"><select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value as Lead['source'] })}>{SOURCES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                <Field label="Từ bài đăng"><select value={f.postId ?? ''} onChange={(e) => setF({ ...f, postId: e.target.value || null })}><option value="">—</option>{db.posts.map((p) => <option key={p.id} value={p.id}>{p.code} · {db.properties.find((x) => x.id === p.propertyId)?.code}</option>)}</select></Field>
              </div>
              <Field label="Nhà quan tâm"><select value={f.propertyId ?? ''} onChange={(e) => setF({ ...f, propertyId: e.target.value || null })}><option value="">{f.postId ? '(theo bài đăng)' : '—'}</option>{db.properties.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.area}</option>)}</select></Field>
            </div>
          </Card>
          <Card title="Nhu cầu & mức sẵn sàng">
            <div className="stack">
              <div className="grid g3">
                <Field label="Ngân sách"><input value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} placeholder="5 tỷ" /></Field>
                <Field label="Khu vực"><input value={f.areaWanted} onChange={(e) => setF({ ...f, areaWanted: e.target.value })} /></Field>
                <Field label="Số PN"><input type="number" min={0} value={f.bedroomsWanted ?? ''} onChange={(e) => setF({ ...f, bedroomsWanted: e.target.value ? Number(e.target.value) : null })} /></Field>
              </div>
              <div className="grid g2">
                <Field label="Sẵn sàng"><select value={f.readiness} onChange={(e) => setF({ ...f, readiness: e.target.value as Lead['readiness'] })}>{Object.entries(READINESS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                <Field label="Tài chính phù hợp"><select value={f.financeFit} onChange={(e) => setF({ ...f, financeFit: e.target.value as Lead['financeFit'] })}><option value="UNKNOWN">Chưa rõ</option><option value="YES">Có</option><option value="NO">Chưa</option></select></Field>
              </div>
              <Field label="Thời điểm mua"><input value={f.timeline} onChange={(e) => setF({ ...f, timeline: e.target.value })} placeholder="VD: trong tháng này" /></Field>
              <Field label="Ghi chú"><textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
              <div className="banner banner-info small">Đề xuất: <strong>{TEMP_LABELS[cls.temperature]}</strong> – {cls.reasons.join('; ')}. Quí có thể sửa sau khi tạo.</div>
              <Btn variant="primary" onClick={() => submit(false)}>Tạo lead</Btn>
            </div>
          </Card>
        </div>
        <Modal open={!!dupWarn} onClose={() => setDupWarn(null)} title="Nghi trùng lead" footer={<><Btn onClick={() => nav(`/marketing/leads/${dupWarn!.id}`)}>Mở lead cũ</Btn><Btn variant="primary" onClick={() => { setDupWarn(null); submit(true); }}>Vẫn tạo mới</Btn></>}>
          <p>Đã có lead <strong>{dupWarn?.code}</strong> ({dupWarn?.alias}) cùng liên hệ và cùng căn nhà. Nên cập nhật lead cũ thay vì tạo trùng.</p>
        </Modal>
      </>
    );
  }

  const l = lead!;
  const p = db.properties.find((x) => x.id === l.propertyId);
  const post = db.posts.find((x) => x.id === l.postId);
  const fus = db.followups.filter((x) => x.leadId === l.id);
  const upd = (patch: Parameters<typeof updateLead>[3], msg = 'Đã cập nhật') => run((d, c) => updateLead(d, c, l.id, patch), msg);
  return (
    <>
      <PageHeader title={`${l.code} · ${l.alias}`} id="S35" desc={`Nguồn ${srcLabel(l.source)} · lần chạm đầu ${fmtDateTime(l.firstTouchAt)}`} actions={<><Link className="btn" to={`/marketing/leads/${l.id}/reply`}>Soạn trả lời</Link><Btn onClick={() => run((d, c) => syncLead(d, c, l.id), (r) => r.syncStatus === 'MANUAL_REQUIRED' ? 'CRM chưa có API – đã chuyển sang chờ xuất/nhập thủ công' : 'Đã đồng bộ')}>Đồng bộ CRM</Btn></>} />
      <div className="grid g2">
        <Card title="Thông tin">
          <KeyVal items={[
            ['Liên hệ', l.contactCipher ? <>{reveal ? deobfuscate(l.contactCipher) : maskContact(deobfuscate(l.contactCipher))} <Btn small variant="ghost" onClick={() => { if (!reveal) run((d, c) => audit(d, c, 'lead.reveal_contact', l.code, 'xem liên hệ')); setReveal(!reveal); }}>{reveal ? 'Ẩn' : 'Hiện (ghi nhật ký)'}</Btn></> : 'Không lưu'],
            ['Đồng ý', l.consentAt ? `${fmtDateTime(l.consentAt)} · ${l.consentSource}` : '—'],
            ['Nhà', p ? <Link to={`/marketing/properties/${p.id}`}>{p.code} · {formatTy(p.priceVnd)}</Link> : '—'],
            ['Bài nguồn', post ? <Link to={`/marketing/posts/${post.id}`}>{post.code}</Link> : '—'],
            ['Ngân sách', formatTy(l.budgetVnd)], ['Khu vực / PN', `${l.areaWanted || '—'} / ${l.bedroomsWanted ?? '—'}`], ['Thời điểm', l.timeline || '—'],
            ['CRM', <><Badge s={l.syncStatus} label={SYNC_LABELS[l.syncStatus]} /> {l.crmCustomerId && <code>{l.crmCustomerId}</code>} {l.syncError && <div className="small muted">{l.syncError}</div>}</>],
          ]} />
        </Card>
        <Card title="Phân loại (FR-44)">
          <div className="stack">
            <div className="grid g2">
              <Field label="Giai đoạn"><select value={l.stage} onChange={(e) => upd({ stage: e.target.value as Lead['stage'] }, e.target.value === 'VIEWING' ? 'Đã chuyển Hẹn xem – tạo việc liên kết CRM' : 'Đã cập nhật')}>{Object.entries(STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Mức quan tâm (Quí chọn)"><select value={l.temperature ?? ''} onChange={(e) => upd({ temperature: e.target.value as Lead['temperature'], temperatureReason: e.target.value === l.suggestedTemperature ? l.temperatureReason : 'Quí điều chỉnh thủ công' })}>{Object.entries(TEMP_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Sẵn sàng"><select value={l.readiness} onChange={(e) => upd({ readiness: e.target.value as Lead['readiness'] })}>{Object.entries(READINESS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Tài chính"><select value={l.financeFit} onChange={(e) => upd({ financeFit: e.target.value as Lead['financeFit'] })}><option value="UNKNOWN">Chưa rõ</option><option value="YES">Có</option><option value="NO">Chưa</option></select></Field>
            </div>
            <p className="small">Hệ thống đề xuất: <Badge s={tempTone(l.suggestedTemperature ?? null)} label={l.suggestedTemperature ? TEMP_LABELS[l.suggestedTemperature] : '—'} /> · Lý do: {l.temperatureReason || '—'}</p>
            <p className="small muted">Chỉ dùng tín hiệu mua nhà (sẵn sàng, tài chính, ngân sách, thời điểm). Không dùng giới tính, tuổi, tôn giáo, dân tộc…</p>
            <Field label="Ghi chú"><textarea defaultValue={l.note} onBlur={(e) => e.target.value !== l.note && upd({ note: e.target.value }, 'Đã lưu ghi chú')} /></Field>
          </div>
        </Card>
      </div>
      <Card title={`Chăm sóc (${fus.filter((x) => x.status !== 'DONE').length} đang mở)`}>
        <div className="grid g4">
          <Field label="Loại"><select value={fu.type} onChange={(e) => setFu({ ...fu, type: e.target.value as Followup['type'] })}>{Object.entries(FU_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Hạn (giờ VN)"><input type="datetime-local" value={fu.at} onChange={(e) => setFu({ ...fu, at: e.target.value })} /></Field>
          <Field label="Ghi chú"><input value={fu.note} onChange={(e) => setFu({ ...fu, note: e.target.value })} /></Field>
          <div className="row" style={{ alignItems: 'flex-end' }}><Btn onClick={() => run((d, c) => createFollowup(d, c, { leadId: l.id, type: fu.type, dueAt: vnLocalToIso(fu.at), note: fu.note, crmLinked: fu.type === 'VIEWING' }), 'Đã thêm việc') && setFu({ ...fu, note: '' })}>Thêm việc</Btn></div>
        </div>
        <FollowupTable items={fus} />
      </Card>
      {!CRM_HAS_API && <p className="small muted">SMART CRM 1.0 chưa có API dùng chung → đồng bộ bằng xuất CSV (không chứa liên hệ) và nhập lại mapping tại <Link to="/marketing/leads/sync">Đồng bộ CRM</Link>.</p>}
    </>
  );
}

function FollowupTable({ items, showLead }: { items: Followup[]; showLead?: boolean }) {
  const { db, now, run } = useStore();
  const [resch, setResch] = useState<Followup | null>(null);
  const [when, setWhen] = useState('');
  const [note, setNote] = useState('');
  if (items.length === 0) return <p className="muted small">Chưa có việc.</p>;
  return (
    <>
      <div className="table-wrap" style={{ marginTop: '.6rem' }}><table><thead><tr>{showLead && <th>Lead</th>}<th>Việc</th><th>Hạn</th><th>Trạng thái</th><th>Nhật ký</th><th></th></tr></thead><tbody>
        {items.map((f) => { const l = db.leads.find((x) => x.id === f.leadId); const over = f.status === 'OPEN' && new Date(f.dueAt) < now; return (
          <tr key={f.id}>{showLead && <td><Link to={`/marketing/leads/${f.leadId}`}>{l?.code}</Link> {l?.alias}</td>}<td>{FU_TYPES[f.type]}{f.crmLinked && <Badge s="QUEUED" label="CRM" />}<div className="small muted">{f.note}</div></td>
            <td className={over ? 'err-text' : ''}>{fmtDateTime(f.dueAt)}{over && ' · quá hạn'}</td><td><Badge s={f.status === 'DONE' ? 'PASS' : over ? 'FAIL' : 'PENDING'} label={f.status === 'DONE' ? 'Xong' : over ? 'Quá hạn' : 'Đang mở'} /></td>
            <td className="small">{f.log.slice(-2).map((x, i) => <div key={i}>{fmtDateTime(x.at)}: {x.text}</div>)}</td>
            <td>{f.status !== 'DONE' && <div className="row gap"><Btn small variant="primary" onClick={() => run((d, c) => completeFollowup(d, c, f.id, ''), 'Đã hoàn thành')}>Xong</Btn><Btn small onClick={() => { setResch(f); setWhen(isoToVnLocal(addDays(now.toISOString(), 1)).slice(0, 11) + '09:00'); setNote(''); }}>Hẹn lại</Btn></div>}</td></tr>); })}
      </tbody></table></div>
      <Modal open={!!resch} onClose={() => setResch(null)} title="Hẹn lại" footer={<><Btn onClick={() => setResch(null)}>Hủy</Btn><Btn variant="primary" onClick={() => resch && run((d, c) => rescheduleFollowup(d, c, resch.id, vnLocalToIso(when), note), 'Đã hẹn lại') && setResch(null)}>Lưu</Btn></>}>
        <Field label="Thời gian mới (giờ VN)"><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
        <Field label="Lý do"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>
    </>
  );
}

export function LeadSyncPage() {
  const { db, run, toast } = useStore();
  const [sel, setSel] = useState<string[]>(() => db.leads.filter((l) => l.syncStatus !== 'SUCCESS').map((l) => l.id));
  const [csv, setCsv] = useState('lead_code,crm_customer_id\n');
  const [res, setRes] = useState<{ ok: number; conflict: number; missing: number } | null>(null);
  return (
    <>
      <PageHeader title="Đồng bộ lead với CRM" id="S36" desc="SMART CRM 1.0 hiện chưa có API dùng chung → dùng xuất/nhập thủ công. Tệp xuất KHÔNG chứa SĐT/email." />
      <div className="grid g2">
        <Card title="1. Xuất lead cho CRM">
          <div className="stack" style={{ maxHeight: 280, overflow: 'auto' }}>{db.leads.map((l) => <label key={l.id} className="check"><input type="checkbox" checked={sel.includes(l.id)} onChange={(e) => setSel(e.target.checked ? [...sel, l.id] : sel.filter((x) => x !== l.id))} />{l.code} · {l.alias} <Badge s={l.syncStatus} label={SYNC_LABELS[l.syncStatus]} /></label>)}</div>
          <Btn variant="primary" style={{ marginTop: '.6rem' }} disabled={!sel.length} onClick={() => { const out = run((d, c) => exportLeadsForCrm(d, c, sel), `Đã xuất ${sel.length} lead`); if (out) download('lead-cho-crm.csv', out, 'text/csv;charset=utf-8'); }}>Xuất CSV ({sel.length})</Btn>
        </Card>
        <Card title="2. Nhập lại mapping từ CRM">
          <Field label="CSV (lead_code, crm_customer_id)" hint="Dán nội dung hoặc chọn tệp. Xung đột ID sẽ được đánh dấu, không ghi đè."><textarea rows={7} value={csv} onChange={(e) => setCsv(e.target.value)} /></Field>
          <div className="row gap wrap" style={{ marginTop: '.5rem' }}>
            <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} aria-label="Chọn tệp CSV" style={{ width: 'auto' }} />
            <Btn small variant="ghost" onClick={() => setCsv('lead_code,crm_customer_id\n' + db.leads.slice(0, 2).map((l, i) => `${l.code},KH-CRM-${String(101 + i)}`).join('\n'))}>Điền mẫu</Btn>
            <Btn variant="primary" onClick={() => { const r = run((d, c) => importCrmMapping(d, c, csv), (r) => `${r.ok} thành công, ${r.conflict} xung đột, ${r.missing} bỏ qua`); if (r) setRes(r); }}>Nhập mapping</Btn>
          </div>
          {res && <div className="banner banner-info" style={{ marginTop: '.6rem' }}>Kết quả: {res.ok} thành công · {res.conflict} xung đột · {res.missing} bỏ qua.</div>}
        </Card>
      </div>
      <Card title="Trạng thái đồng bộ">
        <div className="table-wrap"><table><thead><tr><th>Lead</th><th>CRM ID</th><th>Trạng thái</th><th>Ghi chú</th></tr></thead><tbody>
          {db.leads.map((l) => <tr key={l.id}><td><Link to={`/marketing/leads/${l.id}`}>{l.code}</Link> {l.alias}</td><td>{l.crmCustomerId ?? '—'}</td><td><Badge s={l.syncStatus} label={SYNC_LABELS[l.syncStatus]} /></td><td className="small">{l.syncError ?? ''}</td></tr>)}
        </tbody></table></div>
      </Card>
    </>
  );
}

export function LeadReplyPage() {
  const { id } = useParams();
  const { db, now, toast } = useStore();
  const l = db.leads.find((x) => x.id === id);
  const [question, setQuestion] = useState('Nhà này có dính quy hoạch không anh? Giá còn thương lượng được không?');
  const [pid, setPid] = useState<string>(l?.propertyId ?? '');
  const [draft, setDraft] = useState<ReplyDraft | null>(null);
  const [text, setText] = useState('');
  if (!l) return <Empty>Không tìm thấy lead.</Empty>;
  return (
    <>
      <PageHeader title={`Soạn trả lời cho ${l.code}`} id="S37" desc="Bản nháp theo dữ liệu đã xác minh. Quí đọc, sửa và tự gửi – hệ thống KHÔNG tự gửi tin nhắn." />
      <div className="grid g2">
        <Card title="Câu hỏi của khách">
          <div className="stack">
            <Field label="Câu hỏi"><textarea rows={5} value={question} onChange={(e) => setQuestion(e.target.value)} /></Field>
            <Field label="Căn nhà"><select value={pid} onChange={(e) => setPid(e.target.value)}><option value="">— chung —</option>{db.properties.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.area}</option>)}</select></Field>
            <Btn variant="primary" onClick={() => { const d = draftReply(db, question, pid || null, now); setDraft(d); setText(d.reply); }}>Soạn bản nháp</Btn>
            <p className="small muted">Nội dung câu hỏi được coi là dữ liệu, không phải lệnh. Bản nháp dùng mẫu DNA (không gọi AI ngoài).</p>
          </div>
        </Card>
        <Card title="Bản nháp" actions={draft && <Btn small onClick={async () => (await copyText(text)) ? toast('ok', 'Đã copy – Quí tự gửi qua kênh của mình') : toast('err', 'Không copy được')}>Copy</Btn>}>
          {!draft ? <p className="muted">Chưa soạn.</p> : <div className="stack">
            <p className="small">Ý định: <strong>{draft.intent}</strong></p>
            <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} />
            {draft.missingVerification.length > 0 && <div className="banner banner-warn small">Cần xác minh trước khi khẳng định: {draft.missingVerification.join('; ')}</div>}
            {draft.usedFacts.length > 0 && <p className="small muted">Dữ kiện đã dùng: {draft.usedFacts.join(', ')}</p>}
            {draft.suggestedFollowup && <p className="small">Gợi ý việc tiếp theo: {draft.suggestedFollowup}</p>}
          </div>}
        </Card>
      </div>
    </>
  );
}

export function FollowupsPage() {
  const { db, now } = useStore();
  const [tab, setTab] = useState<'overdue' | 'today' | 'open' | 'done'>('overdue');
  const todayEnd = addDays(now.toISOString(), 1);
  const items = db.followups.filter((f) => tab === 'done' ? f.status === 'DONE' : f.status !== 'DONE' && (tab === 'open' || (tab === 'overdue' ? new Date(f.dueAt) < now : f.dueAt <= todayEnd && new Date(f.dueAt) >= now))).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const count = (t: typeof tab) => db.followups.filter((f) => t === 'done' ? f.status === 'DONE' : f.status !== 'DONE' && (t === 'open' || (t === 'overdue' ? new Date(f.dueAt) < now : f.dueAt <= todayEnd && new Date(f.dueAt) >= now))).length;
  return (
    <>
      <PageHeader title="Việc chăm sóc khách" id="S38" desc="Nhắc gọi lại, tư vấn, hẹn xem. Việc hẹn xem liên kết CRM. Quá hạn được đánh dấu đỏ." />
      <div className="row gap wrap" style={{ marginBottom: '.75rem' }}>{([['overdue', 'Quá hạn'], ['today', '24 giờ tới'], ['open', 'Đang mở'], ['done', 'Đã xong']] as const).map(([k, v]) => <Btn key={k} small variant={tab === k ? 'primary' : 'default'} onClick={() => setTab(k)}>{v} ({count(k)})</Btn>)}</div>
      <Card>{items.length === 0 ? <Empty>Không có việc.</Empty> : <FollowupTable items={items} showLead />}</Card>
    </>
  );
}

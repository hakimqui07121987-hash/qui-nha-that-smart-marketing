import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge, Field, Empty, Modal, KeyVal, Confirm } from '../ui/kit';
import type { ChannelKind, ChannelTarget } from '../domain/types';
import { upsertTarget, connectMockTarget, setTokenStatus, disconnectTarget, deleteTarget, type TargetInput } from '../domain/schedule';
import { CHANNEL_LABELS } from '../domain/content';
import { Icon, ChannelLogo } from '../ui/icons';
import { Pill } from '../ui/shared';
import { fmtDateTime, ALLOWED_POST_HOSTS } from '../domain/util';

const LIVE_NOTES: Partial<Record<ChannelKind, string>> = {
  facebook_page: 'Page API chỉ sau app review/quyền và callback; kiểm publish/edit/delete/metrics từng capability.',
  facebook_group: 'Không hứa API tự đăng nhóm; không cookie/session bot. Mặc định thủ công.',
  facebook_personal: 'Không có API tự đăng trang cá nhân. Thủ công.',
  zalo_personal: 'Không giả quyền tự đăng nhật ký cá nhân. Thủ công.',
  zalo_group: 'Không tự đăng/gửi nhóm. Thủ công.',
  zalo_oa: 'Zalo OA: kiểm OpenAPI chính thức, scope và gói dịch vụ riêng trước khi bật.',
  tiktok: 'Content Posting API nếu được chấp thuận + app audit; mặc định gói video thủ công.',
  youtube: 'YouTube Data API videos.insert với OAuth/quota; mặc định gói video + URL.',
  website: 'API CMS do chủ sở hữu cấu hình (sandbox trước); hiện xuất Markdown/HTML.',
  classifieds: 'Batdongsan/Nhà Tốt/MuaBan: chỉ khi có API/đối tác chính thức. Không scraping, không bot.',
};

export function TargetForm({ initial, platformFixed, onDone }: { initial?: ChannelTarget; platformFixed?: ChannelKind; onDone: () => void }) {
  const { run } = useStore();
  const [f, setF] = useState<TargetInput>({ platform: initial?.platform ?? platformFixed ?? 'facebook_page', displayName: initial?.displayName ?? '', url: initial?.url ?? '', area: initial?.area ?? '', rules: initial?.rules ?? '', maxPerDay: initial?.maxPerDay ?? (platformFixed === 'facebook_group' ? 1 : 3), cooldownMinutes: initial?.cooldownMinutes ?? (platformFixed === 'facebook_group' ? 1440 : 240), mode: initial?.mode ?? 'MANUAL' });
  const allow = ALLOWED_POST_HOSTS[f.platform];
  return (
    <div className="stack">
      <div className="grid g2">
        {!platformFixed && <Field label="Loại kênh"><select value={f.platform} disabled={!!initial} onChange={(e) => setF({ ...f, platform: e.target.value as ChannelKind })}>{(Object.keys(CHANNEL_LABELS) as ChannelKind[]).map((k) => <option key={k} value={k}>{CHANNEL_LABELS[k]}</option>)}</select></Field>}
        <Field label="Tên hiển thị"><input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
        <Field label="URL (HTTPS)" hint={allow?.length ? `Cho phép: ${allow.join(', ')}` : 'URL https bất kỳ'}><input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://…" /></Field>
        <Field label="Khu vực"><input value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></Field>
        <Field label="Tối đa tin/ngày (hard cap)"><input type="number" min={1} max={50} value={f.maxPerDay} onChange={(e) => setF({ ...f, maxPerDay: Number(e.target.value) })} /></Field>
        <Field label="Giãn cách cùng căn (phút)"><input type="number" min={0} value={f.cooldownMinutes} onChange={(e) => setF({ ...f, cooldownMinutes: Number(e.target.value) })} /></Field>
        <Field label="Chế độ"><select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value as any })}><option value="MANUAL">Thủ công</option><option value="MOCK">Mock/Demo (sandbox giả lập)</option><option value="API">API live (tắt ở demo)</option></select></Field>
      </div>
      <Field label="Quy định nhóm/kênh"><textarea rows={3} value={f.rules} onChange={(e) => setF({ ...f, rules: e.target.value })} placeholder="VD: 1 tin/ngày, ghi rõ giá, không spam" /></Field>
      <div className="row gap"><Btn variant="primary" onClick={() => run((d, c) => upsertTarget(d, c, f, initial?.id), initial ? 'Đã cập nhật (có audit)' : 'Đã thêm đích') && onDone()}>{initial ? 'Lưu' : 'Thêm'}</Btn><Btn onClick={onDone}>Hủy</Btn></div>
    </div>
  );
}

const CAPS: Record<string, string[]> = {
  MANUAL: ['Sao chép nội dung', 'Tải gói ảnh', 'Ghi nhận link bài'],
  MOCK: ['Đăng thử trong sandbox', 'Giả lập lỗi & thử lại', 'Số liệu mẫu (không tính là thật)'],
  API: ['Đăng qua API chính thức', 'Đối soát mã bài', 'Lấy số liệu'],
};
const MODE_VI: Record<string, string> = { MANUAL: 'Thủ công', MOCK: 'Mô phỏng', API: 'API' };

export function ChannelsPage() {
  const { db } = useStore();
  const [open, setOpen] = useState(false);
  const cards = db.targets.filter((t) => t.platform !== 'facebook_group');
  const groups = db.targets.filter((t) => t.platform === 'facebook_group');
  return (
    <>
      <PageHeader title="Kênh đăng tin" id="S21" actions={<Btn variant="primary" className="btn-lg" onClick={() => setOpen(true)}><Icon name="plus" size={22} />Thêm đích</Btn>} />
      <div className="banner banner-info" style={{ display: 'flex', alignItems: 'center', gap: '.7rem', fontSize: '1.05rem' }}><Icon name="info" size={24} />Chỉ đăng tự động khi được cấp quyền API. Không lưu mật khẩu mạng xã hội; kênh chưa kết nối sẽ đăng thủ công.</div>
      <div className="sub-links" style={{ marginTop: 0 }}>
        <Link to="/marketing/groups">Nhóm Facebook & quy định ({groups.length})</Link>
      </div>
      {cards.length === 0 ? <Empty>Chưa có kênh nào. Bấm “Thêm đích”.</Empty> : (
        <div className="ch-grid">
          {cards.map((t) => {
            const fam = t.platform.split('_')[0];
            const live = t.mode === 'API' && t.tokenStatus === 'VALID';
            return (
              <article key={t.id} className="ch-card" style={t.active ? undefined : { opacity: .6 }}>
                <div className="ch-top">
                  <span className={`ch-logo l-${fam}`}><ChannelLogo kind={t.platform} size={42} /></span>
                  <div>
                    <h3>{t.displayName}</h3>
                    <div className="ch-mode">Chế độ: <span>{MODE_VI[t.mode] ?? t.mode}</span>{!t.active && <Pill tone="gray">Đã tắt</Pill>}</div>
                  </div>
                </div>
                <div className="ch-caps">
                  <strong>Khả năng</strong>
                  <ul>{(CAPS[t.mode] ?? CAPS.MANUAL).map((c) => <li key={c}><Icon name="check" size={20} />{c}</li>)}</ul>
                </div>
                <div className="ch-foot">
                  {live ? <Pill tone="green" icon="plug">Đã kết nối API</Pill> : <Pill tone="amber" icon="plug">Chưa kết nối API</Pill>}
                  <Link className="more-link" to={`/marketing/channels/${t.id}`}>Xem chi tiết <Icon name="chevronRight" size={18} /></Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <p className="small muted" style={{ marginTop: '1rem' }}>Mô phỏng = sandbox giả lập để thử quy trình; kết quả không tính là đăng thật. Kết nối API thật đang tắt ở bản thử nghiệm.</p>
      <Modal open={open} onClose={() => setOpen(false)} title="Thêm đích đăng"><TargetForm onDone={() => setOpen(false)} /></Modal>
    </>
  );
}

export function ChannelDetailPage() {
  const { id } = useParams();
  const { db, run } = useStore();
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  const t = db.targets.find((x) => x.id === id);
  if (!t) return <Empty>Không tìm thấy đích.</Empty>;
  const jobs = db.jobs.filter((j) => j.targetId === t.id);
  return (
    <>
      <PageHeader title={t.displayName} id="S22" desc={`${CHANNEL_LABELS[t.platform]} · chi tiết kết nối và capability`} actions={<><Btn onClick={() => setEdit(true)}>Sửa</Btn><Btn variant="danger" onClick={() => setDel(true)}>Xóa/tắt</Btn></>} />
      <div className="grid g2">
        <Card title="Kết nối">
          <KeyVal items={[['Chế độ', t.mode === 'MANUAL' ? 'Đăng thủ công' : t.mode], ['Token', <Badge s={t.tokenStatus} />], ['Xác minh lúc', fmtDateTime(t.verifiedAt)], ['URL', t.url ? <a href={t.url} target="_blank" rel="noopener noreferrer">{t.url}</a> : '—'], ['Khu vực', t.area || '—'], ['Quy định', t.rules || '—'], ['Hard cap', `${t.maxPerDay} tin/ngày`], ['Giãn cách cùng căn', `${t.cooldownMinutes} phút`]]} />
          <div className="row gap wrap" style={{ marginTop: '.75rem' }}>
            <Btn disabled title="Live tắt mặc định ở bản demo">Kết nối OAuth (live)</Btn>
            {t.mode !== 'MOCK' && <Btn onClick={() => run((d, c) => connectMockTarget(d, c, t.id), 'Đã kết nối sandbox giả lập')}>Kết nối sandbox MOCK</Btn>}
            {t.mode === 'MOCK' && t.tokenStatus === 'VALID' && <Btn onClick={() => run((d, c) => setTokenStatus(d, c, t.id, 'EXPIRED'), (n) => `Token hết hạn – đã dừng ${n} job`)}>Giả lập token hết hạn</Btn>}
            {t.mode === 'MOCK' && t.tokenStatus !== 'VALID' && <Btn variant="primary" onClick={() => run((d, c) => connectMockTarget(d, c, t.id), 'Đã kết nối lại')}>Kết nối lại</Btn>}
            {t.mode !== 'MANUAL' && <Btn variant="danger" onClick={() => run((d, c) => disconnectTarget(d, c, t.id), 'Đã ngắt – chuyển thủ công')}>Ngắt kết nối</Btn>}
          </div>
        </Card>
        <Card title="Capability & cổng Live">
          <KeyVal items={Object.entries(t.capabilities).map(([k, v]) => [k, v ? <Badge s="PASS" label="Có (mock)" /> : <Badge s="MISSING" label="Không" />])} />
          <p className="small" style={{ marginTop: '.6rem' }}><strong>Điều kiện live:</strong> {LIVE_NOTES[t.platform]}</p>
          <p className="small muted">Cổng Live: owner xác nhận tài khoản, OAuth/token/scope, sandbox fixture, kiểm chính sách hiện hành, test 1 nội dung đã duyệt, lưu remote ID, đối soát, rollback thủ công; không bật tất cả kênh cùng lúc.</p>
        </Card>
      </div>
      <Card title={`Job của đích (${jobs.length})`}>
        {jobs.length === 0 ? <Empty>Chưa có.</Empty> : jobs.slice(0, 20).map((j) => <div key={j.id} className="row gap small"><strong>{j.code}</strong><Badge s={j.state} /><span className="muted">{fmtDateTime(j.scheduledAt)} {j.holdReason}</span></div>)}
      </Card>
      <Modal open={edit} onClose={() => setEdit(false)} title="Sửa đích"><TargetForm initial={t} onDone={() => setEdit(false)} /></Modal>
      <Confirm open={del} onClose={() => setDel(false)} danger title="Xóa đích" onConfirm={() => run((d, c) => deleteTarget(d, c, t.id), (r) => r === 'DELETED' ? 'Đã xóa' : 'Có lịch sử – chỉ tắt đích')}>Đích có lịch sử đăng sẽ chỉ bị tắt để giữ lịch sử.</Confirm>
    </>
  );
}

export function GroupsPage() {
  const { db, run } = useStore();
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<ChannelTarget | null>(null);
  const groups = db.targets.filter((t) => t.platform === 'facebook_group');
  return (
    <>
      <PageHeader title="Quản lý nhóm Facebook & quy định" id="S23" desc="Danh sách thủ công; thiết lập khoảng cách tối thiểu và quy tắc. Không auto scrape, không group bot." actions={<Btn variant="primary" onClick={() => setOpen(true)}>+ Thêm nhóm</Btn>} />
      <Card>
        {groups.length === 0 ? <Empty>Chưa có nhóm.</Empty> : <div className="table-wrap"><table><thead><tr><th>Nhóm</th><th>URL</th><th>Khu vực</th><th>Quy định</th><th>Nhịp đăng</th><th></th></tr></thead><tbody>
          {groups.map((g) => <tr key={g.id}><td><strong>{g.displayName}</strong> {!g.active && <Badge s="ARCHIVED" label="Tắt" />}</td><td className="small">{g.url ? <a href={g.url} target="_blank" rel="noopener noreferrer">{g.url}</a> : '—'}</td><td>{g.area}</td><td className="small">{g.rules}</td><td className="small">{g.maxPerDay} tin/ngày · giãn {g.cooldownMinutes}′</td>
            <td className="row gap"><Btn small onClick={() => setEdit(g)}>Sửa</Btn><Btn small variant="danger" onClick={() => run((d, c) => deleteTarget(d, c, g.id), (r) => r === 'DELETED' ? 'Đã xóa' : 'Có lịch sử – đã tắt')}>Xóa</Btn></td></tr>)}
        </tbody></table></div>}
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Thêm nhóm Facebook"><TargetForm platformFixed="facebook_group" onDone={() => setOpen(false)} /></Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Sửa nhóm">{edit && <TargetForm initial={edit} platformFixed="facebook_group" onDone={() => setEdit(null)} />}</Modal>
    </>
  );
}

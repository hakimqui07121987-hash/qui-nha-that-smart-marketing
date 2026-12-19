import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../store';
import { PageHeader, Card, Btn, Badge } from '../ui/kit';
import { fmtDateTime } from '../domain/util';

export function LoginPage() {
  const nav = useNavigate();
  useEffect(() => { document.title = 'Đăng nhập · Quí Nhà Thật Smart Marketing'; }, []);
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--navy)', padding: '1rem' }}>
      <div className="card" style={{ maxWidth: 460, width: '100%' }}>
        <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
          <div style={{ fontWeight: 800, fontSize: '1.4rem', color: 'var(--navy)' }}>QUÍ NHÀ THẬT</div>
          <div className="muted">SMART MARKETING 1.0 <span className="screen-id">S02</span></div>
          <div style={{ color: 'var(--gold)', fontStyle: 'italic', fontSize: '.9rem' }}>Nhà thật, giá trị thật, an cư trọn đời.</div>
        </div>
        <h2>Chọn chế độ</h2>
        <div className="stack" style={{ marginTop: '.75rem' }}>
          <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'space-between' }} onClick={() => nav('/marketing')}>
            <span>DEMO – dữ liệu giả lập, không cần đăng nhập</span><span>→</span>
          </button>
          <button className="btn" style={{ width: '100%', justifyContent: 'space-between' }} disabled title="Bản LIVE cần auth provider có session server + MFA, backend dùng chung và cổng Live từng kênh.">
            <span>LIVE – chưa triển khai (cần auth server &amp; backend)</span><span>🔒</span>
          </button>
        </div>
        <p className="muted small" style={{ marginTop: '1rem' }}>Bản demo lưu dữ liệu trong trình duyệt của bạn. Không nhập dữ liệu thật của chủ nhà/khách hàng vào demo.</p>
      </div>
    </div>
  );
}

export function HelpPage() {
  const { db, lastTick, workerTick } = useStore();
  const [health, setHealth] = useState<string>('đang kiểm tra…');
  useEffect(() => {
    fetch('/api/v1/health').then((r) => r.ok ? r.json() : Promise.reject(r.status)).then((j) => setHealth(`${j.status} · ${j.mode} · live ${j.live_connectors}`)).catch(() => setHealth('không truy cập được (chạy local không có worker?)'));
  }, []);
  let storage = 0;
  try { storage = (localStorage.getItem('qnt-smart-marketing-db') ?? '').length; } catch { /* */ }
  const steps: [string, string, string][] = [
    ['1. Nguồn nhà', '/marketing/properties', 'Đồng bộ CRM demo hoặc nhập CSV/XLSX/văn bản. Hệ thống chặn trùng CRM ID, gợi ý trùng gần đúng.'],
    ['2. Xác minh', '/marketing/properties', 'Mở hồ sơ nhà → Cổng xác minh: checklist chủ đồng ý, giá, còn bán, khảo sát, ảnh thực, giấy tờ, nhược điểm (có hạn).'],
    ['3. Ảnh thật', '/marketing/media/images', 'Tải ảnh (kiểm MIME thực, checksum), xác nhận quyền & ảnh thực, che thông tin riêng tư, crop/logo/ảnh bìa giá.'],
    ['4. Soạn & duyệt', '/marketing/composer', 'Tạo bản nháp từ snapshot đã xác minh → kiểm duyệt (giá, PII, cụm từ cấm, ảnh) → duyệt phiên bản bất biến.'],
    ['5. Lịch & đăng', '/marketing/calendar', 'Lên lịch giờ VN, kiểm tần suất. Đến giờ → gói đăng thủ công → Quí tự đăng → dán URL xác nhận.'],
    ['6. Đổi giá / đã bán', '/marketing/tasks/property-changes', 'Giả lập đổi giá hoặc dừng bán: lịch bị giữ/hủy, bài cần sửa/gỡ, xác nhận khi có bằng chứng.'],
    ['7. Khách & báo cáo', '/marketing/leads', 'Ghi lead gắn bài đăng, consent, đồng bộ CRM thủ công, nhắc chăm sóc; xem KPI, CPL, chiến lược.'],
  ];
  const mocks = [
    ['AI soạn bài / trích xuất / trả lời / chiến lược', 'Mẫu DNA + rule engine (fallback có nhãn) – chưa gọi provider AI'],
    ['CRM', 'Adapter demo (dữ liệu CRM giả lập + xuất/nhập CSV) – SMART CRM chưa có API'],
    ['Facebook / Zalo / TikTok / YouTube / Website / rao vặt', 'Thủ công (gói đăng + URL). Fanpage sandbox = MOCK giả lập. API live: TẮT'],
    ['Worker / hàng đợi', 'Chạy trong tab trình duyệt mỗi 30 giây (mô phỏng lease/retry/UNKNOWN)'],
    ['Lưu trữ ảnh/video', 'IndexedDB trên máy (private) – bản live cần object storage private + signed URL'],
    ['Video AI', 'Job mô phỏng: cắt đoạn + phụ đề xem trước, không render file'],
  ];
  return (
    <>
      <PageHeader title="Trạng thái hệ thống & hướng dẫn lần đầu" id="S43" />
      <div className="grid g2">
        <Card title="Trạng thái">
          <ul className="stack" style={{ paddingLeft: '1rem', margin: 0 }}>
            <li>Chế độ workspace: <Badge s="DEMO" label={db.workspace.mode} /> · Múi giờ {db.workspace.timezone}</li>
            <li>Health endpoint <code>/api/v1/health</code>: {health}</li>
            <li>Worker gần nhất: {lastTick ? fmtDateTime(lastTick) : '—'} <Btn small onClick={workerTick}>Chạy ngay</Btn></li>
            <li>Hàng đợi: {db.jobs.filter((j) => j.state === 'QUEUED').length} chờ · {db.jobs.filter((j) => j.state === 'UNKNOWN').length} không rõ · {db.tasks.filter((t) => t.status === 'OPEN').length} việc mở</li>
            <li>Dung lượng dữ liệu trên trình duyệt: ~{Math.round(storage / 1024)} KB</li>
          </ul>
        </Card>
        <Card title="Thành phần MOCK / thật">
          <div className="table-wrap"><table><thead><tr><th>Thành phần</th><th>Trạng thái trong demo</th></tr></thead><tbody>
            {mocks.map(([a, b]) => <tr key={a}><td>{a}</td><td className="small">{b}</td></tr>)}
          </tbody></table></div>
        </Card>
      </div>
      <Card title="Luồng thử nghiệm đề xuất (UAT T14)">
        <ol className="stack" style={{ paddingLeft: '1.2rem', margin: 0 }}>
          {steps.map(([t, to, d]) => <li key={t}><Link to={to}><strong>{t}</strong></Link> – {d}</li>)}
        </ol>
      </Card>
      <Card title="Nguyên tắc DNA áp dụng trong phần mềm">
        <ul style={{ margin: 0, paddingLeft: '1.2rem' }} className="small">
          <li><strong>THẬT</strong>: chặn ảnh mẫu/ảnh căn khác, giá phải khớp giá chính chủ đã xác minh.</li>
          <li><strong>CHUẨN</strong>: checklist xác minh có hạn, bằng chứng riêng tư; không chứng nhận pháp lý.</li>
          <li><strong>TÂM</strong>: bắt buộc nêu nhược điểm quan trọng; cấm “giá sốc”, “cam kết tăng giá”, hối thúc.</li>
          <li><strong>TÍN</strong>: chặn số điện thoại chủ/khách, địa chỉ chi tiết, giá nội bộ; chỉ số công khai {db.brand.publicPhone}.</li>
          <li><strong>ĐỒNG HÀNH</strong>: lead gắn bài đăng, nhắc chăm sóc; không tự gửi tin cho khách.</li>
        </ul>
      </Card>
    </>
  );
}

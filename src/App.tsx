import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useLocation, Link } from 'react-router-dom';
import { StoreProvider, useStore } from './store';
import { fmtDateTime } from './domain/util';
import { Icon, type IconName } from './ui/icons';
import Dashboard from './pages/Dashboard';
import { LoginPage, HelpPage } from './pages/Misc';
import { PropertiesPage, PropertyDetailPage, VerificationPage, PriorityPage, StopPage } from './pages/Properties';
import { ImportPage, ImportReviewPage, DuplicatesPage } from './pages/Import';
import { ComposerPage, VariantsPage, PreviewPage, ScriptsPage, OwnerCampaignPage, ReviewPage } from './pages/Composer';
import { ImagesPage, ImageEditPage, VideosPage, VideoEditPage, PrivacyPage } from './pages/Media';
import { ChannelsPage, ChannelDetailPage, GroupsPage } from './pages/Channels';
import { CalendarPage, NewSchedulePage, BatchPage } from './pages/Calendar';
import { JobsPage, ManualPackPage } from './pages/Jobs';
import { PostsPage, PostDetailPage, PropertyChangesPage } from './pages/Posts';
import { LeadsPage, LeadDetailPage, LeadSyncPage, LeadReplyPage, FollowupsPage } from './pages/Leads';
import { AnalyticsPage, CostsPage, StrategyPage } from './pages/Analytics';
import { SettingsPage, AuditPage } from './pages/Admin';
import { Assistant } from './ui/Assistant';

interface NavItem { to: string; label: string; icon: IconName; match: RegExp }
const M = (s: string) => new RegExp(`^/marketing/(${s})(/|$)`);
const NAV: { title?: string; items: NavItem[] }[] = [
  { items: [{ to: '/marketing', label: 'Tổng quan', icon: 'home', match: /^\/marketing\/?$/ }] },
  { title: 'Nguồn nhà', items: [
    { to: '/marketing/properties', label: 'Kho nhà', icon: 'layers', match: M('properties') },
    { to: '/marketing/import', label: 'Nhập nguồn', icon: 'plusSquare', match: M('import|duplicates') },
  ] },
  { title: 'Studio', items: [
    { to: '/marketing/composer', label: 'Soạn tin AI', icon: 'sparkles', match: M('composer|contents|review|owner-campaign') },
    { to: '/marketing/scripts', label: 'Kịch bản', icon: 'script', match: M('scripts') },
    { to: '/marketing/media/images', label: 'Thư viện ảnh', icon: 'image', match: M('media/images|media/privacy') },
    { to: '/marketing/media/videos', label: 'Kho video', icon: 'video', match: M('media/videos') },
  ] },
  { title: 'Đăng tin', items: [
    { to: '/marketing/channels', label: 'Kênh & nhóm', icon: 'megaphone', match: M('channels|groups') },
    { to: '/marketing/calendar', label: 'Lịch đăng', icon: 'calendar', match: M('calendar|batch') },
    { to: '/marketing/jobs', label: 'Hàng đợi', icon: 'queue', match: M('jobs') },
    { to: '/marketing/posts', label: 'Lịch sử', icon: 'clock', match: M('posts|tasks') },
  ] },
  { title: 'Khách mua', items: [
    { to: '/marketing/leads', label: 'Khách quan tâm', icon: 'users', match: M('leads') },
    { to: '/marketing/followups', label: 'Việc chăm sóc', icon: 'checkSquare', match: M('followups') },
  ] },
  { title: 'Báo cáo', items: [
    { to: '/marketing/analytics', label: 'Hiệu quả', icon: 'bars', match: M('analytics|strategy') },
    { to: '/marketing/costs', label: 'Chi phí', icon: 'database', match: M('costs') },
  ] },
  { items: [{ to: '/marketing/settings', label: 'Cài đặt', icon: 'settings', match: M('settings|admin|help') }] },
];

/** Breadcrumb theo thiết kế: ⌂ / Nhóm / Trang. */
const CRUMBS: [RegExp, string[]][] = [
  [/^\/marketing\/?$/, ['Đăng tin', 'Tổng quan đăng tin']],
  [M('properties/priority'), ['Nguồn nhà', 'Ưu tiên nguồn']],
  [/^\/marketing\/properties\/[^/]+\/verification/, ['Nguồn nhà', 'Kho nhà', 'Xác minh']],
  [/^\/marketing\/properties\/[^/]+\/stop/, ['Nguồn nhà', 'Kho nhà', 'Dừng quảng bá']],
  [/^\/marketing\/properties\/[^/]+/, ['Nguồn nhà', 'Kho nhà', 'Chi tiết nhà']],
  [M('properties'), ['Nguồn nhà', 'Kho nhà marketing']],
  [/^\/marketing\/import\/[^/]+\/review/, ['Nguồn nhà', 'Nhập nguồn', 'Rà soát dữ liệu']],
  [M('import'), ['Nguồn nhà', 'Nhập nguồn']],
  [M('duplicates'), ['Nguồn nhà', 'Xử lý trùng']],
  [M('composer'), ['Studio', 'Soạn tin AI']],
  [/^\/marketing\/contents\/[^/]+\/variants/, ['Studio', 'Soạn tin AI', 'Biến thể']],
  [/^\/marketing\/contents\/[^/]+\/preview/, ['Studio', 'Soạn tin AI', 'Xem trước']],
  [M('scripts'), ['Studio', 'Kịch bản video']],
  [M('owner-campaign'), ['Studio', 'Tìm nguồn chính chủ']],
  [M('review'), ['Đăng tin', 'Kiểm duyệt & phê duyệt']],
  [/^\/marketing\/media\/images\/[^/]+\/edit/, ['Studio', 'Thư viện ảnh', 'Chỉnh ảnh']],
  [M('media/images'), ['Đăng tin', 'Thư viện ảnh theo nhà']],
  [/^\/marketing\/media\/videos\/[^/]+\/edit/, ['Studio', 'Kho video', 'Dựng video']],
  [M('media/videos'), ['Studio', 'Kho video']],
  [M('media/privacy'), ['Studio', 'Quyền riêng tư media']],
  [/^\/marketing\/channels\/[^/]+/, ['Đăng tin', 'Kênh & nhóm', 'Chi tiết kênh']],
  [M('channels'), ['Đăng tin', 'Kênh & nhóm', 'Danh sách kênh']],
  [M('groups'), ['Đăng tin', 'Kênh & nhóm', 'Nhóm Facebook']],
  [M('calendar/new'), ['Đăng tin', 'Lịch đăng', 'Tạo lịch đăng']],
  [M('calendar'), ['Đăng tin', 'Lịch đăng đa kênh']],
  [M('batch'), ['Đăng tin', 'Lịch đăng', 'Đăng nhiều tin']],
  [/^\/marketing\/jobs\/[^/]+\/manual/, ['Đăng tin', 'Hàng đợi', 'Gói đăng thủ công']],
  [M('jobs'), ['Đăng tin', 'Hàng đợi đăng tin']],
  [/^\/marketing\/posts\/[^/]+/, ['Đăng tin', 'Lịch sử đăng tin', 'Chi tiết tin']],
  [M('posts'), ['Đăng tin', 'Lịch sử đăng tin']],
  [M('tasks'), ['Đăng tin', 'Thay đổi giá & hết hạn']],
  [M('leads/sync'), ['Khách mua', 'Đồng bộ CRM']],
  [/^\/marketing\/leads\/[^/]+\/reply/, ['Khách mua', 'Khách quan tâm', 'Gợi ý trả lời']],
  [/^\/marketing\/leads\/new/, ['Khách mua', 'Khách quan tâm', 'Ghi nhận khách']],
  [/^\/marketing\/leads\/[^/]+/, ['Khách mua', 'Khách quan tâm', 'Chi tiết khách']],
  [M('leads'), ['Khách mua', 'Khách quan tâm & phân loại']],
  [M('followups'), ['Khách mua', 'Việc chăm sóc']],
  [M('analytics'), ['Báo cáo', 'Hiệu quả bài và kênh']],
  [M('costs'), ['Báo cáo', 'Chi phí']],
  [M('strategy'), ['Báo cáo', 'Trợ lý chiến lược']],
  [M('settings'), ['Cài đặt', 'Cấu hình thương hiệu']],
  [M('admin'), ['Cài đặt', 'Nhật ký & sao lưu']],
  [M('help'), ['Cài đặt', 'Hướng dẫn & trạng thái']],
];

function Roof() {
  return (
    <svg className="brand-roof" viewBox="0 0 76 34" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 31 38 4l34 27" /><path d="M53 15.5V7h7v14" />
    </svg>
  );
}

function Layout({ children }: { children: React.ReactNode }) {
  const { db, toasts, dismiss, run, lastTick, workerTick } = useStore();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  useEffect(() => { setOpen(false); setMenu(false); window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => {
    if (!menu) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [menu]);
  const unread = db.notifications.filter((n) => !n.read).length;
  const crumbs = CRUMBS.find(([re]) => re.test(loc.pathname))?.[1] ?? ['Trang'];
  const userName = db.user.name.replace(/\s*\(demo\)\s*$/i, '');
  return (
    <div className="app">
      <a href="#main" className="skip-link">Bỏ qua tới nội dung</a>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <aside className={`sidebar${open ? ' open' : ''}`} aria-label="Điều hướng">
        <Link to="/marketing" className="brand" title={db.brand.slogan}>
          <Roof />
          <span className="brand-name">QUÍ NHÀ THẬT</span>
          <span className="brand-sub">SMART MARKETING 1.0</span>
        </Link>
        <nav className="nav">
          {NAV.map((g, gi) => (
            <div key={gi}>
              {gi > 0 && <div className="nav-sep" />}
              {g.title && <div className="nav-title">{g.title}:</div>}
              {g.items.map((it) => (
                <NavLink key={it.to} to={it.to} className={() => (it.match.test(loc.pathname) ? 'active' : '')} aria-current={it.match.test(loc.pathname) ? 'page' : undefined}>
                  <Icon name={it.icon} size={22} />{it.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" aria-label="Mở menu" onClick={() => setOpen(true)}><Icon name="menu" size={22} /></button>
          <nav className="crumbs" aria-label="Vị trí">
            <Link to="/marketing" aria-label="Tổng quan"><Icon name="home" size={22} /></Link>
            {crumbs.map((c, i) => (
              <React.Fragment key={i}>
                <span className="sep">/</span>
                {i === crumbs.length - 1 ? <strong aria-current="page">{c}</strong> : <span className="mid hide-sm">{c}</span>}
              </React.Fragment>
            ))}
          </nav>
          <span className="grow" />
          <span className="trial hide-sm" title="Bản thử nghiệm: dữ liệu giả lập, lưu trong trình duyệt này. Kết nối API live đang tắt.">BẢN THỬ NGHIỆM</span>
          <span className="vsep hide-sm" />
          <button className="userbtn" aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
            <span className="avatar-q">Q{unread > 0 && <span className="dot" aria-label={`${unread} thông báo chưa đọc`}>{unread}</span>}</span>
            <span className="hide-sm">{userName}</span>
            <Icon name="chevronDown" size={18} />
          </button>
        </header>
        {menu && <div className="scrim" style={{ background: 'transparent', zIndex: 55 }} onClick={() => setMenu(false)} />}
        {menu && (
          <div className="user-menu" role="dialog" aria-label="Tài khoản và thông báo">
            <div className="um-head">
              <strong>{userName}</strong> <span className="badge badge-amber">Chủ sở hữu</span>
              <div className="muted small">{db.brand.slogan}</div>
            </div>
            <div className="um-sec small">
              <div>Chế độ: <strong>Bản thử nghiệm</strong> · dữ liệu giả lập trong trình duyệt</div>
              <div>Kết nối API live: <strong>tắt</strong> · Worker: {lastTick ? fmtDateTime(lastTick) : '—'}</div>
              <button className="btn btn-sm" style={{ marginTop: '.4rem' }} onClick={() => { workerTick(); setMenu(false); }}>Chạy worker ngay</button>
            </div>
            <div className="um-sec row between">
              <strong className="small">Thông báo ({unread} chưa đọc)</strong>
              {unread > 0 && <button className="btn btn-sm btn-ghost" onClick={() => run((d) => d.notifications.forEach((n) => (n.read = true)))}>Đánh dấu đã đọc</button>}
            </div>
            <div className="notif-items">
              {db.notifications.length === 0 && <p className="muted small" style={{ padding: '.4rem 1rem' }}>Chưa có thông báo.</p>}
              {db.notifications.slice(0, 20).map((n) => (
                <Link key={n.id} to={n.link} className={n.read ? '' : 'unread'} onClick={() => run((d) => { const x = d.notifications.find((y) => y.id === n.id); if (x) x.read = true; })}>
                  <div>{n.text}</div><div className="muted small">{fmtDateTime(n.at)}</div>
                </Link>
              ))}
            </div>
            <div className="um-links" style={{ borderTop: '1px solid var(--line-2)', padding: '.3rem 0' }}>
              <Link to="/marketing/help"><Icon name="info" size={18} />Hướng dẫn & trạng thái</Link>
              <Link to="/marketing/admin/audit"><Icon name="clipboard" size={18} />Nhật ký & sao lưu</Link>
              <Link to="/login"><Icon name="logout" size={18} />Chọn chế độ (Demo / Live)</Link>
            </div>
          </div>
        )}
        <main id="main" className="content" tabIndex={-1}>{children}</main>
      </div>
      <Assistant />
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'err' ? 'alert' : 'status'}><span>{t.text}</span><button aria-label="Đóng" onClick={() => dismiss(t.id)}>✕</button></div>)}
      </div>
    </div>
  );
}

function NotFound() {
  return <div className="card"><h2>Không tìm thấy trang</h2><p><Link to="/marketing">Về tổng quan</Link></p></div>;
}

export default function App() {
  return (
    <StoreProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/marketing" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/marketing/*" element={
            <Layout>
              <Routes>
                <Route index element={<Dashboard />} />
                <Route path="properties" element={<PropertiesPage />} />
                <Route path="properties/priority" element={<PriorityPage />} />
                <Route path="properties/:id" element={<PropertyDetailPage />} />
                <Route path="properties/:id/verification" element={<VerificationPage />} />
                <Route path="properties/:id/stop" element={<StopPage />} />
                <Route path="import" element={<ImportPage />} />
                <Route path="import/:id/review" element={<ImportReviewPage />} />
                <Route path="duplicates" element={<DuplicatesPage />} />
                <Route path="composer" element={<ComposerPage />} />
                <Route path="contents/:id/variants" element={<VariantsPage />} />
                <Route path="contents/:id/preview" element={<PreviewPage />} />
                <Route path="scripts" element={<ScriptsPage />} />
                <Route path="owner-campaign" element={<OwnerCampaignPage />} />
                <Route path="review/:id" element={<ReviewPage />} />
                <Route path="media/images" element={<ImagesPage />} />
                <Route path="media/images/:id/edit" element={<ImageEditPage />} />
                <Route path="media/videos" element={<VideosPage />} />
                <Route path="media/videos/:id/edit" element={<VideoEditPage />} />
                <Route path="media/privacy" element={<PrivacyPage />} />
                <Route path="channels" element={<ChannelsPage />} />
                <Route path="channels/:id" element={<ChannelDetailPage />} />
                <Route path="groups" element={<GroupsPage />} />
                <Route path="calendar" element={<CalendarPage />} />
                <Route path="calendar/new" element={<NewSchedulePage />} />
                <Route path="batch" element={<BatchPage />} />
                <Route path="jobs" element={<JobsPage />} />
                <Route path="jobs/:id/manual" element={<ManualPackPage />} />
                <Route path="posts" element={<PostsPage />} />
                <Route path="posts/:id" element={<PostDetailPage />} />
                <Route path="tasks/property-changes" element={<PropertyChangesPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="leads" element={<LeadsPage />} />
                <Route path="leads/sync" element={<LeadSyncPage />} />
                <Route path="leads/:id" element={<LeadDetailPage />} />
                <Route path="leads/:id/reply" element={<LeadReplyPage />} />
                <Route path="followups" element={<FollowupsPage />} />
                <Route path="analytics" element={<AnalyticsPage />} />
                <Route path="costs" element={<CostsPage />} />
                <Route path="strategy" element={<StrategyPage />} />
                <Route path="admin/audit" element={<AuditPage />} />
                <Route path="help" element={<HelpPage />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Layout>
          } />
          <Route path="*" element={<Navigate to="/marketing" replace />} />
        </Routes>
      </BrowserRouter>
    </StoreProvider>
  );
}

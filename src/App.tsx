import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useLocation, Link } from 'react-router-dom';
import { StoreProvider, useStore } from './store';
import { fmtDateTime } from './domain/util';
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

const NAV: { title: string; items: [string, string][] }[] = [
  { title: 'Tổng quan', items: [['/marketing', 'Tổng quan'], ['/marketing/tasks/property-changes', 'Thay đổi giá & hết hạn']] },
  { title: 'Nguồn nhà', items: [['/marketing/properties', 'Kho nhà'], ['/marketing/import', 'Nhập nguồn'], ['/marketing/duplicates', 'Xử lý trùng'], ['/marketing/properties/priority', 'Ưu tiên nguồn']] },
  { title: 'Nội dung', items: [['/marketing/composer', 'Trình soạn tin'], ['/marketing/scripts', 'Kịch bản video'], ['/marketing/owner-campaign', 'Tìm nguồn chính chủ']] },
  { title: 'Ảnh & video', items: [['/marketing/media/images', 'Thư viện ảnh'], ['/marketing/media/videos', 'Kho video'], ['/marketing/media/privacy', 'Quyền riêng tư media']] },
  { title: 'Kênh & lịch', items: [['/marketing/channels', 'Kênh đăng'], ['/marketing/groups', 'Nhóm Facebook'], ['/marketing/calendar', 'Lịch đăng'], ['/marketing/batch', 'Đăng nhiều tin'], ['/marketing/jobs', 'Hàng đợi & lỗi'], ['/marketing/posts', 'Tin đã đăng']] },
  { title: 'Khách & CRM', items: [['/marketing/leads', 'Khách quan tâm'], ['/marketing/followups', 'Việc chăm sóc'], ['/marketing/leads/sync', 'Đồng bộ CRM']] },
  { title: 'Báo cáo', items: [['/marketing/analytics', 'Hiệu quả bài & kênh'], ['/marketing/costs', 'Chi phí'], ['/marketing/strategy', 'Trợ lý chiến lược']] },
  { title: 'Hệ thống', items: [['/marketing/settings', 'Cài đặt thương hiệu'], ['/marketing/admin/audit', 'Nhật ký & sao lưu'], ['/marketing/help', 'Hướng dẫn & trạng thái']] },
];

function Layout({ children }: { children: React.ReactNode }) {
  const { db, toasts, dismiss, run, lastTick } = useStore();
  const [open, setOpen] = useState(false);
  const [notif, setNotif] = useState(false);
  const loc = useLocation();
  useEffect(() => { setOpen(false); setNotif(false); window.scrollTo(0, 0); }, [loc.pathname]);
  const unread = db.notifications.filter((n) => !n.read).length;
  const openTasks = db.tasks.filter((t) => t.status === 'OPEN').length;
  return (
    <div className="app">
      <a href="#main" className="skip-link">Bỏ qua tới nội dung</a>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <aside className={`sidebar${open ? ' open' : ''}`} aria-label="Điều hướng">
        <div className="brand">
          <div className="brand-name">QUÍ NHÀ THẬT</div>
          <div className="brand-sub">SMART MARKETING 1.0</div>
          <div className="brand-slogan">{db.brand.slogan}</div>
        </div>
        <nav className="nav">
          {NAV.map((g) => (
            <div className="nav-group" key={g.title}>
              <div className="nav-title">{g.title}</div>
              {g.items.map(([to, label]) => (
                <NavLink key={to} to={to} end={to === '/marketing' || to === '/marketing/properties' || to === '/marketing/leads'}>
                  {label}{to.includes('property-changes') && openTasks > 0 && <> <span className="dot">{openTasks}</span></>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" aria-label="Mở menu" onClick={() => setOpen(true)}>☰</button>
          <span className="demo-pill" title="Dữ liệu giả lập, lưu trong trình duyệt này. Không có kết nối live.">DEMO</span>
          <span className="muted small hide-sm">Dữ liệu giả lập · lưu trên trình duyệt · kết nối live: tắt</span>
          <span className="grow" />
          <span className="muted small hide-sm" title="Worker mô phỏng chạy mỗi 30 giây khi tab đang mở">Worker: {lastTick ? fmtDateTime(lastTick) : '—'}</span>
          <div style={{ position: 'relative' }}>
            <button className="icon-btn" aria-label={`Thông báo (${unread} chưa đọc)`} onClick={() => { setNotif((v) => !v); }}>🔔{unread > 0 && <span className="dot">{unread}</span>}</button>
          </div>
          <span className="small hide-sm"><strong>{db.user.name}</strong></span>
        </header>
        {notif && (
          <div className="notif-list" role="dialog" aria-label="Thông báo trong ứng dụng">
            <div className="row between" style={{ padding: '.5rem .8rem' }}>
              <strong>Thông báo</strong>
              <button className="btn btn-sm" onClick={() => run((d) => d.notifications.forEach((n) => (n.read = true)))}>Đánh dấu đã đọc</button>
            </div>
            {db.notifications.length === 0 && <p className="muted" style={{ padding: '.8rem' }}>Chưa có thông báo.</p>}
            {db.notifications.slice(0, 30).map((n) => (
              <Link key={n.id} to={n.link} className={n.read ? '' : 'unread'} onClick={() => run((d) => { const x = d.notifications.find((y) => y.id === n.id); if (x) x.read = true; })}>
                <div>{n.text}</div><div className="muted small">{fmtDateTime(n.at)}</div>
              </Link>
            ))}
          </div>
        )}
        <main id="main" className="content" tabIndex={-1}>{children}</main>
      </div>
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'err' ? 'alert' : 'status'}><span>{t.text}</span><button aria-label="Đóng" onClick={() => dismiss(t.id)}>✕</button></div>)}
      </div>
    </div>
  );
}

function NotFound() {
  return <div className="card"><h1>Không tìm thấy trang</h1><p><Link to="/marketing">Về tổng quan</Link></p></div>;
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

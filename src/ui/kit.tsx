import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { blobUrl } from '../lib/idb';
import type { Asset } from '../domain/types';

export function PageHeader({ title, id, desc, actions, badge }: { title: string; id?: string; desc?: React.ReactNode; actions?: React.ReactNode; badge?: React.ReactNode }) {
  useEffect(() => { document.title = `${title} · Quí Nhà Thật Smart Marketing`; }, [title]);
  return (
    <div className="page-head">
      <div>
        <div className="title-row"><h1 data-screen={id}>{title}</h1>{badge}</div>
        {desc && <p className="desc">{desc}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'default'; small?: boolean };
export function Btn({ variant = 'default', small, className = '', ...p }: BtnProps) {
  return <button type="button" {...p} className={`btn btn-${variant}${small ? ' btn-sm' : ''} ${className}`} />;
}

export function Card({ title, children, actions, className = '' }: { title?: React.ReactNode; children: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && <div className="card-head"><h2>{title}</h2>{actions && <div className="row gap wrap">{actions}</div>}</div>}
      {children}
    </section>
  );
}

const TONES: Record<string, string> = {
  VERIFIED: 'green', APPROVED: 'green', ACTIVE: 'green', MANUAL_CONFIRMED: 'green', SUCCEEDED: 'green', SUCCESS: 'green', PASS: 'green', DONE: 'green', UPDATED: 'green', REMOVED: 'gray', PREVIEW_READY: 'green', VALID: 'green',
  DRAFT: 'gray', STAGING: 'gray', PLANNED: 'gray', ARCHIVED: 'gray', CANCELLED: 'gray', SUPERSEDED: 'gray', MISSING: 'gray', NONE: 'gray', DISMISSED: 'gray', CLOSED: 'gray', LOST: 'gray',
  PENDING_VERIFICATION: 'amber', REVIEW_PENDING: 'amber', REVIEW_REQUIRED: 'amber', QUEUED: 'blue', READY: 'blue', RUNNING: 'blue', MANUAL_PENDING: 'amber', PENDING: 'amber', OPEN: 'amber', PENDING_EVIDENCE: 'amber', NEEDS_UPDATE: 'amber', MANUAL_REQUIRED: 'amber', QUARANTINED: 'amber', WARM: 'amber', NEW: 'blue',
  STALE: 'red', STOPPED: 'red', REJECTED: 'red', FAILED: 'red', UNKNOWN: 'red', HOLD: 'red', FAIL: 'red', EXPIRED: 'red', INVALIDATED: 'red', NEEDS_REMOVAL: 'red', CONFLICT: 'red', REVOKED: 'red', HOT: 'red', COLD: 'blue',
  MOCK_SUCCEEDED: 'purple', MOCK: 'purple', MANUAL: 'blue', API: 'green', DEMO: 'purple', DEMO_SAMPLE: 'purple',
};
export const STATUS_VI: Record<string, string> = {
  DRAFT: 'Nháp', STAGING: 'Chờ xử lý', PENDING_VERIFICATION: 'Chờ xác minh', VERIFIED: 'Đã xác minh', STALE: 'Cần xác minh lại', STOPPED: 'Dừng quảng bá', ARCHIVED: 'Lưu trữ',
  REVIEW_PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', SUPERSEDED: 'Đã thay thế', REJECTED: 'Từ chối', PLANNED: 'Đã lên kế hoạch', READY: 'Sẵn sàng', QUEUED: 'Trong hàng đợi',
  RUNNING: 'Đang gửi', SUCCEEDED: 'Thành công', FAILED: 'Lỗi', UNKNOWN: 'Không xác định', HOLD: 'Tạm giữ', CANCELLED: 'Đã hủy', MANUAL_PENDING: 'Chờ đăng thủ công',
  MANUAL_CONFIRMED: 'Đã đăng (thủ công)', MOCK_SUCCEEDED: 'Mock thành công', ACTIVE: 'Đang hiển thị', PENDING_EVIDENCE: 'Chờ bằng chứng', NEEDS_UPDATE: 'Cần cập nhật', NEEDS_REMOVAL: 'Cần gỡ',
  UPDATED: 'Đã cập nhật', REMOVED: 'Đã gỡ', PASS: 'Đạt', PENDING: 'Đang chờ', FAIL: 'Không đạt', EXPIRED: 'Hết hạn', MISSING: 'Thiếu', INVALIDATED: 'Mất hiệu lực',
  REVIEW_REQUIRED: 'Cần duyệt', QUARANTINED: 'Cách ly', OPEN: 'Mở', DONE: 'Xong', DISMISSED: 'Bác bỏ', MANUAL: 'Thủ công', MOCK: 'Mock/Demo', API: 'API live',
  VALID: 'Hợp lệ', NONE: 'Chưa kết nối', REVOKED: 'Thu hồi', PREVIEW_READY: 'Có bản xem trước', DEMO_SAMPLE: 'Ảnh mẫu', HOT: 'Nóng', WARM: 'Ấm', COLD: 'Lạnh',
  NEW: 'Mới', QUALIFIED: 'Đã lọc', FOLLOW_UP: 'Chăm sóc', VIEWING: 'Hẹn xem', CLOSED: 'Đã chốt', LOST: 'Dừng', SUCCESS: 'Đã đồng bộ', MANUAL_REQUIRED: 'Chờ xuất/nhập', CONFLICT: 'Xung đột',
};
export function Badge({ s, label, tone }: { s?: string; label?: string; tone?: string }) {
  const t = tone ?? TONES[s ?? ''] ?? 'gray';
  return <span className={`badge badge-${t}`}>{label ?? STATUS_VI[s ?? ''] ?? s}</span>;
}

export function Field({ label, children, hint, error }: { label: string; children: React.ReactNode; hint?: React.ReactNode; error?: string | null }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
      {error && <span className="field-error" role="alert">{error}</span>}
    </label>
  );
}

export function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return <div className="empty"><p>{children}</p>{action}</div>;
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? []).filter((x) => !x.hasAttribute('disabled'));
    setTimeout(() => (focusables()[1] ?? focusables()[0])?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') {
        const f = focusables(); if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="modal-head"><h2>{title}</h2><button className="icon-btn" aria-label="Đóng" onClick={onClose}>✕</button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ open, onClose, onConfirm, title, children, confirmLabel = 'Xác nhận', danger }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; children: React.ReactNode; confirmLabel?: string; danger?: boolean }) {
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<><Btn onClick={onClose}>Hủy</Btn><Btn variant={danger ? 'danger' : 'primary'} onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</Btn></>}>
      {children}
    </Modal>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: { key: string; label: React.ReactNode }[]; value: string; onChange: (k: string) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => <button key={t.key} role="tab" aria-selected={value === t.key} className={`tab${value === t.key ? ' active' : ''}`} onClick={() => onChange(t.key)}>{t.label}</button>)}
    </div>
  );
}

export function Stat({ label, value, sub, to, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; to?: string; tone?: string }) {
  const inner = <><span className="stat-label">{label}</span><span className={`stat-value ${tone ? 'tone-' + tone : ''}`}>{value}</span>{sub && <span className="stat-sub">{sub}</span>}</>;
  return to ? <Link to={to} className="stat">{inner}</Link> : <div className="stat">{inner}</div>;
}

export function Thumb({ asset, size = 96 }: { asset: Asset | undefined | null; size?: number }) {
  const [src, setSrc] = useState<string | null>(asset?.thumbDataUrl ?? null);
  useEffect(() => {
    let alive = true;
    if (asset?.thumbDataUrl) setSrc(asset.thumbDataUrl);
    else if (asset?.blobKey) blobUrl(asset.blobKey).then((u) => alive && setSrc(u));
    else setSrc(null);
    return () => { alive = false; };
  }, [asset?.id, asset?.thumbDataUrl, asset?.blobKey]);
  if (!asset) return <div className="thumb thumb-empty" style={{ width: size, height: size * 0.75 }}>Chưa có ảnh</div>;
  return src ? <img className="thumb" src={src} alt={asset.filename} style={{ width: size, height: size * 0.75 }} loading="lazy" /> : <div className="thumb thumb-empty" style={{ width: size, height: size * 0.75 }}>{asset.type === 'VIDEO' ? '🎬' : '…'}</div>;
}

export function download(filename: string, data: Blob | string, mime = 'text/plain;charset=utf-8') {
  const blob = typeof data === 'string' ? new Blob([data], { type: mime }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

export function Issues({ issues }: { issues: { severity: string; reason: string; code: string; expected?: string; actual?: string }[] }) {
  if (!issues.length) return <p className="ok-text">✓ Không có lỗi chặn hay cảnh báo.</p>;
  return (
    <ul className="issues">
      {issues.map((i, k) => (
        <li key={k} className={i.severity === 'BLOCK' ? 'issue-block' : 'issue-warn'}>
          <strong>{i.severity === 'BLOCK' ? '⛔ Chặn' : '⚠️ Cảnh báo'}</strong> {i.reason}
          {(i.expected || i.actual) && <span className="muted"> (đúng: {i.expected ?? '—'} · trong bài: {i.actual ?? '—'})</span>}
          <code className="code-tag">{i.code}</code>
        </li>
      ))}
    </ul>
  );
}

export function KeyVal({ items }: { items: [React.ReactNode, React.ReactNode][] }) {
  return <dl className="kv">{items.map(([k, v], i) => <React.Fragment key={i}><dt>{k}</dt><dd>{v ?? '—'}</dd></React.Fragment>)}</dl>;
}

export function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

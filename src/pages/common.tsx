// Hàm hiển thị dùng chung cho các màn hình theo bộ thiết kế.
import type { DB, Post, Property } from '../domain/types';
import { verificationStatus } from '../domain/property';
import { Pill } from '../ui/shared';

export const FAMILIES: { fam: string; label: string; kind: string }[] = [
  { fam: 'facebook', label: 'Facebook', kind: 'facebook_page' },
  { fam: 'zalo', label: 'Zalo', kind: 'zalo_personal' },
  { fam: 'tiktok', label: 'TikTok', kind: 'tiktok' },
  { fam: 'youtube', label: 'YouTube', kind: 'youtube' },
  { fam: 'website', label: 'Website', kind: 'website' },
  { fam: 'classifieds', label: 'Tin BĐS', kind: 'classifieds' },
];
export const famOf = (kind: string) => kind.split('_')[0];

interface Range { from: string; to: string }
const inRange = (iso: string, r: Range) => iso >= r.from && iso <= r.to;

/** Số liệu lượt xem mới nhất của bài, tách theo nguồn. `real` = chỉ MANUAL/API (không tính mô phỏng). */
export function latestViews(db: DB, postId: string, real: boolean): number | null {
  const ms = db.metrics.filter((m) => m.postId === postId && m.metric === 'views' && m.kind === 'CUMULATIVE' && (!real || m.source !== 'MOCK')).sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  return ms.length ? ms[ms.length - 1].value : null;
}

export function channelSeries(db: DB, r: Range, opts: { realOnly?: boolean } = {}) {
  const out: { fam: string; label: string; kind: string; reach: number | null; leads: number; posts: number; sources: Set<string> }[] = [];
  for (const f of FAMILIES) {
    const targetIds = new Set(db.targets.filter((t) => famOf(t.platform) === f.fam).map((t) => t.id));
    const posts = db.posts.filter((p) => targetIds.has(p.targetId));
    const leads = db.leads.filter((l) => famOf(l.source) === f.fam && inRange(l.firstTouchAt, r)).length;
    let reach: number | null = null;
    const sources = new Set<string>();
    for (const p of posts) {
      const v = latestViews(db, p.id, !!opts.realOnly);
      if (v !== null) reach = (reach ?? 0) + v;
      for (const m of db.metrics) if (m.postId === p.id) sources.add(m.source);
    }
    if (posts.length || leads) out.push({ ...f, reach, leads, posts: posts.length, sources });
  }
  return out;
}

export function postPill(p: Post) {
  switch (p.status) {
    case 'NEEDS_UPDATE': return <Pill tone="amber">Cần cập nhật</Pill>;
    case 'NEEDS_REMOVAL': return <Pill tone="red">Cần gỡ</Pill>;
    case 'REMOVED': return <Pill tone="gray">Đã gỡ</Pill>;
    case 'UPDATED': return <Pill tone="green">Đã cập nhật</Pill>;
    case 'PENDING_EVIDENCE': return <Pill tone="amber">Chờ bằng chứng</Pill>;
    case 'UNKNOWN': return <Pill tone="red">Không rõ</Pill>;
    default: return p.mode === 'MOCK' ? <Pill tone="blue" title="Kết quả từ kênh mô phỏng – không phải đăng thật">Đang chạy (mô phỏng)</Pill> : <Pill tone="green">Đang hoạt động</Pill>;
  }
}

/** Nhãn cột "Xác minh" ở Kho nhà. */
export function verifyPill(db: DB, p: Property, now: Date) {
  if (p.status === 'STOPPED') return <Pill tone="purple" icon="flag">{p.stopReason === 'SOLD' ? 'Đã bán' : p.stopReason === 'DEPOSITED' ? 'Đã cọc' : 'Ngừng bán'}</Pill>;
  if (p.status === 'ARCHIVED') return <Pill tone="gray">Lưu trữ</Pill>;
  const vs = verificationStatus(db, p, now);
  if (!vs.eligible) {
    if (vs.items.some((i) => i.state === 'EXPIRED' || i.state === 'INVALIDATED')) return <Pill tone="red" icon="alertCircle" title={vs.blockingReasons.join('\n')}>Cần xác minh lại</Pill>;
    return <Pill tone="blue" icon="clock" title={vs.blockingReasons.join('\n')}>Chờ xác minh</Pill>;
  }
  const soon = vs.items.filter((i) => i.record && new Date(i.record.expiresAt).getTime() - now.getTime() < 7 * 86400000);
  if (soon.length) return <Pill tone="amber" icon="alertCircle" title={`Sắp hết hạn xác minh: ${soon.map((i) => i.label).join(', ')}`}>Cần rà soát</Pill>;
  return <Pill tone="green" icon="checkCircle" title="Đạt đủ 7 mục xác minh (dữ liệu mẫu)">Đã kiểm tra mẫu</Pill>;
}

export function canCreatePost(db: DB, p: Property, now: Date) {
  return p.status !== 'STOPPED' && p.status !== 'ARCHIVED' && verificationStatus(db, p, now).eligible;
}

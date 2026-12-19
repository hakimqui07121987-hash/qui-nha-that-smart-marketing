// Thành phần giao diện dùng chung theo bộ ảnh thiết kế (thẻ số liệu, ảnh minh họa, kênh, menu "…").
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Asset, DB, ChannelKind } from '../domain/types';
import { Icon, ChannelLogo, CHANNEL_SHORT, type IconName } from './icons';
import { Thumb } from './kit';

export function coverAsset(db: DB, propertyId: string | null | undefined): Asset | null {
  if (!propertyId) return null;
  const p = db.properties.find((x) => x.id === propertyId);
  return db.assets.find((a) => a.id === p?.coverAssetId)
    ?? db.assets.filter((a) => a.propertyId === propertyId && a.type === 'IMAGE' && !a.parentId).sort((a, b) => a.order - b.order)[0]
    ?? null;
}

const isIllustration = (a: Asset | null | undefined) => !!a && (a.rightsStatus === 'DEMO_SAMPLE' || !!a.sampleFlag);

/** Ảnh nhà; ảnh mẫu luôn gắn nhãn "Ảnh minh họa" để không bị hiểu nhầm là ảnh thật. */
export function Photo({ asset, w, h, className = '', label }: { asset: Asset | null | undefined; w?: number | string; h?: number | string; className?: string; label?: boolean }) {
  const show = label ?? isIllustration(asset);
  return (
    <div className={`photo ${className}`} style={{ width: w, height: h }}>
      {asset ? <Thumb asset={asset} size={200} /> : <div className="photo-empty"><Icon name="image" size={22} /><span>Chưa có ảnh</span></div>}
      {asset && show && <span className="photo-tag">Ảnh minh họa</span>}
    </div>
  );
}

export function PropPhoto({ db, propertyId, w = 84, h = 62, className = '' }: { db: DB; propertyId: string | null | undefined; w?: number | string; h?: number | string; className?: string }) {
  return <Photo asset={coverAsset(db, propertyId)} w={w} h={h} className={className} />;
}

export function ChannelCell({ kind, label }: { kind: ChannelKind | string; label?: string }) {
  return <span className="chan"><ChannelLogo kind={kind} size={20} /><span>{label ?? CHANNEL_SHORT[kind] ?? kind}</span></span>;
}

export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'gray' | 'pink';

export function Pill({ tone = 'gray', icon, children, title }: { tone?: Tone; icon?: IconName; children: React.ReactNode; title?: string }) {
  return <span className={`pill pill-${tone}`} title={title}>{icon && <Icon name={icon} size={15} />}{children}</span>;
}

export function StatCard({ icon, tone = 'green', value, label, to, sub, children }: { icon: IconName; tone?: Tone; value?: React.ReactNode; label: React.ReactNode; to?: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  const inner = (
    <>
      <span className={`stat-ic tile-${tone}`}><Icon name={icon} size={26} strokeWidth={1.7} /></span>
      <span className="stat-txt">
        {value !== undefined && <span className="stat-num">{value}</span>}
        <span className={value !== undefined ? 'stat-lbl' : 'stat-lbl stat-lbl-lg'}>{label}</span>
        {sub && <span className="stat-sub2">{sub}</span>}
      </span>
      {children}
    </>
  );
  return to ? <Link to={to} className="kpi">{inner}</Link> : <div className="kpi">{inner}</div>;
}

/** Ô lọc dạng "Kênh: Tất cả ▾" như thiết kế. */
export function FilterSelect({ label, value, onChange, options, icon, className = '' }: { label?: string; value: string; onChange: (v: string) => void; options: [string, string][]; icon?: IconName; className?: string }) {
  return (
    <label className={`fsel ${className}`}>
      {icon && <Icon name={icon} size={19} />}
      {label && <span className="fsel-lbl">{label}:</span>}
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <Icon name="chevronDown" size={18} className="fsel-caret" />
    </label>
  );
}

export function SearchBox({ value, onChange, placeholder, className = '' }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <label className={`sbox ${className}`}>
      <Icon name="search" size={20} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </label>
  );
}

export interface MenuItem { label: string; to?: string; onClick?: () => void; danger?: boolean; disabled?: boolean }
export function MoreMenu({ items, label = 'Thêm thao tác' }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', f); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', k); };
  }, [open]);
  return (
    <div className="more" ref={ref}>
      <button type="button" className="more-btn" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}><Icon name="more" size={22} /></button>
      {open && (
        <div className="more-menu" role="menu">
          {items.map((it) => it.to
            ? <Link key={it.label} role="menuitem" to={it.to} className={it.danger ? 'danger' : ''} onClick={() => setOpen(false)}>{it.label}</Link>
            : <button key={it.label} role="menuitem" type="button" disabled={it.disabled} className={it.danger ? 'danger' : ''} onClick={() => { setOpen(false); it.onClick?.(); }}>{it.label}</button>)}
        </div>
      )}
    </div>
  );
}

export function Panel({ title, actions, children, className = '' }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      {(title || actions) && <div className="panel-head">{title && <h2>{title}</h2>}{actions && <div className="row gap wrap">{actions}</div>}</div>}
      {children}
    </section>
  );
}

// Bộ icon nét (stroke) tự vẽ – không tải thư viện ngoài.
import React from 'react';
import type { ChannelKind } from '../domain/types';

const P: Record<string, React.ReactNode> = {
  home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /><path d="M10 21v-6h4v6" /></>,
  layers: <><path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" /><path d="m3 12 9 4.5 9-4.5" /><path d="m3 16.5 9 4.5 9-4.5" /></>,
  plusSquare: <><rect x="3.5" y="3.5" width="17" height="17" rx="2.5" /><path d="M12 8v8M8 12h8" /></>,
  sparkles: <><path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18.2l-1.8-5.6L4.5 10.8 10.2 9 12 3.5Z" /><path d="M19 15.5v4M17 17.5h4" /></>,
  script: <><rect x="4.5" y="3.5" width="15" height="17" rx="2" /><path d="M8.5 8h7M8.5 12h7M8.5 16h4" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="9.5" r="1.6" /><path d="m4 17 5-4.5 4 3.5 3-2.5 4.5 4" /></>,
  video: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="m10 9 5 3-5 3V9Z" /></>,
  megaphone: <><path d="M3.5 10v4h3l8 4.5v-13l-8 4.5h-3Z" /><path d="M6.5 14 8 19.5h2.5L9.5 15" /><path d="M18 9.5a3.5 3.5 0 0 1 0 5" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  calendarCheck: <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /><path d="m9 15 2 2 4-4" /></>,
  queue: <><path d="M4 6h1M4 12h1M4 18h1M8.5 6h11.5M8.5 12h11.5M8.5 18h11.5" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  users: <><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20c.6-3.7 3.2-5.5 6.5-5.5s5.9 1.8 6.5 5.5" /><path d="M15.5 5.2a3.4 3.4 0 0 1 0 6.6M17.5 14.8c2.2.6 3.6 2.3 4 5.2" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c.8-4 3.7-6 7.5-6s6.7 2 7.5 6" /></>,
  checkSquare: <><rect x="3.5" y="3.5" width="17" height="17" rx="2.5" /><path d="m8 12 3 3 5-6" /></>,
  bars: <><path d="M5 20V13M10 20V8M15 20v-5M20 20V5" /></>,
  database: <><ellipse cx="12" cy="6" rx="7.5" ry="3" /><path d="M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6" /><path d="M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></>,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  chevronLeft: <path d="m15 6-6 6 6 6" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" /><path d="M4 3.5V8h4.5" /><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" /><path d="M20 20.5V16h-4.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  download: <><path d="M12 4v11M7 10.5 12 15.5l5-5" /><path d="M4.5 16.5V20h15v-3.5" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></>,
  thumbsUp: <><path d="M7.5 10.5v10H4v-10h3.5Z" /><path d="M7.5 10.5 11 3.5a2.3 2.3 0 0 1 2.5 2.6l-.6 3.9h5.4a2 2 0 0 1 2 2.4l-1.4 6.5a2 2 0 0 1-2 1.6H7.5" /></>,
  tag: <><path d="M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1l8.4 8.4a1.4 1.4 0 0 1 0 2l-7.1 7.1a1.4 1.4 0 0 1-2 0L3.5 12.6Z" /><circle cx="8" cy="8" r="1.5" /></>,
  flame: <path d="M12 21c-4 0-6.5-2.6-6.5-6.2 0-3.3 2.4-5.4 3.6-8.3.3 2 1.4 3.2 2.4 3.7.2-3.1 1.6-5.5 3.8-6.7-.3 2.9 3.2 5.4 3.2 10.2 0 4.2-2.6 7.3-6.5 7.3Z" />,
  thermo: <><path d="M10 13.5V5a2 2 0 1 1 4 0v8.5a4 4 0 1 1-4 0Z" /><path d="M12 9v7" /><circle cx="12" cy="17" r="1.3" /></>,
  snow: <><path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6" /><path d="m9.5 4.5 2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2M4.3 10.5l3-.8-1-3M19.7 13.5l-3 .8 1 3M4.3 13.5l3 .8-1 3M19.7 10.5l-3-.8 1-3" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.6v.4" /></>,
  alertTri: <><path d="M10.3 4.2 2.6 17.6A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-2.9L13.7 4.2a2 2 0 0 0-3.4 0Z" /><path d="M12 9.5v4.5M12 17.2v.3" /></>,
  alertCircle: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.2v.3" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  checkCircle: <><circle cx="12" cy="12" r="9" /><path d="m8 12.3 2.8 2.8L16.2 9.5" /></>,
  shield: <><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" /><path d="m8.8 12 2.2 2.2 4.2-4.4" /></>,
  pin: <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></>,
  area: <><rect x="4" y="4" width="16" height="16" rx="1.5" /></>,
  expand: <><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><path d="m4 4 5 5M20 4l-5 5M4 20l5-5M20 20l-5-5" /></>,
  bed: <><path d="M3 18.5V8M21 18.5V13a2.5 2.5 0 0 0-2.5-2.5H3" /><path d="M3 15.5h18" /><rect x="5.5" y="7.5" width="5" height="3" rx="1" /></>,
  road: <><path d="M8 3 4 21M16 3l4 18" /><path d="M12 4v2.5M12 10v3M12 16.5V20" /></>,
  more: <><circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none" /></>,
  star: <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z" />,
  plug: <><path d="M9 3v5M15 3v5" /><path d="M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0V8Z" /><path d="M12 17v4" /></>,
  pencil: <><path d="M4 20h4L19.5 8.5a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>,
  globe: <><circle cx="12" cy="12" r="8.8" /><path d="M3.3 12h17.4M12 3.2c2.4 2.4 3.6 5.3 3.6 8.8s-1.2 6.4-3.6 8.8c-2.4-2.4-3.6-5.3-3.6-8.8s1.2-6.4 3.6-8.8Z" /></>,
  house: <><path d="M3.5 11 12 4l8.5 7" /><path d="M6 9.5V20h12V9.5" /><path d="M10 20v-5.5h4V20" /></>,
  bold: <path d="M7 4.5h6a3.5 3.5 0 0 1 0 7H7v-7Zm0 7h7a3.8 3.8 0 0 1 0 7.5H7v-7.5Z" />,
  italic: <path d="M10 4.5h8M6 19.5h8M14.5 4.5l-5 15" />,
  underline: <><path d="M7 4v7a5 5 0 0 0 10 0V4" /><path d="M5 20.5h14" /></>,
  listBul: <><path d="M9 6.5h11M9 12h11M9 17.5h11" /><circle cx="4.8" cy="6.5" r="1" fill="currentColor" /><circle cx="4.8" cy="12" r="1" fill="currentColor" /><circle cx="4.8" cy="17.5" r="1" fill="currentColor" /></>,
  listNum: <><path d="M10 6.5h10M10 12h10M10 17.5h10" /><path d="M4 5.5 5 5v3.5M4 11.2c.3-.5 1.8-.7 1.8.4 0 .9-1.8 1.4-1.8 2.2h2M4 16.2h1.8l-1 1.2c.9 0 1.2.4 1.2.9 0 .8-1.2 1-2 .5" /></>,
  undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  redo: <><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>,
  flag: <><path d="M5 21V4" /><path d="M5 4.5h11.5l-2 4 2 4H5" /></>,
  file: <><path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5l-5-5Z" /><path d="M14 3.5v5h5M8.5 13h7M8.5 16.5h5" /></>,
  clipboard: <><rect x="5" y="4.5" width="14" height="16.5" rx="2" /><path d="M9 4.5V3.5h6v1M8.5 10h7M8.5 13.5h7M8.5 17h4" /></>,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2Z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  menu: <path d="M4 6.5h16M4 12h16M4 17.5h16" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  logout: <><path d="M14 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H14" /><path d="M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" /></>,
  play: <path d="m8 5 11 7-11 7V5Z" />,
  copy: <><rect x="8.5" y="8.5" width="12" height="12" rx="2" /><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3" /></>,
  sliders: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  send: <><path d="M21 3 10.5 13.5" /><path d="m21 3-6.5 18-4-7.5L3 9.5 21 3Z" /></>,
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 20, className = '', strokeWidth = 1.8, style }: { name: IconName | string; size?: number; className?: string; strokeWidth?: number; style?: React.CSSProperties }) {
  return (
    <svg className={`ic ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={style}>
      {P[name] ?? P.info}
    </svg>
  );
}

/** Logo kênh (vẽ lại đơn giản, chỉ để nhận diện kênh). */
export function ChannelLogo({ kind, size = 22 }: { kind: ChannelKind | string; size?: number }) {
  const k = String(kind);
  if (k.startsWith('facebook')) return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1877F2" /><path d="M13.3 20.5v-6.6h2.2l.35-2.6H13.3V9.7c0-.75.22-1.26 1.3-1.26h1.37V6.12c-.24-.03-1.05-.1-2-.1-1.98 0-3.33 1.2-3.33 3.42v1.9H8.4v2.6h2.24v6.6h2.66Z" fill="#fff" /></svg>
  );
  if (k.startsWith('zalo')) return (
    <svg width={size * 1.25} height={size} viewBox="0 0 30 24" aria-hidden="true"><rect x="1.2" y="2" width="27.6" height="20" rx="7" fill="#fff" stroke="#0068FF" strokeWidth="1.6" /><path d="M4.5 19.5c1.6-.2 2.8-.8 3.4-1.6" stroke="#0068FF" strokeWidth="1.4" fill="none" strokeLinecap="round" /><text x="15" y="15.6" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="8.6" fill="#0068FF">Zalo</text></svg>
  );
  if (k === 'tiktok') return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M15.6 3h-3v12.2a2.7 2.7 0 1 1-2.7-2.7c.3 0 .5 0 .8.1V9.5a5.8 5.8 0 1 0 4.9 5.7V9.1a7.3 7.3 0 0 0 4.1 1.3v-3a4.2 4.2 0 0 1-4.1-4.4Z" fill="#25F4EE" transform="translate(-.9 -.6)" />
      <path d="M15.6 3h-3v12.2a2.7 2.7 0 1 1-2.7-2.7c.3 0 .5 0 .8.1V9.5a5.8 5.8 0 1 0 4.9 5.7V9.1a7.3 7.3 0 0 0 4.1 1.3v-3a4.2 4.2 0 0 1-4.1-4.4Z" fill="#FE2C55" transform="translate(.9 .6)" />
      <path d="M15.6 3h-3v12.2a2.7 2.7 0 1 1-2.7-2.7c.3 0 .5 0 .8.1V9.5a5.8 5.8 0 1 0 4.9 5.7V9.1a7.3 7.3 0 0 0 4.1 1.3v-3a4.2 4.2 0 0 1-4.1-4.4Z" fill="#111" />
    </svg>
  );
  if (k === 'youtube') return (
    <svg width={size * 1.2} height={size} viewBox="0 0 29 24" aria-hidden="true"><rect x="1" y="3.5" width="27" height="17" rx="5" fill="#FF0000" /><path d="m12 8.2 6.6 3.8L12 15.8V8.2Z" fill="#fff" /></svg>
  );
  if (k === 'website') return <span style={{ color: 'var(--g-700)', display: 'inline-flex' }}><Icon name="globe" size={size} /></span>;
  if (k === 'classifieds') return <span style={{ color: 'var(--g-700)', display: 'inline-flex' }}><Icon name="house" size={size} /></span>;
  return <span style={{ color: 'var(--g-700)', display: 'inline-flex' }}><Icon name="megaphone" size={size} /></span>;
}

export const CHANNEL_SHORT: Record<string, string> = {
  facebook_page: 'Facebook', facebook_group: 'Nhóm Facebook', facebook_personal: 'Facebook cá nhân', zalo_personal: 'Zalo', zalo_group: 'Nhóm Zalo', zalo_oa: 'Zalo OA',
  tiktok: 'TikTok', youtube: 'YouTube', website: 'Website', classifieds: 'Tin BĐS', walk_in: 'Trực tiếp', referral: 'Giới thiệu', other: 'Khác',
};

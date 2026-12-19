export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Không đọc được ảnh')); i.src = src; });
}
function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function toBlob(c: HTMLCanvasElement, q = 0.9): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Không xuất được ảnh'))), 'image/jpeg', q));
}
export function thumbDataUrl(img: HTMLImageElement | HTMLVideoElement, max = 360): string {
  const iw = 'naturalWidth' in img ? img.naturalWidth : img.videoWidth, ih = 'naturalHeight' in img ? img.naturalHeight : img.videoHeight;
  const s = Math.min(1, max / Math.max(iw, ih));
  const c = canvas(Math.round(iw * s), Math.round(ih * s));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
/** Crop theo tỷ lệ (không kéo méo): focusX/Y 0..1 là tâm vùng cắt. Canvas re-encode → loại EXIF. */
export function cropToRatio(img: HTMLImageElement, outW: number, outH: number, focusX = 0.5, focusY = 0.5): HTMLCanvasElement {
  const iw = img.naturalWidth, ih = img.naturalHeight, target = outW / outH;
  let sw = iw, sh = iw / target;
  if (sh > ih) { sh = ih; sw = ih * target; }
  const sx = Math.min(Math.max(0, focusX * iw - sw / 2), iw - sw), sy = Math.min(Math.max(0, focusY * ih - sh / 2), ih - sh);
  const c = canvas(outW, outH);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  return c;
}
export function copyCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const c = canvas(img.naturalWidth, img.naturalHeight);
  c.getContext('2d')!.drawImage(img, 0, 0);
  return c;
}
export type WmPos = 'BOTTOM_RIGHT' | 'BOTTOM_LEFT' | 'TOP_RIGHT' | 'TOP_LEFT' | 'CENTER';
export function drawWatermark(c: HTMLCanvasElement, opts: { logo?: HTMLImageElement | null; text: string; pos: WmPos; opacity: number; scale: number }) {
  const g = c.getContext('2d')!;
  const pad = Math.round(c.width * 0.03);
  const w = Math.round(c.width * opts.scale);
  let h: number;
  g.save(); g.globalAlpha = opts.opacity;
  if (opts.logo) h = Math.round(w * (opts.logo.naturalHeight / opts.logo.naturalWidth));
  else h = Math.round(w * 0.28);
  let x = pad, y = pad;
  if (opts.pos.includes('RIGHT')) x = c.width - w - pad;
  if (opts.pos.includes('BOTTOM')) y = c.height - h - pad;
  if (opts.pos === 'CENTER') { x = (c.width - w) / 2; y = (c.height - h) / 2; }
  if (opts.logo) g.drawImage(opts.logo, x, y, w, h);
  else {
    g.fillStyle = 'rgba(11,42,74,0.85)'; roundRect(g, x, y, w, h, h * 0.2); g.fill();
    g.fillStyle = '#fff'; g.font = `bold ${Math.round(h * 0.42)}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(opts.text, x + w / 2, y + h / 2, w * 0.9);
  }
  g.restore();
}
export function drawCoverOverlay(c: HTMLCanvasElement, lines: { big: string; small: string[]; brand: string }) {
  const g = c.getContext('2d')!;
  const bh = Math.round(c.height * 0.26);
  const grd = g.createLinearGradient(0, c.height - bh * 1.4, 0, c.height);
  grd.addColorStop(0, 'rgba(11,42,74,0)'); grd.addColorStop(0.35, 'rgba(11,42,74,0.85)'); grd.addColorStop(1, 'rgba(11,42,74,0.95)');
  g.fillStyle = grd; g.fillRect(0, c.height - bh * 1.4, c.width, bh * 1.4);
  const pad = Math.round(c.width * 0.05);
  g.fillStyle = '#ffd34d'; g.font = `bold ${Math.round(c.width * 0.085)}px Arial`; g.textBaseline = 'alphabetic';
  g.fillText(lines.big, pad, c.height - bh + c.width * 0.07, c.width - pad * 2);
  g.fillStyle = '#fff'; g.font = `${Math.round(c.width * 0.042)}px Arial`;
  lines.small.forEach((s, i) => g.fillText(s, pad, c.height - bh + c.width * (0.13 + i * 0.055), c.width - pad * 2));
  g.font = `bold ${Math.round(c.width * 0.035)}px Arial`; g.textAlign = 'right';
  g.fillText(lines.brand, c.width - pad, c.height - pad * 0.6);
  g.textAlign = 'left';
}
export interface Rect { x: number; y: number; w: number; h: number } // tỷ lệ 0..1
export function redact(c: HTMLCanvasElement, rects: Rect[], mode: 'blur' | 'opaque') {
  const g = c.getContext('2d')!;
  for (const r of rects) {
    const x = Math.round(r.x * c.width), y = Math.round(r.y * c.height), w = Math.max(1, Math.round(r.w * c.width)), h = Math.max(1, Math.round(r.h * c.height));
    if (mode === 'opaque') { g.fillStyle = '#111'; g.fillRect(x, y, w, h); continue; }
    // pixelate mạnh (không thể khôi phục)
    const block = Math.max(8, Math.round(Math.min(w, h) / 6));
    const tmp = document.createElement('canvas'); tmp.width = Math.max(1, Math.round(w / block)); tmp.height = Math.max(1, Math.round(h / block));
    tmp.getContext('2d')!.drawImage(c, x, y, w, h, 0, 0, tmp.width, tmp.height);
    g.imageSmoothingEnabled = false; g.drawImage(tmp, 0, 0, tmp.width, tmp.height, x, y, w, h); g.imageSmoothingEnabled = true;
  }
}
function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
export function videoMeta(file: Blob): Promise<{ durationMs: number; width: number; height: number; thumb: string }> {
  return new Promise((res, rej) => {
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true; v.playsInline = true;
    const url = URL.createObjectURL(file);
    v.src = url;
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 1) / 3); };
    v.onseeked = () => { const t = thumbDataUrl(v); res({ durationMs: Math.round((v.duration || 0) * 1000), width: v.videoWidth, height: v.videoHeight, thumb: t }); URL.revokeObjectURL(url); };
    v.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Không đọc được video (codec không hỗ trợ?)')); };
  });
}

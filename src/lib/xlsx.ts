// Đọc XLSX tối giản (sheet đầu tiên, sharedStrings + inline) bằng DecompressionStream – không phụ thuộc thư viện ngoài.
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function unzip(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const b = new Uint8Array(buf); const dv = new DataView(buf); const out = new Map<string, Uint8Array>();
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Tệp XLSX không hợp lệ');
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = dec.decode(b.slice(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (!/^xl\/(sharedStrings\.xml|worksheets\/sheet1\.xml|workbook\.xml)$/.test(name)) continue;
    const lnlen = dv.getUint16(lho + 26, true), lelen = dv.getUint16(lho + 28, true);
    const start = lho + 30 + lnlen + lelen; const raw = b.slice(start, start + csize);
    if (csize > 50 * 1024 * 1024) throw new Error('XLSX quá lớn');
    out.set(name, method === 0 ? raw : await inflateRaw(raw));
  }
  return out;
}
function colIndex(ref: string) { const m = ref.match(/^[A-Z]+/); if (!m) return 0; let n = 0; for (const ch of m[0]) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf);
  const dec = new TextDecoder();
  const parser = new DOMParser();
  const shared: string[] = [];
  const ss = files.get('xl/sharedStrings.xml');
  if (ss) { const doc = parser.parseFromString(dec.decode(ss), 'application/xml'); doc.querySelectorAll('si').forEach((si) => shared.push(Array.from(si.querySelectorAll('t')).map((t) => t.textContent ?? '').join(''))); }
  const sh = files.get('xl/worksheets/sheet1.xml');
  if (!sh) throw new Error('Không tìm thấy sheet đầu tiên');
  const doc = parser.parseFromString(dec.decode(sh), 'application/xml');
  const rows: string[][] = [];
  doc.querySelectorAll('sheetData > row').forEach((r) => {
    const row: string[] = [];
    r.querySelectorAll('c').forEach((c) => {
      const t = c.getAttribute('t'); const ref = c.getAttribute('r') ?? '';
      let v = '';
      if (t === 's') v = shared[Number(c.querySelector('v')?.textContent ?? '0')] ?? '';
      else if (t === 'inlineStr') v = c.querySelector('is t')?.textContent ?? '';
      else v = c.querySelector('v')?.textContent ?? '';
      row[colIndex(ref)] = v;
    });
    if (row.some((x) => x && x.trim())) rows.push(Array.from(row, (x) => (x ?? '').trim()));
  });
  return rows;
}

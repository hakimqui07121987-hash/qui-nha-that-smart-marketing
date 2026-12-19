// Lưu blob ảnh/video riêng tư trong IndexedDB của trình duyệt (bản DEMO). Bản LIVE: object storage private + signed URL.
const DB_NAME = 'qnt-sm-blobs';
const STORE = 'blobs';
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function putBlob(key: string, blob: Blob): Promise<void> {
  const db = await open();
  await new Promise<void>((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(blob, key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
export async function getBlob(key: string): Promise<Blob | null> {
  const db = await open();
  return new Promise((res, rej) => { const tx = db.transaction(STORE, 'readonly'); const r = tx.objectStore(STORE).get(key); r.onsuccess = () => res((r.result as Blob) ?? null); r.onerror = () => rej(r.error); });
}
export async function clearBlobs(): Promise<void> {
  const db = await open();
  await new Promise<void>((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).clear(); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
const urlCache = new Map<string, string>();
/** URL tạm (object URL) để hiển thị – tương đương signed URL ngắn hạn. */
export async function blobUrl(key: string | null): Promise<string | null> {
  if (!key) return null;
  if (urlCache.has(key)) return urlCache.get(key)!;
  const b = await getBlob(key);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urlCache.set(key, u);
  return u;
}

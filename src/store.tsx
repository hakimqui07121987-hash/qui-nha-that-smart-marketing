import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { DB } from './domain/types';
import { createSeed, SCHEMA_VERSION } from './domain/seed';
import { GateError, Ctx, hashStr } from './domain/util';
import { runWorkerTick } from './domain/schedule';
import { runExpiryCheck } from './domain/property';
import { clearBlobs } from './lib/idb';

const KEY = 'qnt-smart-marketing-db';

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const db = JSON.parse(raw) as DB;
      if (db.schemaVersion === SCHEMA_VERSION) return db;
    }
  } catch { /* dữ liệu hỏng → nạp seed */ }
  const db = createSeed(new Date());
  return db;
}

export interface Toast { id: number; kind: 'ok' | 'err' | 'info'; text: string }

interface StoreValue {
  db: DB;
  now: Date;
  run: <T>(fn: (db: DB, ctx: Ctx) => T, okMessage?: string | ((r: T) => string)) => T | undefined;
  toast: (kind: Toast['kind'], text: string) => void;
  toasts: Toast[];
  dismiss: (id: number) => void;
  resetDemo: () => Promise<void>;
  replaceDb: (db: DB) => void;
  workerTick: () => void;
  lastTick: string | null;
}

const Ctx_ = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [db, setDb] = useState<DB>(load);
  const [now, setNow] = useState(() => new Date());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [lastTick, setLastTick] = useState<string | null>(null);
  const dbRef = useRef(db);
  dbRef.current = db;
  const tid = useRef(0);

  const toast = useCallback((kind: Toast['kind'], text: string) => {
    const id = ++tid.current;
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 7000 : 3500);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const persist = useCallback((next: DB) => {
    try { localStorage.setItem(KEY, JSON.stringify(next)); }
    catch { toast('err', 'Bộ nhớ trình duyệt đầy – thao tác vẫn áp dụng trong phiên nhưng có thể không lưu. Hãy xuất sao lưu.'); }
  }, [toast]);

  const run = useCallback(<T,>(fn: (db: DB, ctx: Ctx) => T, okMessage?: string | ((r: T) => string)): T | undefined => {
    const draft = structuredClone(dbRef.current);
    try {
      const r = fn(draft, { now: new Date() });
      dbRef.current = draft;
      setDb(draft);
      persist(draft);
      if (okMessage) toast('ok', typeof okMessage === 'function' ? okMessage(r) : okMessage);
      return r;
    } catch (e) {
      if (e instanceof GateError) toast('err', e.message);
      else { console.error(e); toast('err', 'Lỗi không mong muốn: ' + (e as Error).message); }
      return undefined;
    }
  }, [persist, toast]);

  const workerTick = useCallback(() => {
    const draft = structuredClone(dbRef.current);
    const before = hashStr(JSON.stringify([draft.jobs, draft.tasks, draft.properties.map((p) => p.status)]));
    const ctx = { now: new Date(), actor: 'worker' };
    const s = runWorkerTick(draft, ctx);
    runExpiryCheck(draft, ctx);
    setLastTick(new Date().toISOString());
    setNow(new Date());
    const after = hashStr(JSON.stringify([draft.jobs, draft.tasks, draft.properties.map((p) => p.status)]));
    if (before !== after) {
      dbRef.current = draft; setDb(draft); persist(draft);
      if (s.manual) toast('info', `Đến giờ đăng thủ công ${s.manual} tin – xem thông báo.`);
    }
  }, [persist, toast]);

  // Lưu seed ngay lần đầu để ID ổn định qua các lần tải lại (deep link không vỡ).
  useEffect(() => { if (!localStorage.getItem(KEY)) persist(dbRef.current); }, [persist]);

  useEffect(() => {
    workerTick();
    const i = setInterval(workerTick, 30000); // mô phỏng worker tick (bản demo chạy trong tab đang mở)
    return () => clearInterval(i);
  }, [workerTick]);

  const resetDemo = useCallback(async () => {
    const fresh = createSeed(new Date());
    await clearBlobs().catch(() => undefined);
    dbRef.current = fresh; setDb(fresh); persist(fresh);
    toast('ok', 'Đã nạp lại dữ liệu demo.');
  }, [persist, toast]);

  const replaceDb = useCallback((next: DB) => { dbRef.current = next; setDb(next); persist(next); }, [persist]);

  const value = useMemo(() => ({ db, now, run, toast, toasts, dismiss, resetDemo, replaceDb, workerTick, lastTick }), [db, now, run, toast, toasts, dismiss, resetDemo, replaceDb, workerTick, lastTick]);
  return <Ctx_.Provider value={value}>{children}</Ctx_.Provider>;
}

export function useStore() {
  const v = useContext(Ctx_);
  if (!v) throw new Error('StoreProvider missing');
  return v;
}

import { liveQuery } from 'dexie';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Me, SyncReply } from '../../shared/items.ts';
import { api, ApiError } from './api.ts';
import { Store, syncStore } from './store.ts';

const ME = 'sahispend.me';
const LOCKED = 'sahispend.locked';
const LEAVING = 'sahispend.leaving';
const readMe = (): Me | null => { try { return JSON.parse(localStorage.getItem(ME) ?? 'null'); } catch { return null; } };

export interface SyncState { state: 'idle' | 'syncing' | 'offline' | 'waking' | 'error'; at: number | null }
interface Session {
  me: Me | null;
  /** The server ended this session. Data stays on the device, hidden until the person signs in again. */
  locked: boolean;
  store: Store | null;
  sync: SyncState;
  syncNow: () => Promise<void>;
  enter: (me: Me) => void;
  leave: () => Promise<void>;
  /** Removes this account's data from this device without contacting the server */
  forget: () => Promise<void>;
}
const Context = createContext<Session>(null!);
export const useSession = () => useContext(Context);
export function useStore(): Store {
  return useSession().store!;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState(readMe);
  const [locked, setLocked] = useState(() => localStorage.getItem(LOCKED) === '1');
  const [sync, setSync] = useState<SyncState>({ state: 'idle', at: null });
  const store = useMemo(() => (me ? new Store(`sahispend-${me.id}`) : null), [me?.id]);
  const busy = useRef<Promise<void> | null>(null);
  const failures = useRef(0);

  const syncNow = useCallback((): Promise<void> => {
    if (!store || !me || locked) return Promise.resolve();
    return (busy.current ??= (async () => {
      setSync((s) => ({ ...s, state: 'syncing' }));
      try {
        const run = () => syncStore(store, (body) => api<SyncReply>('POST', '/sync', { user: me.id, ...body }));
        // Two tabs share one database, so only one of them syncs at a time.
        await (navigator.locks ? navigator.locks.request(`sahispend-sync-${me.id}`, run) : run());
        failures.current = 0;
        setSync({ state: 'idle', at: Date.now() });
      } catch (e) {
        failures.current++;
        const code = e instanceof ApiError ? e.code : 'error';
        if (code === 'signed_out') {
          localStorage.setItem(LOCKED, '1');
          setLocked(true);
        }
        setSync((s) => ({ ...s, state: code === 'offline' || code === 'waking' ? code : 'error' }));
      } finally {
        busy.current = null;
      }
    })());
  }, [store, me, locked]);

  useEffect(() => {
    if (!store || locked) return;
    let timer = 0;
    const soon = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(() => void syncNow().then(next), ms); };
    const next = () => soon(failures.current ? Math.min(5000 * 2 ** (failures.current - 1), 120_000) : 60_000);
    // Send a change shortly after it is made, and look for news when the app comes back into view.
    let first = true;
    const waiting = liveQuery(() => store.outbox.where('state').equals('waiting').toArray()).subscribe((list) => { if (list.length || first) soon(first ? 0 : 400); first = false; });
    const wake = () => { if (document.visibilityState === 'visible') soon(0); };
    const online = () => soon(0);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', online);
    return () => {
      clearTimeout(timer);
      waiting.unsubscribe();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', online);
    };
  }, [store, locked, syncNow]);

  useEffect(() => {
    // Signing out without a connection: tell the server as soon as there is one.
    const finish = () => { if (localStorage.getItem(LEAVING) && !readMe()) api('POST', '/auth/logout').then(() => localStorage.removeItem(LEAVING), () => {}); };
    finish();
    window.addEventListener('online', finish);
    // Another tab signed in or out.
    const other = (e: StorageEvent) => { if (e.key === ME && readMe()?.id !== me?.id) location.reload(); };
    window.addEventListener('storage', other);
    return () => { window.removeEventListener('online', finish); window.removeEventListener('storage', other); };
  }, [me?.id]);

  const enter = useCallback((user: Me) => {
    localStorage.setItem(ME, JSON.stringify(user));
    localStorage.removeItem(LOCKED);
    localStorage.removeItem(LEAVING);
    failures.current = 0;
    setLocked(false);
    setMe(user);
    // Ask the browser not to clear unsent changes when storage runs low.
    void navigator.storage?.persist?.();
  }, []);
  const forget = useCallback(async () => {
    localStorage.removeItem(ME);
    localStorage.removeItem(LOCKED);
    await globalThis.caches?.delete('shared-inbox');
    await store?.delete({ disableAutoOpen: true });
    setLocked(false);
    setMe(null);
    setSync({ state: 'idle', at: null });
  }, [store]);
  const leave = useCallback(async () => {
    localStorage.setItem(LEAVING, '1');
    await forget();
    await api('POST', '/auth/logout', undefined, 8000).then(() => localStorage.removeItem(LEAVING), () => {});
  }, [forget]);

  const value = useMemo(() => ({ me, locked, store, sync, syncNow, enter, leave, forget }), [me, locked, store, sync, syncNow, enter, leave, forget]);
  return <Context value={value}>{children}</Context>;
}

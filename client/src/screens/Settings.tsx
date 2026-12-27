import { useCallback, useEffect, useState } from 'react';
import type { Category } from '../../../shared/items.ts';
import { api } from '../api.ts';
import { CategoryIcon } from '../category.tsx';
import { useData } from '../data.tsx';
import { download, toBackup, toCsv } from '../files.ts';
import { useSession, useStore } from '../session.tsx';
import { change } from '../store.ts';
import { Field, Sheet, useToast, useWork } from '../ui.tsx';
import { RecoveryCode } from './Auth.tsx';
import { TryNote } from './Welcome.tsx';

interface Device { id: string; device: string; seenAt: string; current: boolean }

function CategorySheet({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const { expenses, categories, budgets } = useData();
  const store = useStore();
  const toast = useToast();
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState(category?.icon ?? '🏷️');
  const [moveTo, setMoveTo] = useState('');
  const { busy, error, setError, run } = useWork();
  const used = category ? expenses.filter((e) => e.categoryId === category.id) : [];
  const others = categories.filter((c) => c.id !== category?.id);
  const save = run(async () => {
    const clean = name.trim();
    if (!clean) return setError({ text: 'Give it a name', field: 'name' });
    if (others.some((c) => c.name.toLowerCase() === clean.toLowerCase())) return setError({ text: 'You already have a category with that name', field: 'name' });
    await change(store, [{ kind: 'category', id: category?.id ?? crypto.randomUUID(), name: clean, icon: icon.trim() || '🏷️' }]);
    toast(`${clean} saved`);
    onClose();
  });
  const remove = run(async () => {
    if (used.length && !moveTo) return setError({ text: 'Choose where its expenses should go' });
    if (used.length) await change(store, used.map((e) => ({ ...e, categoryId: moveTo })));
    await change(store, [category!, ...budgets.filter((b) => b.categoryId === category!.id)], true);
    toast(`${category!.name} removed`);
    onClose();
  });
  return (
    <Sheet title={category ? 'Edit category' : 'New category'} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <div className="pair"><Field label="Icon" maxLength={8} value={icon} onChange={(e) => setIcon(e.target.value)} /><Field label="Name" maxLength={40} data-focus="" value={name} onChange={(e) => setName(e.target.value)} error={error?.field === 'name' ? error.text : undefined} /></div>
        <p className="hint">Type or paste any emoji to use it as the icon.</p>
        <div className="actions"><button className="primary" disabled={busy}>Save category</button></div>
      </form>
      {category && others.length > 0 && (
        <form className="split" onSubmit={remove}>
          {used.length > 0 && <div className="field"><label htmlFor="move">{used.length} {used.length === 1 ? 'expense uses' : 'expenses use'} this. Move {used.length === 1 ? 'it' : 'them'} to</label><select id="move" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}><option value="">Choose a category</option>{others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
          {error && !error.field && <p className="error" role="alert">{error.text}</p>}
          <button className="danger" disabled={busy}>Remove category</button>
        </form>
      )}
    </Sheet>
  );
}

function PasswordSheet({ mode, onClose }: { mode: 'password' | 'code' | 'delete'; onClose: () => void }) {
  const { forget } = useSession();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [code, setCode] = useState('');
  const { busy, error, run } = useWork();
  const submit = run(async () => {
    if (mode === 'password') { await api('POST', '/auth/password', { current, password: next }); toast('Password changed. Other devices were signed out.'); onClose(); }
    if (mode === 'code') setCode((await api<{ recoveryCode: string }>('POST', '/auth/recovery-code', { password: current })).recoveryCode);
    if (mode === 'delete') { await api('POST', '/auth/delete', { password: current }); await forget(); }
  });
  const title = { password: 'Change password', code: 'New recovery code', delete: 'Delete account' }[mode];
  return (
    <Sheet title={title} onClose={onClose}>
      {code ? <RecoveryCode code={code} done={onClose} /> : (
        <form onSubmit={submit} noValidate>
          {mode === 'delete' && <p>This permanently deletes your account and every expense from the server and this device. It can’t be undone. Download a backup first if you might want them.</p>}
          {mode === 'code' && <p>Your old recovery code stops working as soon as you make a new one.</p>}
          <Field label="Current password" type="password" autoComplete="current-password" data-focus="" value={current} onChange={(e) => setCurrent(e.target.value)} />
          {mode === 'password' && <Field label="New password" type="password" autoComplete="new-password" hint="At least 10 characters" value={next} onChange={(e) => setNext(e.target.value)} />}
          {error && <p className="error" role="alert">{error.text}</p>}
          <div className="actions"><button className={mode === 'delete' ? 'danger solid' : 'primary'} disabled={busy}>{mode === 'delete' ? 'Delete everything' : title}</button></div>
        </form>
      )}
    </Sheet>
  );
}

export function SettingsScreen() {
  const { me, sync, syncNow, leave, store } = useSession();
  const { categories, category, account, expenses, budgets, bills, accounts, transfers, pending, today } = useData();
  const toast = useToast();
  const [cat, setCat] = useState<Category | 'new' | null>(null);
  const [secure, setSecure] = useState<'password' | 'code' | 'delete' | null>(null);
  const [devices, setDevices] = useState<Device[] | string | null>(null);
  const [theme, setTheme] = useState(localStorage.getItem('sahispend.theme') ?? 'auto');
  const [leaving, setLeaving] = useState(false);
  const load = useCallback(() => api<{ devices: Device[] }>('GET', '/auth/devices').then((r) => setDevices(r.devices), (e: Error) => setDevices(e.message)), []);
  useEffect(() => { if (!me!.demo) void load(); }, [load, me]);

  const signOut = async () => {
    setLeaving(true);
    // Give unsent changes a last chance before this device's copy is removed.
    if (pending.size) await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 8000))]);
    const left = await store!.outbox.count();
    if (left && !confirm(`${left} ${left === 1 ? 'change hasn’t' : 'changes haven’t'} been synced and will be lost if you sign out now. Sign out anyway?`)) return setLeaving(false);
    await leave();
  };

  return (
    <>
      <div className="title"><h1>Settings</h1></div>
      {me!.demo ? <TryNote /> : <section className="panel">
        <h2>Account</h2>
        <p>{me!.name}<br /><span className="soft">{me!.email}</span></p>
        <p className="hint">{sync.at ? `Last synced at ${new Date(sync.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}.` : 'Not synced since you opened the app.'} {pending.size ? `${pending.size} not synced yet.` : 'Nothing waiting.'}</p>
        <div className="row"><button onClick={() => void syncNow()} disabled={sync.state === 'syncing'}>Sync now</button><button onClick={() => void signOut()} disabled={leaving}>{leaving ? 'Signing out…' : 'Sign out'}</button></div>
      </section>}
      <section className="panel">
        <h2>Appearance</h2>
        <div className="chips small" role="radiogroup" aria-label="Appearance">{[['auto', 'Match device'], ['light', 'Light'], ['dark', 'Dark']].map(([v, n]) => <label key={v}><input type="radio" name="theme" checked={theme === v} onChange={() => { setTheme(v!); localStorage.setItem('sahispend.theme', v!); (window as any).applyTheme(); }} /><span>{n}</span></label>)}</div>
      </section>
      <section className="panel">
        <header><h2>Categories</h2><button onClick={() => setCat('new')}>New category</button></header>
        <ul className="tags">{categories.map((c) => <li key={c.id}><button onClick={() => setCat(c)} aria-label={`Edit ${c.name}`}><CategoryIcon category={c} />{c.name}</button></li>)}</ul>
      </section>
      <section className="panel">
        <h2>Your data</h2>
        <p className="hint">{expenses.length} {expenses.length === 1 ? 'expense' : 'expenses'}. Downloads work without a connection.</p>
        <div className="row">
          <button onClick={() => { download(`sahispend-${today}.csv`, toCsv(expenses, (id) => category(id).name, (id) => account(id)?.name ?? ''), 'text/csv'); toast('Spreadsheet downloaded'); }}>Spreadsheet (CSV)</button>
          <button onClick={() => { download(`sahispend-backup-${today}.json`, toBackup(expenses, categories, budgets, bills, accounts, transfers), 'application/json'); toast('Backup downloaded'); }}>Full backup (JSON)</button>
        </div>
      </section>
      {!me!.demo && <section className="panel">
        <h2>Signed-in devices</h2>
        {typeof devices === 'string' ? <p className="hint">{devices}</p> : !devices ? <p className="hint">Loading…</p> : (
          <ul className="plain">{devices.map((d) => <li key={d.id}><span>{d.device}</span><span className="soft">{d.current ? 'This device' : `Seen ${new Date(d.seenAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}</span>{!d.current && <button aria-label={`Sign out ${d.device}`} onClick={() => api('DELETE', `/auth/devices/${d.id}`).then(() => { toast(`${d.device} signed out`); void load(); }, (e: Error) => toast(e.message))}>Sign out</button>}</li>)}</ul>
        )}
      </section>}
      {!me!.demo && <section className="panel">
        <h2>Security</h2>
        <div className="row"><button onClick={() => setSecure('password')}>Change password</button><button onClick={() => setSecure('code')}>New recovery code</button><button className="danger" onClick={() => setSecure('delete')}>Delete account</button></div>
      </section>}
      {cat && <CategorySheet category={cat === 'new' ? null : cat} onClose={() => setCat(null)} />}
      {secure && <PasswordSheet mode={secure} onClose={() => setSecure(null)} />}
    </>
  );
}

import '@fontsource-variable/anek-latin';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { CaptureProvider, useCapture } from './capture.tsx';
import { DataProvider, useData } from './data.tsx';
import { AccountScreen, AccountsScreen } from './screens/Accounts.tsx';
import { AskScreen } from './screens/Ask.tsx';
import { AuthScreen } from './screens/Auth.tsx';
import { BillsScreen, useBills } from './screens/Bills.tsx';
import { BudgetsScreen } from './screens/Budgets.tsx';
import { CheckScreen } from './screens/Check.tsx';
import { ExpenseSheet, type Editing } from './screens/ExpenseSheet.tsx';
import { ExpensesScreen } from './screens/Expenses.tsx';
import { HomeScreen } from './screens/Home.tsx';
import { MoveSheet } from './screens/MoveSheet.tsx';
import { ReviewScreen } from './screens/Review.tsx';
import { SettingsScreen } from './screens/Settings.tsx';
import { TrendsScreen } from './screens/Trends.tsx';
import { TryBar, WelcomeScreen } from './screens/Welcome.tsx';
import { SessionProvider, useSession } from './session.tsx';
import './styles.css';
import { Icon, ToastProvider } from './ui.tsx';

const PAGES = [
  // The first four fit a phone's bottom bar, with Add in the middle. The rest are a tap away on Home or at the top.
  { to: '/', name: 'Home', icon: 'home', phone: true }, { to: '/expenses', name: 'Expenses', icon: 'list', phone: true },
  { to: '/budgets', name: 'Budgets', icon: 'budget', phone: true }, { to: '/trends', name: 'Trends', icon: 'trends', phone: true },
  { to: '/accounts', name: 'Accounts', icon: 'wallet', phone: false }, { to: '/ask', name: 'Ask', icon: 'ask', phone: false }, { to: '/bills', name: 'Bills', icon: 'bills', phone: false }, { to: '/settings', name: 'Settings', icon: 'settings', phone: false },
] as const;

/** Says where your changes are, in words */
function SyncNote() {
  const { me, sync, syncNow } = useSession();
  const { pending } = useData();
  const waiting = [...pending.values()].filter((p) => p.state === 'waiting').length;
  const stuck = pending.size - waiting;
  const count = `${waiting} ${waiting === 1 ? 'change' : 'changes'}`;
  const text = sync.state === 'syncing' ? (waiting ? `Sending ${count}…` : 'Checking…')
    : sync.state === 'offline' ? (waiting ? `${count} saved on this device` : 'Working offline')
    : sync.state === 'waking' ? (waiting ? `${count} saved here, server waking up` : 'Server waking up')
    : sync.state === 'error' ? 'Couldn’t sync, trying again' : waiting ? `${count} to send` : stuck ? `${stuck} not synced, needs your decision` : sync.at ? 'All synced' : 'Checking…';
  if (me!.demo) return <p className="sync"><i aria-hidden="true" /><span>Sample data</span></p>;
  return <button className={`sync ${sync.state}`} onClick={() => void syncNow()} title="Sync now"><i aria-hidden="true" /><span>{text}</span></button>;
}

function Shell() {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const { pending } = useData();
  const { list: drafts } = useCapture();
  const { due } = useBills();
  const owed = due.filter((b) => b.inDays <= 0).length;
  // On phones that show it, the app's icon carries the number of bills due.
  useEffect(() => { if ('setAppBadge' in navigator) (owed ? navigator.setAppBadge(owed) : navigator.clearAppBadge()).catch(() => {}); }, [owed]);
  const review = [...pending.values()].filter((p) => p.state !== 'waiting').length;
  useEffect(() => { if (params.has('add')) { setEditing('new'); setParams((p) => { p.delete('add'); return p; }, { replace: true }); } }, [params, setParams]);
  useEffect(() => { window.scrollTo(0, 0); document.title = `${PAGES.find((p) => p.to === pathname)?.name ?? (pathname === '/check' ? 'Check' : pathname.startsWith('/accounts/') ? 'Account' : 'Review')} · SahiSpend`; }, [pathname]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target as HTMLElement).closest('input, select, textarea, dialog')) { e.preventDefault(); setEditing('new'); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <aside>
        <Link to="/" className="brand"><b aria-hidden="true">₹</b>SahiSpend</Link>
        <nav aria-label="Main">{PAGES.map((p) => <NavLink key={p.to} to={p.to} end={p.to === '/'} className={p.phone ? undefined : 'wide-only'}><Icon name={p.icon} /><span>{p.name}</span></NavLink>)}</nav>
        <button className="primary add" onClick={() => setEditing('new')} aria-keyshortcuts="n"><Icon name="plus" /><span>Add expense</span></button>
        <SyncNote />
        <Link to="/settings" className="gear" aria-label="Settings"><Icon name="settings" /></Link>
      </aside>
      <main id="main" tabIndex={-1}>
        <TryBar />
        {review > 0 && pathname !== '/review' && <Link to="/review" className="alert"><b>{review} {review === 1 ? 'change needs' : 'changes need'} your decision</b><span>Review</span></Link>}
        {drafts.length > 0 && pathname !== '/check' && <Link to="/check" className="alert wait"><b>{drafts.length} waiting for you to check</b><span>Check</span></Link>}
        <Routes>
          <Route path="/" element={<HomeScreen edit={setEditing} />} />
          <Route path="/expenses" element={<ExpensesScreen edit={setEditing} />} />
          <Route path="/budgets" element={<BudgetsScreen />} />
          <Route path="/trends" element={<TrendsScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/accounts" element={<AccountsScreen edit={setEditing} />} />
          <Route path="/accounts/:id" element={<AccountScreen key={pathname} edit={setEditing} />} />
          <Route path="/ask" element={<AskScreen edit={setEditing} />} />
          <Route path="/bills" element={<BillsScreen edit={setEditing} />} />
          <Route path="/check" element={<CheckScreen />} />
          <Route path="/review" element={<ReviewScreen />} />
          {['/signin', '/signup'].map((p) => <Route key={p} path={p} element={<Navigate to="/" replace />} />)}
          <Route path="*" element={<div className="empty"><h1>That page isn’t here</h1><Link to="/">Go to Home</Link></div>} />
        </Routes>
      </main>
      {editing && (typeof editing === 'object' && 'move' in editing
        ? <MoveSheet start={editing.move} onClose={() => setEditing(null)} />
        : <ExpenseSheet editing={editing} onClose={() => setEditing(null)} onMove={() => setEditing({ move: {} })} />)}
    </div>
  );
}

function UpdateNotice() {
  const [worker, setWorker] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let updating = false;
    // On a first visit the worker takes over quietly. Any later change is a new version, so the page reloads to match it.
    let had = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !updating) { updating = true; location.reload(); } had = true; });
    void navigator.serviceWorker.register('/sw.js').then((reg) => {
      const look = () => { if (reg.waiting && navigator.serviceWorker.controller) setWorker(reg.waiting); };
      look();
      reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', look));
    }, () => {});
  }, []);
  return worker && <div className="update" role="status">A new version is ready.<button onClick={() => worker.postMessage('update')}>Update</button></div>;
}

function App() {
  const { me, locked } = useSession();
  const { pathname } = useLocation();
  if (!me && pathname === '/') return <WelcomeScreen />;
  if (!me || locked) return <AuthScreen key={pathname} />;
  return <DataProvider key={me.id} loading={<div className="splash" role="status">Opening your expenses…</div>}><CaptureProvider><Shell /></CaptureProvider></DataProvider>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><SessionProvider><ToastProvider><App /><UpdateNotice /></ToastProvider></SessionProvider></BrowserRouter></StrictMode>,
);

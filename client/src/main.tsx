import '@fontsource-variable/anek-latin';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { CaptureProvider, useCapture } from './capture.tsx';
import { DataProvider, useData } from './data.tsx';
import { AskScreen } from './screens/Ask.tsx';
import { AuthScreen } from './screens/Auth.tsx';
import { BillsScreen, useBills } from './screens/Bills.tsx';
import { BudgetsScreen } from './screens/Budgets.tsx';
import { CheckScreen } from './screens/Check.tsx';
import { ExpenseSheet, type Editing } from './screens/ExpenseSheet.tsx';
import { ExpensesScreen } from './screens/Expenses.tsx';
import { HomeScreen } from './screens/Home.tsx';
import { ReviewScreen } from './screens/Review.tsx';
import { SettingsScreen } from './screens/Settings.tsx';
import { TrendsScreen } from './screens/Trends.tsx';
import { SessionProvider, useSession } from './session.tsx';
import './styles.css';
import { Icon, ToastProvider } from './ui.tsx';

const PAGES = [
  { to: '/', name: 'Home', icon: 'home' }, { to: '/expenses', name: 'Expenses', icon: 'list' },
  { to: '/budgets', name: 'Budgets', icon: 'budget' }, { to: '/trends', name: 'Trends', icon: 'trends' }, { to: '/settings', name: 'Settings', icon: 'settings' },
] as const;

/** Says where your changes are, in words */
function SyncNote() {
  const { sync, syncNow } = useSession();
  const { pending } = useData();
  const waiting = [...pending.values()].filter((p) => p.state === 'waiting').length;
  const stuck = pending.size - waiting;
  const count = `${waiting} ${waiting === 1 ? 'change' : 'changes'}`;
  const text = sync.state === 'syncing' ? (waiting ? `Sending ${count}…` : 'Checking…')
    : sync.state === 'offline' ? (waiting ? `${count} saved on this device` : 'Working offline')
    : sync.state === 'waking' ? (waiting ? `${count} saved here, server waking up` : 'Server waking up')
    : sync.state === 'error' ? 'Couldn’t sync, trying again' : waiting ? `${count} to send` : stuck ? `${stuck} not synced, needs your decision` : sync.at ? 'All synced' : 'Checking…';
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
  useEffect(() => { window.scrollTo(0, 0); document.title = `${PAGES.find((p) => p.to === pathname)?.name ?? ({ '/check': 'Check', '/ask': 'Ask', '/bills': 'Bills' }[pathname] ?? 'Review')} · SahiSpend`; }, [pathname]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target as HTMLElement).closest('input, select, textarea, dialog')) { e.preventDefault(); setEditing('new'); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  return (
    <div className={`shell${pathname === '/settings' || pathname === '/review' || pathname === '/check' || pathname === '/bills' || pathname === '/ask' ? ' quiet' : ''}`}>
      <a className="skip" href="#main">Skip to content</a>
      <aside>
        <Link to="/" className="brand"><b aria-hidden="true">₹</b>SahiSpend</Link>
        <nav aria-label="Main">{PAGES.map((p) => <NavLink key={p.to} to={p.to} end={p.to === '/'}><Icon name={p.icon} /><span>{p.name}</span></NavLink>)}</nav>
        <button className="primary add" onClick={() => setEditing('new')} aria-keyshortcuts="n"><Icon name="plus" /><span>Add expense</span></button>
        <SyncNote />
      </aside>
      <main id="main" tabIndex={-1}>
        {review > 0 && pathname !== '/review' && <Link to="/review" className="alert"><b>{review} {review === 1 ? 'change needs' : 'changes need'} your decision</b><span>Review</span></Link>}
        {drafts.length > 0 && pathname !== '/check' && <Link to="/check" className="alert wait"><b>{drafts.length} waiting for you to check</b><span>Check</span></Link>}
        <Routes>
          <Route path="/" element={<HomeScreen edit={setEditing} />} />
          <Route path="/expenses" element={<ExpensesScreen edit={setEditing} />} />
          <Route path="/budgets" element={<BudgetsScreen />} />
          <Route path="/trends" element={<TrendsScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/ask" element={<AskScreen edit={setEditing} />} />
          <Route path="/bills" element={<BillsScreen edit={setEditing} />} />
          <Route path="/check" element={<CheckScreen />} />
          <Route path="/review" element={<ReviewScreen />} />
          <Route path="*" element={<div className="empty"><h1>That page isn’t here</h1><Link to="/">Go to Home</Link></div>} />
        </Routes>
      </main>
      {editing && <ExpenseSheet editing={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function UpdateNotice() {
  const [worker, setWorker] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let updating = false;
    const had = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !updating) { updating = true; location.reload(); } });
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
  if (!me || locked) return <AuthScreen />;
  return <DataProvider key={me.id} loading={<div className="splash" role="status">Opening your expenses…</div>}><CaptureProvider><Shell /></CaptureProvider></DataProvider>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><SessionProvider><ToastProvider><App /><UpdateNotice /></ToastProvider></SessionProvider></BrowserRouter></StrictMode>,
);

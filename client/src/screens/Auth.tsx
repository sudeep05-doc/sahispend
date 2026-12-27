import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { Me } from '../../../shared/items.ts';
import { api } from '../api.ts';
import { useSession } from '../session.tsx';
import { Field, useWork } from '../ui.tsx';

type Mode = 'in' | 'up' | 'recover';

export function RecoveryCode({ code, done }: { code: string; done: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="recovery">
      <p>If you forget your password, this code is the only way back in. We never see it again, so save it somewhere safe now.</p>
      <code>{code}</code>
      <div className="row">
        <button onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy code'}</button>
        <button className="primary" onClick={done}>I’ve saved it</button>
      </div>
    </div>
  );
}

export function AuthScreen() {
  const { me, locked, store, enter, forget } = useSession();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(pathname === '/signup' && !locked ? 'up' : 'in');
  const open = (user: Me) => { if (pathname === '/signin' || pathname === '/signup') navigate('/', { replace: true }); enter(user); };
  const [form, setForm] = useState({ name: '', email: me?.email ?? '', password: '', code: '' });
  const [saved, setSaved] = useState<{ user: Me; recoveryCode: string } | null>(null);
  const [slow, setSlow] = useState(false);
  const { busy, error, setError, run } = useWork();
  const waiting = useLiveQuery(async () => (locked && store ? store.outbox.count() : 0), [locked, store]) ?? 0;
  useEffect(() => { document.title = 'Sign in · SahiSpend'; }, []);
  useEffect(() => { if (!busy) return setSlow(false); const t = setTimeout(() => setSlow(true), 4000); return () => clearTimeout(t); }, [busy]);

  const go = (m: Mode) => { setMode(m); setError(null); setForm((f) => ({ ...f, password: '' })); };
  const bind = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }), error: error?.field === k ? error.text : undefined });
  const submit = run(async () => {
    const { name, email, password, code } = form;
    if (mode === 'in') return open((await api<{ user: Me }>('POST', '/auth/login', { email, password })).user);
    setSaved(await api('POST', mode === 'up' ? '/auth/signup' : '/auth/recover', mode === 'up' ? { name, email, password } : { email, code, password }));
  });

  return (
    <div className="auth">
      <header className="auth-side">
        {locked ? <p className="brand"><b aria-hidden="true">₹</b>SahiSpend</p> : <Link to="/" className="brand"><b aria-hidden="true">₹</b>SahiSpend</Link>}
        <h1>Know what’s right to spend.</h1>
        <p>Your spending is yours: no ads, no bank logins, and it works without a connection.</p>
      </header>
      <main>
        {saved ? (
          <><h2>Save your recovery code</h2><RecoveryCode code={saved.recoveryCode} done={() => open(saved.user)} /></>
        ) : (
          <>
            <h2>{locked ? 'Sign in again' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create your account' : 'Reset your password'}</h2>
            {locked && <p className="hint">This device was signed out. Your data is still here{waiting > 0 && <>, including <b>{waiting} unsent {waiting === 1 ? 'change' : 'changes'}</b></>}. Sign in to see it.</p>}
            <form onSubmit={submit} noValidate>
              {mode === 'up' && <Field label="Your name" autoComplete="name" {...bind('name')} />}
              <Field label="Email" type="email" autoComplete="username" inputMode="email" {...bind('email')} />
              {mode === 'recover' && <Field label="Recovery code" autoComplete="off" autoCapitalize="characters" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" {...bind('code')} />}
              <Field label={mode === 'recover' ? 'New password' : 'Password'} type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} hint={mode === 'in' ? undefined : 'At least 10 characters. A few random words work well.'} {...bind('password')} />
              {error && !['name', 'email', 'password', 'code'].includes(error.field ?? '') && <p className="error" role="alert">{error.text}</p>}
              <button className="primary wide" disabled={busy}>{busy ? 'One moment…' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Set new password'}</button>
              {slow && <p className="hint" role="status">The server was asleep and is waking up. This can take a minute.</p>}
            </form>
            <div className="links">
              {mode !== 'in' && <button onClick={() => go('in')}>I have an account</button>}
              {mode === 'in' && !locked && <button onClick={() => go('up')}>Create an account</button>}
              {mode === 'in' && <button onClick={() => go('recover')}>Forgot password</button>}
              {locked && <button onClick={() => { if (confirm(waiting ? `This permanently deletes ${waiting} unsent changes. Continue?` : 'Remove this account’s data from this device? It stays on the server.')) void forget(); }}>Remove from this device</button>}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

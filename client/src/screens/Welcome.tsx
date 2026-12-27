import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { looksLikeBank, readMessages } from '../../../shared/capture/bank.ts';
import { readSentence } from '../../../shared/capture/sentence.ts';
import { showDay, today as readToday } from '../../../shared/dates.ts';
import { learner } from '../../../shared/insight/learn.ts';
import type { Category } from '../../../shared/items.ts';
import { formatMoney } from '../../../shared/money.ts';
import { starters } from '../../../shared/sample.ts';
import { CategoryIcon } from '../category.tsx';
import { useSession } from '../session.tsx';
import { Icon, useWork } from '../ui.tsx';

const EXAMPLES = ['chai 40, auto 120 yesterday', 'दूध के ₹60 दिए', 'Rs 250 debited from A/c XX12 via UPI to Zomato'];
const CATEGORIES = starters() as Category[];

/** Reads what a visitor types with the same code the app uses. Nothing is staged and nothing is sent. */
function LiveBox() {
  const [text, setText] = useState(EXAMPLES[0]!);
  const guess = useMemo(() => learner(CATEGORIES, []), []);
  const found = useMemo(() => {
    const day = readToday();
    if (!text.trim()) return [];
    const { drafts } = looksLikeBank(text) ? readMessages(text, day) : readSentence(text, day);
    return drafts.filter((d) => d.amount).slice(0, 3).map((d) => ({ ...d, category: CATEGORIES.find((c) => c.id === (d.categoryId ?? guess(d.note, d.amount).id)), when: d.date === day ? 'Today' : showDay(d.date, { day: 'numeric', month: 'short' }) }));
  }, [text, guess]);
  return (
    <div className="live">
      <label htmlFor="live">Try it here: type what you spent</label>
      <input id="live" value={text} maxLength={200} autoComplete="off" onChange={(e) => setText(e.target.value)} />
      <ul aria-live="polite">
        {found.map((d, i) => (
          <li key={i}>
            {d.category ? <CategoryIcon category={d.category} /> : <CategoryIcon category={{ id: 'other', icon: '❔' }} />}
            <span><b>{d.note || 'Expense'}</b><small>{d.category?.name ?? 'It would ask you which category'}, {d.when}</small></span>
            <strong>{formatMoney(d.amount!)}</strong>
          </li>
        ))}
        {!found.length && <li className="none">Add an amount, like “chai 40”</li>}
      </ul>
      <div className="egs">{EXAMPLES.map((e, i) => <button key={e} aria-pressed={e === text} onClick={() => setText(e)}>{['English', 'हिन्दी', 'Bank message'][i]}</button>)}</div>
    </div>
  );
}

const PARTS = [
  { shot: 'home', title: 'What’s left, for each day', text: 'It takes what you’ve spent and the bills still to come, then shows what you can spend a day. Rings show which budgets are filling up.', alt: 'The Home screen: money left this month, with a ring for each budget' },
  { shot: 'accounts', title: 'What’s in the bank, and in your purse', text: 'Add your bank, cash, wallets and cards once. Spending, withdrawals and card bills then change each balance for you. It never connects to your bank.', alt: 'The Accounts screen: a savings account, cash and a credit card, with the money left after paying the card' },
  { shot: 'ask', title: 'Ask where it went', text: 'Ask in English, Hindi or a mix. The answer is added up from your own expenses and shows what it counted.', alt: 'A question about food spending, answered with the difference from last month' },
  { shot: 'bills', title: 'Bills, before they’re due', text: 'It spots rent, recharges and subscriptions in your spending, and reminds you of the ones you choose.', alt: 'The Bills screen, offering reminders for regular payments it found' },
];

function TryButton({ children }: { children: string }) {
  const { tryIt } = useSession();
  const { busy, error, run } = useWork();
  return <><button className="primary big-button" disabled={busy} onClick={() => void run(tryIt)()}>{busy ? 'Opening…' : children}</button>{error && <p className="error" role="alert">This browser won’t let the app store its sample. A private window can cause this.</p>}</>;
}

export function WelcomeScreen() {
  useEffect(() => { document.title = 'SahiSpend: know what’s right to spend'; }, []);
  return (
    <div className="welcome">
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <p className="brand"><b aria-hidden="true">₹</b>SahiSpend</p>
        <Link to="/signin">Sign in</Link>
      </header>
      <main id="main" tabIndex={-1}>
        <section className="pitch">
          <div>
            <h1>Know what’s right to spend.</h1>
            <p>Write “chai 40” or paste a bank message. SahiSpend adds it up, keeps your bills aside and shows what’s left for today.</p>
            <div className="cta"><TryButton>Try it with sample data</TryButton><Link to="/signup">Create an account</Link></div>
            <p className="fine">No account needed to try. Free, with no ads.</p>
          </div>
          <LiveBox />
        </section>
        {PARTS.map((p) => (
          <section className="part" key={p.shot}>
            <div><h2>{p.title}</h2><p>{p.text}</p></div>
            <div className="phone"><img src={`/shots/${p.shot}.webp`} alt={p.alt} width={390} height={720} loading="lazy" /></div>
          </section>
        ))}
        <section className="promise">
          <h2>Your spending stays yours</h2>
          <ul>
            <li><Icon name="receipt" /><p><b>Read on your device.</b> Receipts, statements and bank messages are never uploaded. Only the expenses you add are synced.</p></li>
            <li><Icon name="cloud" /><p><b>Works with no connection.</b> Add, search and ask offline. It syncs when you’re back.</p></li>
            <li><Icon name="check" /><p><b>Right to the paisa.</b> You confirm everything it reads, and plain arithmetic does the sums.</p></li>
          </ul>
        </section>
        <section className="last">
          <h2>See it with a made-up month</h2>
          <div className="cta"><TryButton>Open the sample</TryButton><Link to="/signup">Create an account</Link></div>
        </section>
      </main>
      <footer><p>SahiSpend. “Sahi” is Hindi for “right”.</p><a href="https://github.com/sudeep05-doc/sahispend">See the code on GitHub</a></footer>
    </div>
  );
}

function useStop() {
  const { leave } = useSession();
  const go = useNavigate();
  return (to: string) => { void leave().then(() => go(to)); };
}
export function TryBar() {
  const { me } = useSession();
  const stop = useStop();
  return me?.demo ? <div className="trying" role="note"><p><b>You’re trying SahiSpend.</b> <span>This is made-up spending, kept only on this device.</span></p><div><button onClick={() => stop('/signup')}>Create an account</button><button onClick={() => stop('/')}>Close sample</button></div></div> : null;
}
export function TryNote() {
  const stop = useStop();
  return <section className="panel"><h2>Sample data</h2><p className="hint">Change anything you like: none of it is sent anywhere. An account starts empty, so the sample isn’t carried over.</p><div className="row"><button onClick={() => stop('/signup')}>Create an account</button><button onClick={() => stop('/')}>Close sample</button></div></section>;
}

import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ACCOUNT_TYPES, history, totals } from '../../../shared/accounts.ts';
import type { Account, AccountType } from '../../../shared/items.ts';
import { formatMoney, parseMoney, plainMoney } from '../../../shared/money.ts';
import { CategoryIcon } from '../category.tsx';
import { useData } from '../data.tsx';
import { useStore } from '../session.tsx';
import { change } from '../store.ts';
import { Field, Icon, Meter, Money, Sheet, useToast, useWork } from '../ui.tsx';
import type { Editing } from './ExpenseSheet.tsx';
import { dayName } from './Rows.tsx';

const TYPES = Object.keys(ACCOUNT_TYPES) as AccountType[];
const ABOUT: Record<AccountType, string> = {
  bank: 'UPI, net banking and debit card payments from this account all come out of its balance.',
  cash: 'What’s in your purse or at home.',
  wallet: 'A wallet or prepaid card you load money into. If your UPI app pays straight from your bank, add the bank instead.',
  credit: 'Shows what you owe. Buying with it is spending; paying its bill only moves money.',
};
const PLACEHOLDER: Record<AccountType, string> = { bank: 'Bank account', cash: 'Cash', wallet: 'Wallet', credit: 'Credit card' };
/** Reads a balance, where nothing and zero are both fine. Null when it isn't clear. */
const readBalance = (text: string) => (/^\s*(?:₹\s*)?0*(?:\.0{0,2})?\s*$/.test(text) ? 0 : parseMoney(text));
const readDigits = (text: string) => { const parts = text.split(/[\s,;/]+/).filter(Boolean); return parts.length <= 8 && parts.every((p) => /^\d{3,4}$/.test(p)) ? [...new Set(parts)] : null; };
const kindOf = (a: Account) => a.type === 'cash' ? 'In hand' : `${ACCOUNT_TYPES[a.type]}${a.digits.length ? `, ending ${a.digits.join(', ')}` : ''}`;

export const AccountIcon = ({ type }: { type: AccountType }) => <span className="acc-icon" aria-hidden="true"><Icon name={type} /></span>;
/** "₹2,300 owed" for a card, a plain balance for the rest */
export function Balance({ account: a }: { account: Account }) {
  const n = useData().balance.get(a.id) ?? 0;
  return a.type === 'credit' ? <>{formatMoney(Math.abs(n))} <small>{n > 0 ? 'in credit' : 'owed'}</small></> : <span className={n < 0 ? 'bad' : ''}>{formatMoney(n)}</span>;
}

function AccountSheet({ account: a, type: first = 'bank', onClose }: { account?: Account; type?: AccountType; onClose: (id?: string) => void }) {
  const { accounts, today } = useData();
  const store = useStore();
  const toast = useToast();
  const go = useNavigate();
  const [type, setType] = useState<AccountType>(a?.type ?? first);
  const [name, setName] = useState(a?.name ?? '');
  const [amount, setAmount] = useState('');
  const [limit, setLimit] = useState(a?.limit ? plainMoney(a.limit) : '');
  const [digits, setDigits] = useState(a?.digits.join(', ') ?? '');
  const { busy, error, setError, run } = useWork();
  const save = run(async () => {
    const clean = name.trim() || PLACEHOLDER[type];
    const start = readBalance(amount), cap = limit.trim() ? parseMoney(limit) : null, ends = readDigits(digits);
    if (accounts.some((x) => x.id !== a?.id && x.name.toLowerCase() === clean.toLowerCase())) return setError({ text: 'You already have an account with that name', field: 'name' });
    if (!a && start === null) return setError({ text: 'Enter an amount like 5000, or 0', field: 'amount' });
    if (type === 'credit' && limit.trim() && !cap) return setError({ text: 'Enter an amount like 50000', field: 'limit' });
    if (!ends) return setError({ text: 'Use the last 3 or 4 digits, like 1234', field: 'digits' });
    const next: Account = { kind: 'account', id: a?.id ?? crypto.randomUUID(), name: clean, type, start: a ? a.start : type === 'credit' ? 0 - start! : start!, from: a?.from ?? today, at: a?.at ?? Date.now(), limit: type === 'credit' ? cap : null, digits: type === 'cash' ? [] : ends };
    await change(store, [next]);
    toast(`${clean} ${a ? 'updated' : 'added'}`);
    onClose(next.id);
  });
  const remove = run(async () => {
    const { kind, id, name, type, start, from, at, limit, digits } = a!;
    const plain: Account = { kind, id, name, type, start, from, at, limit, digits };
    await change(store, [plain], true);
    toast(`${name} removed. Its expenses are still there.`, () => void change(store, [plain]));
    onClose();
    void go('/accounts');
  });
  const err = (f: string) => (error?.field === f ? error.text : undefined);
  return (
    <Sheet title={a ? `Change ${a.name}` : 'Add an account'} onClose={() => onClose()}>
      <form onSubmit={save} noValidate>
        {!a && <fieldset><legend>What is it?</legend><div className="chips small">{TYPES.map((t) => <label key={t}><input type="radio" name="type" checked={type === t} onChange={() => { setType(t); setError(null); }} /><span>{ACCOUNT_TYPES[t]}</span></label>)}</div></fieldset>}
        <p className="hint">{ABOUT[type]}</p>
        <Field label="Name" maxLength={40} autoComplete="off" data-focus="" placeholder={PLACEHOLDER[type]} value={name} onChange={(e) => setName(e.target.value)} error={err('name')} />
        {!a && <Field label={type === 'credit' ? 'What you owe on it now, in rupees' : 'What it holds now, in rupees'} inputMode="decimal" autoComplete="off" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} error={err('amount')} hint="Expenses from before now won’t be taken off again." />}
        {type === 'credit' && <Field label="Credit limit (optional)" inputMode="decimal" autoComplete="off" value={limit} onChange={(e) => setLimit(e.target.value)} error={err('limit')} />}
        {type !== 'cash' && <Field label="Last 4 digits (optional)" inputMode="text" autoComplete="off" placeholder="1234, 5678" value={digits} onChange={(e) => setDigits(e.target.value)} error={err('digits')} hint={type === 'bank' ? 'Of the account and its debit card, so bank messages find it. Never the full number.' : 'So bank messages find it. Never the full number.'} />}
        {error && !error.field && <p className="error" role="alert">{error.text}</p>}
        <div className="actions">{a && <button type="button" className="danger" onClick={() => void remove()}>Remove</button>}<button className="primary" disabled={busy}>{a ? 'Save changes' : 'Add account'}</button></div>
      </form>
    </Sheet>
  );
}

/** Makes the app agree with the bank. Counting starts again from the amount entered. */
function BalanceSheet({ account: a, edit, onClose }: { account: Account; edit: (e: Editing) => void; onClose: () => void }) {
  const { balance, today } = useData();
  const store = useStore();
  const toast = useToast();
  const [text, setText] = useState('');
  const { busy, error, setError, run } = useWork();
  const owed = a.type === 'credit';
  const now = balance.get(a.id) ?? 0;
  const typed = text.trim() ? readBalance(text) : null;
  const real = typed === null ? null : owed ? 0 - typed : typed;
  const gap = real === null ? 0 : real - now;
  const save = run(async () => {
    if (real === null) return setError({ text: 'Enter an amount like 5000, or 0' });
    const { kind, id, name, type, limit, digits } = a;
    const old: Account = { kind, id, name, type, start: a.start, from: a.from, at: a.at, limit, digits };
    await change(store, [{ ...old, start: real, from: today, at: Date.now() }]);
    toast(`${name} is now ${formatMoney(Math.abs(real))}${owed ? ' owed' : ''}`, () => void change(store, [old]));
    onClose();
  });
  return (
    <Sheet title={`Correct ${a.name}`} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <p className="hint">SahiSpend makes it {formatMoney(Math.abs(now))}{owed ? ' owed' : now < 0 ? ' below zero' : ''}.</p>
        <div className="amount"><Field label={owed ? 'What you really owe, in rupees' : a.type === 'cash' ? 'What you really have, in rupees' : 'What your bank or app says, in rupees'} inputMode="decimal" autoComplete="off" data-focus="" placeholder="0" value={text} onChange={(e) => { setText(e.target.value); setError(null); }} error={error?.text} /></div>
        {gap !== 0 && <p className="notice">That’s {formatMoney(Math.abs(gap))} {gap < 0 ? (owed ? 'more owed' : 'less') : owed ? 'less owed' : 'more'} than recorded. {gap < 0 ? 'Some spending is probably missing.' : 'Some money in is probably missing.'}</p>}
        <div className="actions">
          {gap !== 0 && <button type="button" onClick={() => { onClose(); edit(gap < 0 ? { start: { amount: -gap, accountId: a.id, method: a.type === 'cash' ? 'cash' : owed ? 'card' : 'upi' } } : { move: { amount: gap, from: null, to: a.id } }); }}>Record the {formatMoney(Math.abs(gap))}</button>}
          <button className="primary" disabled={busy}>{gap ? 'Just correct it' : 'Save'}</button>
        </div>
      </form>
    </Sheet>
  );
}

export function AccountsScreen({ edit }: { edit: (e: Editing) => void }) {
  const { accounts, balance } = useData();
  const [adding, setAdding] = useState<AccountType | null>(null);
  const { have, owe } = totals(accounts, balance);
  const cards = accounts.some((a) => a.type === 'credit');
  return (
    <>
      <div className="title"><h1>Accounts</h1>{accounts.length > 0 && <button onClick={() => setAdding('bank')}>Add account</button>}</div>
      {accounts.length === 0 ? (
        <section className="panel">
          <h2>See what’s left in each place</h2>
          <p className="hint">Add where you keep money and enter what’s there now. From then on, spending and transfers change it for you. SahiSpend never connects to your bank.</p>
          <ul className="starts">{TYPES.map((t) => <li key={t}><button onClick={() => setAdding(t)}><AccountIcon type={t} /><span><b>{ACCOUNT_TYPES[t]}</b><small>{ABOUT[t]}</small></span></button></li>)}</ul>
        </section>
      ) : (
        <>
          <section className="hero worth" aria-label="All accounts">
            <div><p className="big"><Money paise={have} from="accounts" /></p><p className="lead">{accounts.some((a) => a.type !== 'credit') ? 'in your accounts' : 'in bank, cash or wallets'}</p>
              {cards && owe !== 0 && <p className="sub">{owe > 0 ? <>You owe <b>{formatMoney(owe)}</b> on cards. {have >= owe ? <>After paying it, <b>{formatMoney(have - owe)}</b> is left.</> : <>That’s <b>{formatMoney(owe - have)}</b> more than you have.</>}</> : <>Your cards are <b>{formatMoney(-owe)}</b> in credit.</>}</p>}</div>
            <div className="row"><button onClick={() => edit({ move: {} })}><Icon name="move" />Move money</button><button onClick={() => edit({ move: { from: null } })}><Icon name="into" />Money in</button></div>
          </section>
          <section className="panel"><ul className="accounts">{accounts.map((a) => {
            const n = balance.get(a.id) ?? 0;
            return (
              <li key={a.id}><Link to={`/accounts/${a.id}`}>
                <AccountIcon type={a.type} /><span><b>{a.name}</b><small>{kindOf(a)}</small></span><strong><Balance account={a} /></strong>
              </Link>{a.limit && <div className="cap"><Meter value={Math.max(0, -n)} max={a.limit} label={`${a.name} limit used`} /><small>{-n > a.limit ? <span className="bad">{formatMoney(-n - a.limit)} over its limit</span> : `${formatMoney(a.limit + n)} of ${formatMoney(a.limit)} still available`}</small></div>}</li>
            );
          })}</ul></section>
        </>
      )}
      {adding && <AccountSheet type={adding} onClose={() => setAdding(null)} />}
    </>
  );
}

const STEP = 60;
export function AccountScreen({ edit }: { edit: (e: Editing) => void }) {
  const { id = '' } = useParams();
  const { accounts, account, balance, expenses, transfers, category, today } = useData();
  const a = accounts.find((x) => x.id === id);
  const [open, setOpen] = useState<'change' | 'correct' | null>(null);
  const [shown, setShown] = useState(STEP);
  const list = useMemo(() => (a ? history(a, expenses, transfers) : []), [a, expenses, transfers]);
  if (!a) return <div className="empty"><h1>That account isn’t here</h1><Link to="/accounts">Go to Accounts</Link></div>;
  const n = balance.get(a.id) ?? 0, owed = a.type === 'credit';
  const place = (x: string | null) => (x ? (account(x)?.name ?? 'a removed account') : null);
  const old = list.findIndex((e) => e.after === null);
  return (
    <>
      <div className="title"><h1>{a.name}</h1><button onClick={() => setOpen('change')}>Change</button></div>
      <section className="hero worth" aria-label={`${a.name} now`}>
        <div><p className="big"><Money paise={owed ? Math.abs(n) : n} from={a.id} /></p><p className="lead">{owed ? (n > 0 ? 'in credit' : 'owed') : n < 0 ? 'below zero' : a.type === 'cash' ? 'in hand' : 'left'}</p>
          {owed && a.limit && <p className="sub">{formatMoney(Math.max(0, a.limit + n))} of your {formatMoney(a.limit)} limit is available.</p>}
          {!owed && n < 0 && <p className="sub">Some money in is probably missing. Correct the balance to match what you have.</p>}</div>
        <div className="row"><button onClick={() => setOpen('correct')}><Icon name="check" />Correct balance</button>{owed ? <button onClick={() => edit({ move: { to: a.id, note: 'Card bill', ...(n < 0 && { amount: -n }) } })}><Icon name="move" />Pay the bill</button> : <button onClick={() => edit({ move: { from: a.id } })}><Icon name="move" />Move money</button>}{!owed && <button onClick={() => edit({ move: { from: null, to: a.id } })}><Icon name="into" />Money in</button>}</div>
      </section>
      <section className="panel">
        <h2>What changed it</h2>
        {list.length === 0 ? <p className="hint">Nothing yet. Expenses paid from {a.name} will appear here.</p> : (
          <ul className="ledger">{list.slice(0, shown).map(({ item: x, change: c, after }, i) => (
            <li key={x.id}>
              {i === old && <p className="hint since">Before you entered its balance, so not counted</p>}
              <button onClick={() => edit(x.kind === 'expense' ? x : { move: x })}>
                {x.kind === 'expense' ? <CategoryIcon category={category(x.categoryId)} /> : <span className="acc-icon" aria-hidden="true"><Icon name={x.from === null ? 'into' : x.to === null ? 'out' : 'move'} /></span>}
                <span><b>{x.kind === 'expense' ? x.note || category(x.categoryId).name : x.note || (x.from === null ? 'Money in' : x.to === null ? 'Money out' : 'Moved')}</b><small>{dayName(x.date, today)}{x.kind === 'transfer' && x.from !== null && x.to !== null && (x.from === a.id ? `, to ${place(x.to)}` : `, from ${place(x.from)}`)}</small></span>
                <span className="n"><strong className={after === null ? 'soft' : ''}>{c > 0 ? '+' : '−'}{formatMoney(Math.abs(c))}</strong>{after !== null && <small>{owed ? `${formatMoney(Math.abs(after))} ${after > 0 ? 'in credit' : 'owed'}` : `${formatMoney(after)} left`}</small>}</span>
              </button>
            </li>
          ))}</ul>
        )}
        {list.length > shown && <button className="more" onClick={() => setShown(shown + STEP)}>Show {Math.min(STEP, list.length - shown)} more</button>}
      </section>
      <p><Link to="/accounts">All accounts</Link></p>
      {open === 'change' && <AccountSheet account={a} onClose={() => setOpen(null)} />}
      {open === 'correct' && <BalanceSheet account={a} edit={edit} onClose={() => setOpen(null)} />}
    </>
  );
}

/** One slim row for Home */
export function AccountStrip({ budgetLeft }: { budgetLeft: number | null }) {
  const { accounts, balance } = useData();
  if (!accounts.length) return <Link className="panel to" to="/accounts"><b>Track your balances</b><span className="soft">Bank, cash and cards</span></Link>;
  const { have } = totals(accounts, balance);
  const short = budgetLeft !== null && accounts.some((a) => a.type !== 'credit') && have < budgetLeft;
  return (
    <section className="strip-acc" aria-label="Accounts">
      <ul>{accounts.map((a) => <li key={a.id}><Link to={`/accounts/${a.id}`}><AccountIcon type={a.type} /><span><small>{a.name}</small> <b><Balance account={a} /></b></span></Link></li>)}<li><Link to="/accounts" className="all">All accounts</Link></li></ul>
      {short && <p className="hint">Your accounts hold {formatMoney(have)}, less than what’s left in your budget.</p>}
    </section>
  );
}

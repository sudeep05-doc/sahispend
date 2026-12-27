import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays, isDay, showDay } from '../../../shared/dates.ts';
import { changedAmount, dueList, findBills, showRhythm, toCalendar, type Due } from '../../../shared/insight/bills.ts';
import { METHODS, type Bill, type Method } from '../../../shared/items.ts';
import { formatMoney, parseMoney, plainMoney } from '../../../shared/money.ts';
import { CategoryIcon } from '../category.tsx';
import { useData } from '../data.tsx';
import { download } from '../files.ts';
import { useStore } from '../session.tsx';
import { change } from '../store.ts';
import { Field, Sheet, useToast, useWork } from '../ui.tsx';
import type { Editing } from './ExpenseSheet.tsx';

/** What's due, soonest first, and regular payments that haven't been added as bills */
export function useBills() {
  const { bills, expenses, today } = useData();
  return useMemo(() => ({ due: dueList(bills, expenses, today), found: findBills(expenses, bills, today) }), [bills, expenses, today]);
}
export const dueText = (b: Due) => (b.inDays === 0 ? 'Due today' : b.inDays === 1 ? 'Due tomorrow' : b.late ? `Was due ${showDay(b.due, { day: 'numeric', month: 'short' })}, not recorded yet` : `Due ${showDay(b.due, { day: 'numeric', month: 'short', ...(b.inDays > 200 && { year: 'numeric' }) })}${b.inDays < 15 ? `, in ${b.inDays} days` : ''}`);
const price = (b: Bill) => `${b.varies ? 'About ' : ''}${formatMoney(b.amount)}`;
const payment = (b: Bill, today: string): Editing => ({ start: { amount: b.varies ? undefined : b.amount, note: b.name, categoryId: b.categoryId, method: b.method, date: today } });

export function BillRow({ bill: b, edit, open, children }: { bill: Due; edit: (e: Editing) => void; open?: () => void; children?: React.ReactNode }) {
  const { category, today } = useData();
  const text = <><CategoryIcon category={category(b.categoryId)} /><span><b>{b.name}</b><small className={b.late ? 'bad' : ''}>{dueText(b)}</small></span><strong>{price(b)}</strong></>;
  return (
    <li className="bill">
      {open ? <button className="what" onClick={open}>{text}<span className="sr">Change this bill</span></button> : <div className="what">{text}</div>}
      {b.inDays <= 10 && <button aria-label={`Record ${b.name} as paid`} onClick={() => edit(payment(b, today))}>Paid</button>}
      {children}
    </li>
  );
}

const RHYTHMS: [Bill['unit'], number][] = [['day', 7], ['day', 14], ['day', 28], ['month', 1], ['day', 56], ['month', 2], ['day', 84], ['month', 3], ['month', 6], ['month', 12]];

function BillSheet({ bill, onClose }: { bill: Bill | Due | null; onClose: () => void }) {
  const { categories, category, today } = useData();
  const store = useStore();
  const toast = useToast();
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? plainMoney(bill.amount) : '');
  const [varies, setVaries] = useState(bill?.varies ?? false);
  const [rhythm, setRhythm] = useState(bill ? `${bill.unit}:${bill.every}` : 'month:1');
  const due = bill && 'due' in bill ? bill.due : (bill?.start ?? today);
  const [start, setStart] = useState(due);
  const [categoryId, setCategory] = useState(bill?.categoryId ?? '');
  const [method, setMethod] = useState<Method>(bill?.method ?? 'upi');
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useWork();
  const paise = parseMoney(amount);
  const good = isDay(start) && start >= addDays(today, -400) && start < '2100-01-01';
  const known = RHYTHMS.some(([u, n]) => `${u}:${n}` === rhythm) || !bill ? RHYTHMS : [[bill.unit, bill.every] as [Bill['unit'], number], ...RHYTHMS];

  const save = run(async () => {
    setTried(true);
    if (!name.trim() || !paise || !categoryId || !good) return;
    const [unit, every] = rhythm.split(':') as [Bill['unit'], string];
    // Leaving the date alone keeps the original one, so a bill on the 31st isn't moved to the 30th by one short month.
    await change(store, [{ kind: 'bill', id: bill?.id ?? `bill:${crypto.randomUUID()}`, name: name.trim(), amount: paise, varies, unit, every: Number(every), start: bill && start === due ? bill.start : start, categoryId, method, off: false }]);
    toast(`${name.trim()} ${bill ? 'updated' : 'added'}`);
    onClose();
  });
  const stop = run(async () => {
    const { kind, id, name, amount, varies, unit, every, start, categoryId, method } = bill!;
    const plain: Bill = { kind, id, name, amount, varies, unit, every, start, categoryId, method, off: false };
    await change(store, [{ ...plain, off: true }]);
    toast(`No more reminders for ${name}`, () => void change(store, [plain]));
    onClose();
  });
  return (
    <Sheet title={bill ? 'Change bill' : 'Add a bill'} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <Field label="Name" data-focus="" maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} hint="Use the name you’d write when you record it, like Rent" error={tried && !name.trim() ? 'Give it a name' : undefined} />
        <Field label={varies ? 'Usual amount in rupees' : 'Amount in rupees'} inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} error={tried && !paise ? 'Enter an amount like 599' : undefined} />
        <label className="tick"><input type="checkbox" checked={varies} onChange={(e) => setVaries(e.target.checked)} />The amount changes each time</label>
        <div className="two">
          <div className="field"><label htmlFor="b-r">Repeats</label><select id="b-r" value={rhythm} onChange={(e) => setRhythm(e.target.value)}>{known.map(([unit, every]) => <option key={`${unit}:${every}`} value={`${unit}:${every}`}>{showRhythm({ unit, every })}</option>)}</select></div>
          <Field label="Next due" type="date" value={start} onChange={(e) => setStart(e.target.value)} error={tried && !good ? 'Pick a date' : undefined} />
        </div>
        <div className="two">
          <div className="field"><label htmlFor="b-c">Category</label><select id="b-c" value={categoryId} aria-invalid={tried && !categoryId ? true : undefined} onChange={(e) => setCategory(e.target.value)}><option value="">Choose</option>{categoryId && !categories.some((c) => c.id === categoryId) && <option value={categoryId}>{category(categoryId).name}</option>}{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div className="field"><label htmlFor="b-m">Paid with</label><select id="b-m" value={method} onChange={(e) => setMethod(e.target.value as Method)}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        </div>
        {tried && !categoryId && <p className="error" role="alert">Pick a category</p>}
        {error && <p className="error" role="alert">{error.text}</p>}
        <div className="actions">
          {bill && <button type="button" className="danger" onClick={() => void stop()}>Stop reminding</button>}
          <button className="primary" disabled={busy}>{bill ? 'Save changes' : 'Add bill'}</button>
        </div>
      </form>
    </Sheet>
  );
}

export function BillsScreen({ edit }: { edit: (e: Editing) => void }) {
  const { bills, expenses, category, today } = useData();
  const { due, found } = useBills();
  const store = useStore();
  const toast = useToast();
  const [open, setOpen] = useState<Bill | Due | 'new' | null>(null);
  const monthly = due.reduce((n, b) => n + (b.amount * (b.unit === 'month' ? 1 : 365.25 / 12)) / b.every, 0);
  const off = bills.filter((b) => b.off);
  const accept = async (b: Bill) => { await change(store, [b]); toast(`${b.name} added to your bills`, () => void change(store, [b], true)); };
  const refuse = async (b: Bill) => { await change(store, [{ ...b, off: true }]); toast(`${b.name} won’t be suggested again`, () => void change(store, [{ ...b, off: true }], true)); };
  return (
    <>
      <div className="title"><h1>Bills</h1><button onClick={() => setOpen('new')}>Add a bill</button></div>
      {found.length > 0 && (
        <section className="panel">
          <h2>{found.length === 1 ? 'This looks like a regular payment' : 'These look like regular payments'}</h2>
          <p className="hint">Found in your expenses. Add the ones you want to be reminded about.</p>
          <ul className="found">{found.map((b) => (
            <li key={b.id}>
              <span><CategoryIcon category={category(b.categoryId)} /><span><b>{b.name}</b><small>{price(b)}, {showRhythm(b).toLowerCase()}</small></span></span>
              <span className="row"><button onClick={() => void refuse(b)} aria-label={`${b.name} is not a bill`}>Not a bill</button><button onClick={() => void accept(b)} aria-label={`Add ${b.name} to bills`}>Add</button></span>
            </li>
          ))}</ul>
        </section>
      )}
      {due.length > 0 ? (
        <section className="panel">
          <header><h2>Coming up</h2><span className="soft">About {formatMoney(Math.round(monthly / 100) * 100)} a month</span></header>
          <ul className="bills">{due.map((b) => {
            const now = changedAmount(b, expenses, today);
            return (
              <BillRow key={b.id} bill={b} edit={edit} open={() => setOpen(b)}>
                {now && <p className="changed">Last time you paid {formatMoney(now)}. <button onClick={() => { const { due: _d, late: _l, inDays: _i, ...plain } = b; void change(store, [{ ...plain, amount: now }]).then(() => toast(`${b.name} is now ${formatMoney(now)}`)); }}>Update the bill</button></p>}
              </BillRow>
            );
          })}</ul>
        </section>
      ) : found.length === 0 && <div className="empty"><h2>No bills yet</h2><p>Add rent, recharges and subscriptions once. SahiSpend keeps money aside for them and tells you when they’re due.</p><button className="primary" onClick={() => setOpen('new')}>Add a bill</button></div>}
      {due.length > 0 && (
        <section className="panel">
          <h2>Get an alert on your phone</h2>
          <p className="hint">SahiSpend shows bills when you open it. To be alerted when it’s closed, add them to your phone’s calendar: you’ll get an alert at 9 in the morning the day before. After changing a bill, add them again.</p>
          <div className="row"><button onClick={() => { download('sahispend-bills.ics', toCalendar(due, formatMoney), 'text/calendar'); toast('Open the file to add it to your calendar'); }}>Add to calendar</button></div>
        </section>
      )}
      {off.length > 0 && <details className="left"><summary>{off.length} not reminding</summary><ul className="plain">{off.map((b) => <li key={b.id}><span>{b.name}</span><span className="soft">{price(b)}</span><button aria-label={`Remind me about ${b.name}`} onClick={() => void change(store, [{ ...b, off: false }])}>Remind me</button></li>)}</ul></details>}
      <p><Link to="/budgets">Go to Budgets</Link></p>
      {open && <BillSheet bill={open === 'new' ? null : open} onClose={() => setOpen(null)} />}
    </>
  );
}

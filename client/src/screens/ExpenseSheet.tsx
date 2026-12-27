import { useMemo, useState } from 'react';
import { balances, counts, PAYS } from '../../../shared/accounts.ts';
import { addDays, isDay } from '../../../shared/dates.ts';
import { sameName } from '../../../shared/insight/learn.ts';
import { METHODS, type Expense, type Method, type Transfer } from '../../../shared/items.ts';
import { formatMoney, parseMoney, plainMoney } from '../../../shared/money.ts';
import { CategoryIcon } from '../category.tsx';
import { useData } from '../data.tsx';
import { useStore } from '../session.tsx';
import { change } from '../store.ts';
import { Field, Sheet, useToast, useWork } from '../ui.tsx';

/** An expense to change, a new one, or a new one with some of it filled in */
type Spending = Expense | 'new' | { start: Partial<Expense> };
/** The same, or money moving without being spent */
export type Editing = Spending | { move: Partial<Transfer> };

export function ExpenseSheet({ editing, onClose, onMove }: { editing: Spending; onClose: () => void; onMove: () => void }) {
  const expense = editing !== 'new' && 'kind' in editing ? editing : null;
  const start: Partial<Expense> = expense ?? (editing !== 'new' && 'start' in editing ? editing.start : {});
  const { today, categories, category, expenses, guess, accounts, account, transfers, usual } = useData();
  const store = useStore();
  const toast = useToast();
  const [amount, setAmount] = useState(start.amount ? plainMoney(start.amount) : '');
  const [picked, setPicked] = useState(start.categoryId ?? '');
  const [note, setNote] = useState(start.note ?? '');
  const [date, setDate] = useState(start.date ?? today);
  const [method, setMethod] = useState<Method>(start.method ?? expenses[0]?.method ?? 'upi');
  // Undefined until you choose; null means it isn't tracked
  const [chosen, setChosen] = useState<string | null | undefined>(expense ? (expense.accountId ?? null) : start.accountId);
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useWork();

  // The ones you use most come first; fixed while the form is open so nothing moves under a finger.
  const choices = useMemo(() => {
    const uses = new Map<string, number>();
    for (const e of expenses.slice(0, 200)) uses.set(e.categoryId, (uses.get(e.categoryId) ?? 0) + 1);
    const list = [...categories].sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0));
    if (expense && !list.some((c) => c.id === expense.categoryId)) list.unshift(category(expense.categoryId));
    return list;
  }, [categories.length > 0]);
  const paise = parseMoney(amount);
  // Your own choice always wins. Until you make one, the note suggests it.
  const suggested = useMemo(() => (picked || !note.trim() ? null : guess(note, paise).id), [picked, note, paise, guess]);
  const categoryId = picked || suggested || '';
  const found = chosen === undefined ? usual(method, note) : chosen;
  const from = found ? account(found) : undefined;
  const places = from && !accounts.some((a) => a.id === from.id) ? [from, ...accounts] : accounts;
  const noPlace = accounts.length > 0 && found === undefined;
  const goodDate = isDay(date) && date <= today && date >= '2000-01-01';

  const save = run(async () => {
    setTried(true);
    if (!paise || !categoryId || !goodDate || noPlace) return;
    const next: Expense = { kind: 'expense', id: expense?.id ?? crypto.randomUUID(), amount: paise, date, categoryId, note: note.trim(), method, at: expense?.at ?? Date.now(), ...(expense?.ref && { ref: expense.ref }), ...(found && { accountId: found }) };
    await change(store, [next]);
    // One correction can fix the rest, but only if you say so.
    const others = expense && expense.categoryId !== categoryId ? sameName(expenses, next) : [];
    if (others.length) toast(`${formatMoney(paise)} updated`, () => { void change(store, others.map((e) => ({ ...e, categoryId }))).then(() => toast(`${others.length} more moved to ${category(categoryId).name}`, () => void change(store, others))); }, `Move ${others.length} more “${note.trim().slice(0, 18)}”`);
    else {
      const left = from && balances([from], [next, ...expenses.filter((e) => e.id !== next.id)], transfers).get(from.id);
      toast(`${formatMoney(paise)} ${expense ? 'updated' : 'added'}${left !== undefined && counts(from!, next) ? `. ${from!.name}: ${formatMoney(Math.abs(left))} ${from!.type === 'credit' ? (left > 0 ? 'in credit' : 'owed') : left < 0 ? 'below zero' : 'left'}` : ''}`);
    }
    onClose();
  });
  const remove = run(async () => {
    await change(store, [expense!], true);
    toast(`${formatMoney(expense!.amount)} deleted`, () => void change(store, [expense!]));
    onClose();
  });

  return (
    <Sheet title={expense ? 'Edit expense' : 'Add expense'} onClose={onClose}>
      <form onSubmit={save} noValidate>
        {!expense && accounts.length > 0 && <p className="instead">Not spending? <button type="button" onClick={onMove}>Move money or add money in</button></p>}
        <div className="amount">
          <Field label="Amount in rupees" inputMode="decimal" autoComplete="off" data-focus="" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)}
            error={tried && !paise ? 'Enter an amount like 250 or 99.50' : undefined} />
        </div>
        <fieldset>
          <legend>Category</legend>
          <div className="chips">
            {choices.map((c) => <label key={c.id}><input type="radio" name="category" checked={categoryId === c.id} onChange={() => setPicked(c.id)} /><span><CategoryIcon category={c} />{c.name}</span></label>)}
          </div>
          {suggested && <p className="hint" role="status">{category(suggested).name} is suggested from the note. Tap another to change it.</p>}
          {!choices.length && <p className="hint">Your categories are still loading. They appear after the first sync.</p>}
          {tried && !categoryId && <p className="error" role="alert">Pick a category</p>}
        </fieldset>
        <Field label="Note (optional)" maxLength={300} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="when">
          <Field label="Date" type="date" max={today} min="2000-01-01" value={date} onChange={(e) => setDate(e.target.value)} error={tried && !goodDate ? 'Pick today or an earlier day' : undefined} />
          {date !== today ? <button type="button" onClick={() => setDate(today)}>Today</button> : <button type="button" onClick={() => setDate(addDays(today, -1))}>Yesterday</button>}
        </div>
        {accounts.length > 0 && (
          <fieldset>
            <legend>Paid from</legend>
            <div className="chips small">
              {places.map((a) => <label key={a.id}><input type="radio" name="account" checked={found === a.id} onChange={() => { setChosen(a.id); if (!PAYS[a.type].includes(method)) setMethod(PAYS[a.type][0]!); }} /><span>{a.name}</span></label>)}
              <label><input type="radio" name="account" checked={found === null} onChange={() => setChosen(null)} /><span>Not tracked</span></label>
            </div>
            {tried && noPlace && <p className="error" role="alert">Pick where it was paid from</p>}
            {from && goodDate && !counts(from, { date, at: expense?.at ?? Date.now() }) && <p className="hint">This was before you entered {from.name}’s balance, so the balance won’t change.</p>}
          </fieldset>
        )}
        <fieldset>
          <legend>Paid with</legend>
          <div className="chips small">{(Object.keys(METHODS) as Method[]).map((m) => <label key={m}><input type="radio" name="method" checked={method === m} onChange={() => { setMethod(m); if (from && !PAYS[from.type].includes(m)) setChosen(undefined); }} /><span>{METHODS[m]}</span></label>)}</div>
        </fieldset>
        {error && <p className="error" role="alert">{error.text}</p>}
        <div className="actions">
          {expense && <button type="button" className="danger" onClick={() => void remove()}>Delete</button>}
          <button className="primary" disabled={busy}>{expense ? 'Save changes' : 'Add expense'}</button>
        </div>
      </form>
    </Sheet>
  );
}

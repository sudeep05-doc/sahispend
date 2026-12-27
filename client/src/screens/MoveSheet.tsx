import { useState } from 'react';
import { counts } from '../../../shared/accounts.ts';
import { isDay } from '../../../shared/dates.ts';
import type { Transfer } from '../../../shared/items.ts';
import { formatMoney, parseMoney, plainMoney } from '../../../shared/money.ts';
import { useData } from '../data.tsx';
import { useStore } from '../session.tsx';
import { change } from '../store.ts';
import { Field, Sheet, useToast, useWork } from '../ui.tsx';

type Way = 'between' | 'in' | 'out';
const WAYS: [Way, string][] = [['between', 'Between accounts'], ['in', 'Money in'], ['out', 'Money out']];

/** Money that moves without being spent: a cash withdrawal, a card bill, a salary, an investment */
export function MoveSheet({ start, onClose }: { start: Partial<Transfer>; onClose: () => void }) {
  const { accounts, account, today, usual } = useData();
  const store = useStore();
  const toast = useToast();
  const old = start.id ? (start as Transfer) : null;
  const main = usual('upi') ?? accounts.find((a) => a.type === 'bank')?.id ?? '';
  const [way, setWay] = useState<Way>(start.from === null ? 'in' : start.to === null ? 'out' : accounts.length > 1 ? 'between' : 'in');
  const [amount, setAmount] = useState(start.amount ? plainMoney(start.amount) : '');
  const [from, setFrom] = useState(start.from ?? (start.to === main ? '' : main));
  const [to, setTo] = useState(start.to ?? (way === 'in' ? main : ''));
  const [date, setDate] = useState(start.date ?? today);
  const [note, setNote] = useState(start.note ?? '');
  const [tried, setTried] = useState(false);
  const { busy, error, run } = useWork();
  const paise = parseMoney(amount);
  const goodDate = isDay(date) && date <= today && date >= '2000-01-01';
  const ends = { from: way === 'in' ? null : from, to: way === 'out' ? null : to };
  const same = way === 'between' && from !== '' && from === to;
  const at = old?.at ?? Date.now();
  const early = [ends.from, ends.to].map((id) => (id ? account(id) : undefined)).filter((a) => a && goodDate && !counts(a, { date, at }));

  const save = run(async () => {
    setTried(true);
    if (!paise || !goodDate || ends.from === '' || ends.to === '' || same) return;
    const next: Transfer = { kind: 'transfer', id: old?.id ?? crypto.randomUUID(), amount: paise, date, ...ends, note: note.trim(), at, ...(old?.ref && { ref: old.ref }) };
    await change(store, [next]);
    const say = way === 'in' ? `${formatMoney(paise)} added to ${account(ends.to!)?.name}` : way === 'out' ? `${formatMoney(paise)} taken from ${account(ends.from!)?.name}` : `${formatMoney(paise)} moved to ${account(ends.to!)?.name}`;
    toast(say, old ? undefined : () => void change(store, [next], true));
    onClose();
  });
  const remove = run(async () => { await change(store, [old!], true); toast(`${formatMoney(old!.amount)} removed`, () => void change(store, [old!])); onClose(); });
  const pick = (label: string, id: string, value: string, set: (v: string) => void) => (
    <div className="field"><label htmlFor={id}>{label}</label>
      <select id={id} value={value} aria-invalid={tried && (!value || same) ? true : undefined} onChange={(e) => set(e.target.value)}>
        <option value="">Choose</option>
        {value && !accounts.some((a) => a.id === value) && <option value={value}>{account(value)?.name ?? 'Removed account'}</option>}
        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select></div>
  );
  return (
    <Sheet title={old ? 'Change this' : 'Move money'} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <fieldset><legend className="sr">What happened</legend><div className="chips small">{WAYS.map(([w, name]) => <label key={w}><input type="radio" name="way" checked={way === w} onChange={() => { setWay(w); if (w === 'in' && !to) setTo(main); }} /><span>{name}</span></label>)}</div></fieldset>
        <div className="amount"><Field label="Amount in rupees" inputMode="decimal" autoComplete="off" data-focus="" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} error={tried && !paise ? 'Enter an amount like 2000' : undefined} /></div>
        <div className={way === 'between' ? 'two' : ''}>
          {way !== 'in' && pick('From', 'mv-f', from, setFrom)}
          {way !== 'out' && pick(way === 'in' ? 'Into' : 'To', 'mv-t', to, setTo)}
        </div>
        {tried && (ends.from === '' || ends.to === '' || same) && <p className="error" role="alert">{same ? 'Pick two different accounts' : 'Pick an account'}</p>}
        <p className="hint">{way === 'between' ? 'For cash withdrawals, card bills and moving money between your own accounts. It isn’t counted as spending.' : way === 'in' ? 'For salary, pocket money or money someone returned. It raises your balance, not your budget.' : 'For money that isn’t spending, like savings or a loan to a friend.'}</p>
        <div className="two"><Field label="Date" type="date" max={today} min="2000-01-01" value={date} onChange={(e) => setDate(e.target.value)} error={tried && !goodDate ? 'Pick today or earlier' : undefined} /><Field label="Note (optional)" maxLength={300} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {early.length > 0 && <p className="notice">{early.map((a) => a!.name).join(' and ')} won’t change: this was before you entered {early.length === 1 ? 'its balance' : 'their balances'}.</p>}
        {error && <p className="error" role="alert">{error.text}</p>}
        <div className="actions">{old && <button type="button" className="danger" onClick={() => void remove()}>Delete</button>}<button className="primary" disabled={busy}>{old ? 'Save changes' : 'Save'}</button></div>
      </form>
    </Sheet>
  );
}

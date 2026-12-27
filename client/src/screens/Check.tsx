import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { counts, PAYS } from '../../../shared/accounts.ts';
import { limitFor, pace, sum } from '../../../shared/budget.ts';
import { daysInMonth, isDay, monthOf, showDay } from '../../../shared/dates.ts';
import { dueBy } from '../../../shared/insight/bills.ts';
import { METHODS, type Expense, type Method, type Transfer } from '../../../shared/items.ts';
import { formatMoney, parseMoney, plainMoney } from '../../../shared/money.ts';
import { useCapture, type Check } from '../capture.tsx';
import { useData } from '../data.tsx';
import { useStore } from '../session.tsx';
import { change } from '../store.ts';
import { useToast } from '../ui.tsx';

/** The strip of the photo that the amount was read from */
function Crop({ photo }: { photo: NonNullable<Check['photo']> }) {
  const [big, setBig] = useState(false);
  const [ratio, setRatio] = useState(1);
  const b = photo.box;
  if (big || !b) return <button className="photo" onClick={() => setBig(!big)} aria-label={big ? 'Show less of the photo' : 'Show the whole photo'}><img src={photo.url} alt="Your receipt" className={big ? 'whole' : 'peek'} /></button>;
  const pad = 0.012, x = Math.max(0, b.x0 - pad), y = Math.max(0, b.y0 - pad), w = Math.min(1, b.x1 + pad) - x, h = Math.min(1, b.y1 + pad) - y;
  return (
    <button className="photo" onClick={() => setBig(true)} aria-label="Show the whole photo">
      <span className="crop" style={{ aspectRatio: String((w / h) * ratio) }}><img src={photo.url} alt="The line of your receipt with the total" onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} style={{ width: `${100 / w}%`, left: `${(-x / w) * 100}%`, top: `${(-y / h) * 100}%` }} /></span>
    </button>
  );
}

/** Where money moved from, in place of a category, or to, in place of an account */
function End({ d, end, name, bad }: { d: Check; end: 'from' | 'to'; name: string; bad: boolean }) {
  const { accounts } = useData();
  const { ends, edit } = useCapture();
  const e = ends(d);
  return (
    <select className={end === 'from' ? 'cat' : 'how'} aria-label={`${end === 'from' ? 'From' : 'To'}, for ${name}`} aria-invalid={(bad && (e[end] === undefined || e.from === e.to)) || undefined} value={e[end] === undefined ? '?' : (e[end] ?? '')} onChange={(x) => edit(d.id, { [end]: x.target.value || null })}>
      {e[end] === undefined && <option value="?" disabled>{end === 'from' ? 'From?' : 'To?'}</option>}
      <option value="">{end === 'from' ? 'From outside' : 'To outside'}</option>
      {accounts.map((a) => <option key={a.id} value={a.id}>{end === 'from' ? 'From' : 'To'} {a.name}</option>)}
    </select>
  );
}

export function CheckScreen() {
  const { list, skipped, notes, twins, accountOf, ends, fillAccount, edit, setCategory, fillRest, clear } = useCapture();
  const { categories, category, today, expenses, budgets, bills, accounts, account } = useData();
  const store = useStore();
  const toast = useToast();
  const go = useNavigate();
  const [tried, setTried] = useState(false);

  const ticked = (d: Check) => d.tick ?? !(d.hold || twins.get(d.id)?.certain || (twins.has(d.id) && !d.fromText));
  const gaps = (d: Check) => ({ amount: parseMoney(d.typed) === null, category: d.move ? ends(d).from === undefined || ends(d).to === undefined || ends(d).from === ends(d).to : !d.categoryId, date: !isDay(d.date) || d.date > today || d.date < '2000-01-01' });
  const ticks = list.filter(ticked);
  const chosen = ticks.filter((d) => !d.move), moves = ticks.filter((d) => d.move);
  const unfinished = ticks.filter((d) => Object.values(gaps(d)).some(Boolean));
  const total = chosen.reduce((n, d) => n + (parseMoney(d.typed) ?? 0), 0);
  // What this month looks like once these are in, so the effect is visible before saying yes.
  const month = monthOf(today);
  // A bill that is being added now is no longer still to come.
  const adding = chosen.map((d): Expense => ({ kind: 'expense', id: d.id, amount: parseMoney(d.typed) ?? 0, date: d.date, categoryId: d.categoryId ?? '', note: d.note, method: d.method, at: 0 }));
  const reserved = sum(dueBy(bills, [...adding, ...expenses], today, `${month}-${daysInMonth(month)}`).map((b) => b.bill));
  const after = chosen.length ? pace(sum(expenses.filter((e) => monthOf(e.date) === month)) + chosen.reduce((n, d) => n + (monthOf(d.date) === month ? (parseMoney(d.typed) ?? 0) : 0), 0), limitFor(budgets, month, null), month, today, reserved) : null;
  const loose = accounts.length ? chosen.filter((d) => !accountOf(d) && d.accountId !== null) : [];
  const now = Date.now();
  const early = [...new Set(chosen.flatMap((d) => { const a = account(accountOf(d) ?? ''); return a && isDay(d.date) && !counts(a, { date: d.date, at: now }) ? [a.name] : []; }))];
  const noCategory = chosen.filter((d) => !d.categoryId).length;

  const add = async () => {
    if (unfinished.length) {
      setTried(true);
      document.getElementById(`row-${unfinished[0]!.id}`)?.scrollIntoView({ block: 'center' });
      return;
    }
    const at = Date.now();
    const items = chosen.map((d, i): Expense => ({ kind: 'expense', id: crypto.randomUUID(), amount: parseMoney(d.typed)!, date: d.date, categoryId: d.categoryId!, note: d.note.trim().slice(0, 300), method: d.method, at: at + chosen.length - i, ...(d.ref && { ref: d.ref }), ...(accountOf(d) && { accountId: accountOf(d)! }) }));
    const moved = moves.map((d, i): Transfer => ({ kind: 'transfer', id: crypto.randomUUID(), amount: parseMoney(d.typed)!, date: d.date, from: ends(d).from!, to: ends(d).to!, note: d.note.trim().slice(0, 300), at: at + i, ...(d.ref && { ref: d.ref }) }));
    await change(store, [...items, ...moved]);
    clear();
    const said = [items.length ? `${items.length} ${items.length === 1 ? 'expense' : 'expenses'} added, ${formatMoney(total)}` : '', moved.length ? `${moved.length} ${moved.length === 1 ? 'movement' : 'movements'} recorded` : ''].filter(Boolean).join('. ');
    toast(said, () => void change(store, [...items, ...moved], true));
    void go('/');
  };

  return (
    <>
      <div className="title"><h1>Check before adding</h1></div>
      {notes.map((n, i) => <p key={i} className={n.bad ? 'notice bad' : 'notice'}>{n.text}</p>)}
      {!list.length ? (
        <div className="empty"><h2>{skipped.length ? 'Nothing here to add' : 'Nothing to check'}</h2>{skipped.length > 0 && <p>No spending was found. The reasons are below.</p>}<Link to="/" onClick={clear}>Go to Home</Link></div>
      ) : <p className="hint">Nothing is saved until you press Add. Untick anything you don’t want.</p>}
      {noCategory > 1 && categories.length > 0 && (
        <p className="fill">{noCategory} have no category. <button onClick={() => fillRest((categories.find((c) => c.id === 'other') ?? categories[0]!).id)}>Put them all in {(categories.find((c) => c.id === 'other') ?? categories[0]!).name}</button></p>
      )}
      {loose.length > 0 && <p className="fill">{loose.length === 1 ? '1 isn’t linked to an account, so it won’t' : `${loose.length} aren’t linked to an account, so they won’t`} change a balance. {accounts.map((a) => <button key={a.id} onClick={() => fillAccount(a.id)}>Use {a.name}</button>)}</p>}
      {early.length > 0 && <p className="hint">Anything from before you entered {early.join(' and ')}’s balance is added without changing it.</p>}
      <ul className="checks">
        {list.map((d) => {
          const on = ticked(d);
          const gap = on && tried ? gaps(d) : { amount: false, category: false, date: false };
          const twin = twins.get(d.id);
          const name = d.note || 'this expense';
          const maybe = on && !d.categoryId ? (d.maybe ?? []).filter((id) => categories.some((c) => c.id === id)) : [];
          return (
            <li key={d.id} id={`row-${d.id}`} className={on ? '' : 'off'}>
              <input type="checkbox" checked={on} aria-label={`Add ${name}`} onChange={(e) => edit(d.id, { tick: e.target.checked })} />
              <input className="what" aria-label="Note" placeholder="What was it?" maxLength={300} value={d.note} onChange={(e) => edit(d.id, { note: e.target.value })} />
              <span className="sum"><i aria-hidden="true">₹</i><input aria-label={`Amount for ${name}`} inputMode="decimal" value={d.typed} aria-invalid={gap.amount || undefined} onChange={(e) => edit(d.id, { typed: e.target.value })} /></span>
              {d.move ? <End d={d} end="from" name={name} bad={gap.category} /> : <><select className="cat" aria-label={`Category for ${name}`} value={d.categoryId ?? ''} aria-invalid={gap.category || undefined} onChange={(e) => setCategory(d.id, e.target.value)}>
                <option value="">Category?</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></>}
              <input className="day" type="date" aria-label={`Date for ${name}`} max={today} value={d.date} aria-invalid={gap.date || undefined} onChange={(e) => edit(d.id, { date: e.target.value })} />
              {d.move ? <End d={d} end="to" name={name} bad={gap.category} /> : accounts.length > 0 ? (
                <select className="how" aria-label={`Account for ${name}`} value={accountOf(d) ?? ''} onChange={(e) => { const a = account(e.target.value); edit(d.id, { accountId: a?.id ?? null, ...(a && !PAYS[a.type].includes(d.method) && { method: PAYS[a.type][0]! }) }); }}><option value="">No account</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
              ) : <select className="how" aria-label={`Payment for ${name}`} value={d.method} onChange={(e) => edit(d.id, { method: e.target.value as Method })}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
              {(d.move || d.photo || d.hold || twin || d.doubts.length > 0 || d.maybeDate || maybe.length > 0) && (
                <div className="why">
                  {d.photo && <Crop photo={d.photo} />}
                  {twin && <p>{twin.text}</p>}
                  {d.move && <p className="moves">Money moving, not spending. <button onClick={() => edit(d.id, { move: undefined })}>It was spending</button></p>}
                  {d.hold && <p>{d.hold}</p>}
                  {d.doubts.map((t) => <p key={t}>{t}</p>)}
                  {(d.maybeAmounts?.length || d.maybeDate || maybe.length > 0) && (
                    <div className="row">
                      {d.maybeAmounts?.map((a) => <button key={a} onClick={() => edit(d.id, { typed: plainMoney(a), maybeAmounts: d.maybeAmounts!.map((x) => (x === a ? (parseMoney(d.typed) ?? x) : x)) })}>Use {formatMoney(a)}</button>)}
                      {maybe.map((id) => <button key={id} aria-label={`Put ${name} in ${category(id).name}`} onClick={() => setCategory(d.id, id)}>{category(id).name}?</button>)}
                      {d.maybeDate && <button onClick={() => edit(d.id, { date: d.maybeDate!, maybeDate: undefined })}>Also {showDay(d.maybeDate, { day: 'numeric', month: 'short' })}?</button>}
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {skipped.length > 0 && (
        <details className="left" open={!list.length || undefined}><summary>{skipped.length} left out, and why</summary>
          <ul>{skipped.map((s, i) => <li key={i}><b>{s.reason}</b><span>{s.text.slice(0, 220)}</span></li>)}</ul>
        </details>
      )}
      {list.length > 0 && (
        <div className="bar">
          {tried && unfinished.length > 0 && <p className="error" role="alert">{unfinished.length} still {unfinished.length === 1 ? 'needs' : 'need'} an amount, category{moves.length > 0 && ', account'} or date</p>}
          {after && !(tried && unfinished.length) && <p className="after">{after.left < 0 ? `This month will be ${formatMoney(-after.left)} over budget` : `Leaves ${formatMoney(after.left)} this month, ${formatMoney(after.perDay)} a day`}</p>}
          <button onClick={() => { clear(); void go('/'); }}>Discard</button>
          <button className="primary" disabled={!ticks.length} onClick={() => void add()}>{moves.length ? `Add ${ticks.length}` : chosen.length ? `Add ${chosen.length}, ${formatMoney(total)}` : 'Nothing ticked'}</button>
        </div>
      )}
    </>
  );
}

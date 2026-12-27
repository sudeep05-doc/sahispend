import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { byCategory, limitFor, sum } from '../../../shared/budget.ts';
import { monthOf, showMonth } from '../../../shared/dates.ts';
import { headingOver, roughly } from '../../../shared/insight/forecast.ts';
import { budgetId } from '../../../shared/items.ts';
import { formatMoney, parseMoney, plainMoney } from '../../../shared/money.ts';
import { CategoryIcon, tint } from '../category.tsx';
import { useData } from '../data.tsx';
import { useStore } from '../session.tsx';
import { change } from '../store.ts';
import { Field, Meter, MonthPicker, Sheet, useMonth, useToast, useWork } from '../ui.tsx';

function BudgetSheet({ id, name, month, limit, onClose }: { id: string | null; name: string; month: string; limit: number | null; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [text, setText] = useState(limit ? plainMoney(limit) : '');
  const { busy, error, setError, run } = useWork();
  const put = (amount: number) => change(store, [{ kind: 'budget', id: budgetId(id, month), amount, categoryId: id, from: month }]);
  const save = run(async () => {
    const amount = parseMoney(text);
    if (!amount) return setError({ text: 'Enter an amount like 5000' });
    await put(amount);
    toast(`${name} budget is ${formatMoney(amount)} a month`);
    onClose();
  });
  return (
    <Sheet title={`${name} budget`} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <div className="amount"><Field label="Rupees a month" inputMode="decimal" autoComplete="off" data-focus="" placeholder="0" value={text} onChange={(e) => setText(e.target.value)} error={error?.text} /></div>
        <p className="hint">Applies from {showMonth(month)} onwards. Earlier months keep the budget they had.</p>
        <div className="actions">
          {limit && <button type="button" className="danger" onClick={() => void run(async () => { await put(0); toast(`${name} budget removed from ${showMonth(month)}`); onClose(); })()}>Remove</button>}
          <button className="primary" disabled={busy}>Save budget</button>
        </div>
      </form>
    </Sheet>
  );
}

export function BudgetsScreen() {
  const { expenses, budgets, bills, categories, today } = useData();
  const [month, setMonth] = useMonth();
  const [open, setOpen] = useState<{ id: string | null; name: string } | null>(null);
  const list = useMemo(() => expenses.filter((e) => monthOf(e.date) === month), [expenses, month]);
  const spent = byCategory(list);
  const total = sum(list);
  const limit = limitFor(budgets, month, null);
  const rows = categories.map((c) => ({ ...c, spent: spent.get(c.id) ?? 0, limit: limitFor(budgets, month, c.id) }));
  const set = rows.filter((r) => r.limit).sort((a, b) => b.spent / b.limit! - a.spent / a.limit!);
  const unset = rows.filter((r) => !r.limit).sort((a, b) => b.spent - a.spent);
  const over = useMemo(() => new Map(month === monthOf(today) ? headingOver(expenses, bills.filter((b) => !b.off), today, set.map((r) => ({ id: r.id, limit: r.limit! }))).map((h) => [h.id, h.likely]) : []), [expenses, bills, budgets, categories, month, today]);
  const planned = set.reduce((n, r) => n + r.limit!, 0);
  const state = (s: number, l: number) => (s > l ? <span className="bad">{formatMoney(s - l)} over</span> : <span>{formatMoney(l - s)} left</span>);

  return (
    <>
      <div className="title"><h1>Budgets</h1><MonthPicker month={month} onChange={setMonth} /></div>
      <section className="panel whole">
        <header><h2>Whole month</h2><button onClick={() => setOpen({ id: null, name: 'Monthly' })}>{limit ? 'Change' : 'Set budget'}</button></header>
        {limit ? <><p className="big">{formatMoney(total)} <small>of {formatMoney(limit)}</small></p><Meter value={total} max={limit} label="Monthly budget used" /><p className="hint">{state(total, limit)}{planned > limit && <>. Your category budgets add up to {formatMoney(planned)}, more than the month allows</>}.</p></>
          : <p className="hint">{formatMoney(total)} spent. Set a limit for everything together, and Home shows what’s left each day.</p>}
      </section>
      <Link className="panel to" to="/bills"><b>Bills</b><span className="soft">{bills.some((b) => !b.off) ? `${bills.filter((b) => !b.off).length} with reminders` : 'Rent, recharges and subscriptions'}</span></Link>
      {set.length > 0 && (
        <section className="panel">
          <h2>By category</h2>
          <ul className="budget-rows">{set.map((r) => (
            <li key={r.id} style={tint(r.id)}><button onClick={() => setOpen(r)}>
              <p><span><CategoryIcon category={r} />{r.name}</span><b>{formatMoney(r.spent)} <small>of {formatMoney(r.limit!)}</small></b></p>
              <Meter value={r.spent} max={r.limit!} label={`${r.name} budget used`} /><small>{state(r.spent, r.limit!)}{over.has(r.id) && <span className="bad">, heading for about {formatMoney(roughly(over.get(r.id)!))}</span>}</small><span className="sr">Change this budget</span>
            </button></li>
          ))}</ul>
        </section>
      )}
      {unset.length > 0 && (
        <section className="panel">
          <h2>No limit set</h2>
          <ul className="plain">{unset.map((r) => <li key={r.id}><span><CategoryIcon category={r} />{r.name}</span><span className="soft">{r.spent > 0 && `${formatMoney(r.spent)} spent`}</span><button onClick={() => setOpen(r)} aria-label={`Set ${r.name} budget`}>Set</button></li>)}</ul>
        </section>
      )}
      {open && <BudgetSheet {...open} month={month} limit={limitFor(budgets, month, open.id)} onClose={() => setOpen(null)} />}
      {month < monthOf(today) && <p className="hint">You’re looking at an earlier month. Changes here also carry forward until a later budget replaces them.</p>}
    </>
  );
}

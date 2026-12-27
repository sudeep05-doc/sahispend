import { useDeferredValue, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { sum } from '../../../shared/budget.ts';
import { monthOf, showMonth } from '../../../shared/dates.ts';
import { METHODS } from '../../../shared/items.ts';
import { formatMoney, parseMoney } from '../../../shared/money.ts';
import { useData } from '../data.tsx';
import { Icon, MonthPicker, useMonth } from '../ui.tsx';
import type { Editing } from './ExpenseSheet.tsx';
import { dayName, Rows } from './Rows.tsx';

const STEP = 150;
export function ExpensesScreen({ edit }: { edit: (e: Editing) => void }) {
  const { expenses, categories, category, today } = useData();
  const [month, setMonth] = useMonth();
  const [everything, setEverything] = useState(false);
  const [text, setText] = useState('');
  // In the address, so a ring on Home can open its own expenses
  const [params, setParams] = useSearchParams();
  const cat = params.get('c') ?? '';
  const setCat = (id: string) => setParams((p) => { if (id) p.set('c', id); else p.delete('c'); return p; }, { replace: true });
  const [method, setMethod] = useState('');
  const [shown, setShown] = useState(STEP);
  const query = useDeferredValue(text.trim().toLowerCase());

  const list = useMemo(() => {
    const amount = parseMoney(query);
    return expenses.filter((e) => (everything || monthOf(e.date) === month) && (!cat || e.categoryId === cat) && (!method || e.method === method)
      && (!query || e.note.toLowerCase().includes(query) || category(e.categoryId).name.toLowerCase().includes(query) || e.amount === amount));
  }, [expenses, month, everything, cat, method, query, category]);
  const days = useMemo(() => Map.groupBy(list.slice(0, shown), (e) => e.date), [list, shown]);
  const dayTotals = useMemo(() => { const t = new Map<string, number>(); for (const e of list) t.set(e.date, (t.get(e.date) ?? 0) + e.amount); return t; }, [list]);
  const filtered = Boolean(query || cat || method);

  return (
    <>
      <div className="title"><h1>Expenses</h1>{!everything && <MonthPicker month={month} onChange={setMonth} />}</div>
      <div className="filters">
        <label className="search"><Icon name="search" /><span className="sr">Search notes, categories or an exact amount</span><input type="search" placeholder="Search notes or an amount" value={text} onChange={(e) => setText(e.target.value)} /></label>
        <select aria-label="Period" value={everything ? 'all' : 'month'} onChange={(e) => setEverything(e.target.value === 'all')}><option value="month">One month</option><option value="all">All time</option></select>
        <select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Category</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Paid with" value={method} onChange={(e) => setMethod(e.target.value)}><option value="">Payment</option>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      <p className="count" role="status"><b>{formatMoney(sum(list))}</b> across {list.length} {list.length === 1 ? 'expense' : 'expenses'}{everything ? '' : ` in ${showMonth(month)}`}</p>
      {list.length === 0 ? (
        <div className="empty"><h2>{filtered ? 'No matches' : 'Nothing here yet'}</h2>
          {filtered ? <button onClick={() => { setText(''); setCat(''); setMethod(''); }}>Clear filters</button> : <button className="primary" onClick={() => edit('new')}>Add expense</button>}
        </div>
      ) : [...days].map(([day, items]) => (
        <section className="day" key={day}><header><h2>{dayName(day, today)}</h2><span>{formatMoney(dayTotals.get(day)!)}</span></header><Rows list={items} edit={edit} /></section>
      ))}
      {list.length > shown && <button className="more" onClick={() => setShown(shown + STEP)}>Show {Math.min(STEP, list.length - shown)} more</button>}
    </>
  );
}

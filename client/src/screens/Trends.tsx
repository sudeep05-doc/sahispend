import { useMemo } from 'react';
import { byCategory, limitFor, runningTotal, sum } from '../../../shared/budget.ts';
import { addMonths, daysInMonth, monthOf, showMonth } from '../../../shared/dates.ts';
import { forecast, roughly } from '../../../shared/insight/forecast.ts';
import { formatMoney } from '../../../shared/money.ts';
import { DayStrip, MonthColumns, PaceChart } from '../charts.tsx';
import { tint } from '../category.tsx';
import { useData } from '../data.tsx';
import { MonthPicker, useMonth } from '../ui.tsx';

export function TrendsScreen() {
  const { expenses, budgets, bills, category, today } = useData();
  const [month, setMonth] = useMonth();
  const before = addMonths(month, -1);
  const current = month === monthOf(today);
  const months = useMemo(() => Map.groupBy(expenses, (e) => monthOf(e.date)), [expenses]);
  const ahead = useMemo(() => (current ? forecast(expenses, bills.filter((b) => !b.off), today) : null), [current, expenses, bills, today]);
  const now = months.get(month) ?? [];
  const last = months.get(before) ?? [];
  // Part of a month is only ever compared with the same part of the one before.
  const day = current ? Number(today.slice(8)) : 31;
  const fair = last.filter((e) => Number(e.date.slice(8)) <= day);
  const [a, b] = [sum(now), sum(fair)];
  const [cats, lastCats] = [byCategory(now), byCategory(fair)];
  const rows = [...new Set([...cats.keys(), ...lastCats.keys()])].map((id) => ({ id, now: cats.get(id) ?? 0, last: lastCats.get(id) ?? 0 })).sort((x, y) => y.now - x.now || y.last - x.last);
  const max = Math.max(1, ...rows.map((r) => r.now));
  const partial = current && day < daysInMonth(before);
  const old = showMonth(before).split(' ')[0]!;
  const against = partial ? `at this point in ${old}` : `in ${old}`;
  const six = Array.from({ length: 6 }, (_, i) => addMonths(month, i - 5)).map((m) => ({ month: m, total: sum(months.get(m) ?? []) }));
  const diff = (n: number) => (n === 0 ? 'Same' : `${formatMoney(Math.abs(n))} ${n > 0 ? 'more' : 'less'}`);

  return (
    <>
      <div className="title"><h1>Trends</h1><MonthPicker month={month} onChange={setMonth} /></div>
      {!now.length && !last.length ? <div className="empty"><h2>Not enough to compare yet</h2><p>Trends appear once {showMonth(month)} or the month before has expenses.</p></div> : (
        <>
          <section className="panel">
            <h2>{last.length === 0 ? `${formatMoney(a)} spent in ${showMonth(month)}` : a === b ? `The same as ${against}` : `${formatMoney(Math.abs(a - b))} ${a > b ? 'more' : 'less'} than ${against}`}</h2>
            {ahead && <p className="hint">Heading for about {formatMoney(roughly(ahead.likely))} by the end of the month, most likely between {formatMoney(Math.max(ahead.spent, roughly(ahead.low)))} and {formatMoney(roughly(ahead.high))}. This goes by your last {ahead.basis} days{ahead.due.length > 0 && ` and ${ahead.due.length === 1 ? 'a bill' : `${ahead.due.length} bills`} still due`}.</p>}
            <PaceChart ahead={ahead} now={runningTotal(now, month, today)} last={last.length ? runningTotal(last, before, today) : []} month={month} before={before} limit={limitFor(budgets, month, null)} />
          </section>
          {now.length > 0 && <section className="panel"><h2>Day by day</h2><DayStrip expenses={now} month={month} today={today} /></section>}
          <section className="panel">
            <h2>Six months</h2>
            <MonthColumns data={six} selected={month} partial={current ? month : ''} onPick={setMonth} />
          </section>
          <section className="panel">
            <h2>Categories</h2>
            <table className="compare">
              <thead><tr><th scope="col">Category</th><th scope="col" className="n">{showMonth(month).split(' ')[0]}</th><th scope="col" className="n">{partial ? `Same days in ${old}` : `Than ${old}`}</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.id}><th scope="row"><span>{category(r.id).name}</span><i style={{ ...tint(r.id), width: `${(r.now / max) * 100}%` }} /></th><td className="n">{formatMoney(r.now)}</td><td className="n soft">{last.length ? diff(r.now - r.last) : 'Nothing to compare'}</td></tr>)}</tbody>
            </table>
          </section>
        </>
      )}
    </>
  );
}

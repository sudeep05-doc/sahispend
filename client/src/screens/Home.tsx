import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { byCategory, limitFor, pace, sum } from '../../../shared/budget.ts';
import { monthOf, showMonth } from '../../../shared/dates.ts';
import type { Expense } from '../../../shared/items.ts';
import { formatMoney } from '../../../shared/money.ts';
import { DayStrip } from '../charts.tsx';
import { useData } from '../data.tsx';
import { useSession } from '../session.tsx';
import { Meter, MonthPicker, useMonth } from '../ui.tsx';
import { QuickAdd } from './QuickAdd.tsx';
import { Rows } from './Rows.tsx';

export function HomeScreen({ edit }: { edit: (e: Expense | 'new') => void }) {
  const { expenses, budgets, category, today } = useData();
  const { sync } = useSession();
  const [month, setMonth] = useMonth();
  const list = useMemo(() => expenses.filter((e) => monthOf(e.date) === month), [expenses, month]);
  const spent = sum(list);
  const p = pace(spent, limitFor(budgets, month, null), month, today);
  const top = [...byCategory(list)].slice(0, 5);
  const current = month === monthOf(today);
  const q = current ? '' : `?m=${month}`;

  return (
    <>
      <div className="title"><h1>{current ? 'This month' : showMonth(month)}</h1><MonthPicker month={month} onChange={setMonth} /></div>
      <section className="hero" aria-label="Month summary">
        <div>
          <p className="big">{formatMoney(p ? Math.abs(p.left) : spent)}</p>
          <p className="lead">
            {!p ? `spent ${current ? 'so far' : `in ${showMonth(month)}`}` : p.left < 0 ? 'over your budget' : current ? 'left to spend' : 'left at the end of the month'}
          </p>
          {p ? (
            <p className="sub">{current && p.left > 0 && <><b>{formatMoney(p.perDay)} a day</b> for {p.daysLeft} {p.daysLeft === 1 ? 'day' : 'days'}, including today. </>}Spent {formatMoney(spent)} of {formatMoney(p.limit)}.</p>
          ) : <p className="sub"><Link to={`/budgets${q}`}>Set a monthly budget</Link> to see what’s left each day.</p>}
        </div>
        <DayStrip expenses={list} month={month} today={today} />
      </section>
      <QuickAdd />

      {list.length === 0 ? (
        <div className="empty">
          <h2>{expenses.length ? `Nothing recorded in ${showMonth(month)}` : sync.at ? 'Add your first expense' : 'Looking for your expenses'}</h2>
          <p>{expenses.length || sync.at ? 'It’s saved on this device straight away, even without a connection.' : 'If you’ve used SahiSpend before, they’ll appear here once the server answers, which can take a minute. You can add new ones now.'}</p>
          <button className="primary" onClick={() => edit('new')}>Add expense</button>
        </div>
      ) : (
        <div className="columns">
          <section>
            <header><h2>Latest</h2><Link to={`/expenses${q}`}>See all {list.length}</Link></header>
            <Rows list={list.slice(0, 6)} edit={edit} showDate />
          </section>
          <section>
            <header><h2>Where it went</h2><Link to={`/trends${q}`}>See trends</Link></header>
            <ul className="tops">
              {top.map(([id, total]) => {
                const limit = limitFor(budgets, month, id);
                const c = category(id);
                return (
                  <li key={id}>
                    <p><span><i aria-hidden="true">{c.icon}</i>{c.name}</span><b>{formatMoney(total)}</b></p>
                    {limit && <><Meter value={total} max={limit} label={`${c.name} budget used`} /><small className={total > limit ? 'bad' : ''}>{total > limit ? `${formatMoney(total - limit)} over its ${formatMoney(limit)} budget` : `${formatMoney(limit - total)} left of ${formatMoney(limit)}`}</small></>}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </>
  );
}

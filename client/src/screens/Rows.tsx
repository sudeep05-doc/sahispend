import { addDays, showDay } from '../../../shared/dates.ts';
import { METHODS, type Expense } from '../../../shared/items.ts';
import { formatMoney } from '../../../shared/money.ts';
import { CategoryIcon } from '../category.tsx';
import { useData } from '../data.tsx';

export function dayName(day: string, today: string) {
  return day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : showDay(day, { weekday: 'short', day: 'numeric', month: 'short', ...(day.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) });
}

export function Rows({ list, edit, showDate }: { list: Expense[]; edit: (e: Expense) => void; showDate?: boolean }) {
  const { category, account, pending, today } = useData();
  return (
    <ul className="rows">
      {list.map((e) => {
        const c = category(e.categoryId);
        return (
          <li key={e.id}>
            <button onClick={() => edit(e)}>
              <CategoryIcon category={c} />
              <span><b>{e.note || c.name}</b><small>{[e.note && c.name, (e.accountId && account(e.accountId)?.name) || METHODS[e.method], showDate && dayName(e.date, today)].filter(Boolean).join(', ')}{pending.has(e.id) && <em>Not synced yet</em>}</small></span>
              <strong>{formatMoney(e.amount)}</strong>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { daysInMonth, monthOf, showDay, showMonth } from '../../shared/dates.ts';
import type { Expense } from '../../shared/items.ts';
import { formatMoney, shortMoney } from '../../shared/money.ts';

function useWidth(start = 600) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(start);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e!.contentRect.width))));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}
/** Round axis steps in rupees, given paise */
function ticks(max: number): number[] {
  const raw = Math.max(max, 100_00) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw)!;
  return Array.from({ length: Math.ceil(Math.max(max, 100_00) / step) + 1 }, (_, i) => i * step);
}

/** One bar for each day of the month, on the summary panel */
export function DayStrip({ expenses, month, today }: { expenses: Expense[]; month: string; today: string }) {
  const [ref, w] = useWidth(420);
  const [at, setAt] = useState<number | null>(null);
  const n = daysInMonth(month);
  const totals = Array<number>(n).fill(0);
  for (const e of expenses) totals[Number(e.date.slice(8)) - 1]! += e.amount;
  // Rent would flatten every other day, so a bar far above the usual is cut short, with a visible break.
  const usual = totals.filter(Boolean).sort((a, b) => a - b);
  const most = Math.max(1, ...totals);
  const cap = (usual[Math.floor(usual.length * 0.8)] ?? 1) * 2;
  const max = most > cap * 1.5 ? cap * 1.25 : most;
  const now = monthOf(today) === month ? Number(today.slice(8)) - 1 : n - 1;
  const H = 84, slot = w / n, bar = Math.min(12, slot - 2);
  const day = (i: number) => showDay(`${month}-${String(i + 1).padStart(2, '0')}`, { day: 'numeric', month: 'short' });
  const top = totals.indexOf(Math.max(...totals));
  const pick = at ?? top;
  return (
    <div className="strip" ref={ref} onPointerMove={(e: PointerEvent<HTMLDivElement>) => setAt(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / slot))))} onPointerLeave={() => setAt(null)}>
      <svg width={w} height={H} role="img" aria-label={expenses.length ? `Spending by day. The most was ${formatMoney(totals[top]!)} on ${day(top)}.` : 'No spending on any day yet.'}>
        {totals.map((t, i) => {
          const h = t ? Math.max(4, Math.min(1, t / max) * (H - 6)) : 3;
          const cut = t > max;
          const x = i * slot + (slot - bar) / 2;
          const look = i > now ? 'later' : i === pick && t ? 'on' : t ? '' : 'none';
          return cut ? <g key={i} className={look}><rect x={x} y={2} width={bar} height={10} rx={3} /><rect x={x} y={16} width={bar} height={H - 16} rx={2} /></g>
            : <rect key={i} x={x} y={H - h} width={bar} height={h} rx={Math.min(3, h / 2)} className={look} />;
        })}
      </svg>
      <p aria-hidden="true">{at !== null ? `${day(at)}: ${at > now ? 'still to come' : formatMoney(totals[at]!)}` : expenses.length ? `Most on ${day(top)}: ${formatMoney(totals[top]!)}` : 'Each day of the month appears here'}</p>
    </div>
  );
}

export function PaceChart({ now, last, month, before, limit, ahead }: { ahead: { low: number; likely: number; high: number } | null; now: number[]; last: number[]; month: string; before: string; limit: number | null }) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const days = Math.max(daysInMonth(month), last.length);
  const H = 250, L = 52, R = 14, T = 12, B = 26;
  const scale = ticks(Math.max(now.at(-1) ?? 0, last.at(-1) ?? 0, limit ?? 0, ahead?.high ?? 0));
  const max = scale.at(-1)!;
  const x = (i: number) => L + (i / (days - 1)) * (w - L - R);
  const y = (v: number) => H - B - (v / max) * (H - T - B);
  const line = (d: number[]) => d.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const end = daysInMonth(month) - 1, from = now.length - 1;
  const [name, lastName] = [showMonth(month), showMonth(before)];
  return (
    <div className="chart" ref={ref}>
      <ul className="legend"><li className="a">{name}</li>{last.length > 0 && <li className="b">{lastName}</li>}{limit && <li className="c">Budget, {formatMoney(limit)}</li>}{ahead && from < end && <li className="d">Likely range</li>}</ul>
      <div className="plot" onPointerMove={(e) => { const i = Math.round(((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / (w - L - R)) * (days - 1)); setAt(Math.max(0, Math.min(days - 1, i))); }} onPointerLeave={() => setAt(null)}>
        <svg width={w} height={H} role="img" aria-label={`Running total by day. ${name}: ${formatMoney(now.at(-1) ?? 0)}.${last.length ? ` ${lastName}: ${formatMoney(last.at(-1)!)}.` : ''}`}>
          {scale.map((v) => <g key={v}><line x1={L} x2={w - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v ? shortMoney(v) : '0'}</text></g>)}
          {[1, 8, 15, 22, 29].filter((d) => d <= days).map((d) => <text key={d} x={x(d - 1)} y={H - 6} textAnchor="middle">{d}</text>)}
          {limit && <line x1={L} x2={w - R} y1={y(limit)} y2={y(limit)} className="limit" />}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} className="cross" />}
          {ahead && from >= 0 && from < end && <><path className="range" d={`M${x(from)} ${y(now[from]!)}L${x(end)} ${y(ahead.high)}L${x(end)} ${y(ahead.low)}Z`} /><path className="line ahead" d={`M${x(from)} ${y(now[from]!)}L${x(end)} ${y(ahead.likely)}`} /></>}
          <path d={line(last)} className="line last" /><path d={line(now)} className="line now" />
          {now.length > 0 && <circle cx={x(now.length - 1)} cy={y(now.at(-1)!)} r="5" className="dot" />}
          {at !== null && last[at] !== undefined && <circle cx={x(at)} cy={y(last[at])} r="4" className="dot last" />}
          {at !== null && now[at] !== undefined && <circle cx={x(at)} cy={y(now[at])} r="4" className="dot" />}
        </svg>
        {at !== null && <div className="tip" style={x(at) > w / 2 ? { right: w - x(at) + 10 } : { left: x(at) + 10 }}><b>By day {at + 1}</b>{now[at] !== undefined && <span>{showMonth(month, 'short')} {formatMoney(now[at])}</span>}{last[at] !== undefined && <span>{showMonth(before, 'short')} {formatMoney(last[at])}</span>}</div>}
      </div>
      <details><summary>Show as a table</summary><div className="scroll" tabIndex={0} role="region" aria-label="Running totals"><table><thead><tr><th scope="col">Day</th><th scope="col" className="n">{name}</th>{last.length > 0 && <th scope="col" className="n">{lastName}</th>}</tr></thead>
        <tbody>{Array.from({ length: days }, (_, i) => <tr key={i}><th scope="row">{i + 1}</th><td className="n">{now[i] === undefined ? '' : formatMoney(now[i])}</td>{last.length > 0 && <td className="n">{last[i] === undefined ? '' : formatMoney(last[i])}</td>}</tr>)}</tbody></table></div></details>
    </div>
  );
}

/** Real buttons, so each month can be tapped or reached with a keyboard. Every bar carries its amount. */
export function MonthColumns({ data, selected, partial, onPick }: { data: { month: string; total: number }[]; selected: string; partial: string; onPick: (m: string) => void }) {
  const max = Math.max(1, ...data.map((d) => d.total));
  return (
    <ol className="cols">
      {data.map((d) => (
        <li key={d.month}><button onClick={() => onPick(d.month)} aria-current={d.month === selected ? 'true' : undefined}>
          <b>{d.total ? shortMoney(d.total) : '₹0'}</b><i style={{ height: `${Math.max(2, (d.total / max) * 130)}px` }} /><span>{showMonth(d.month, 'short')}</span><small>{d.month === partial ? 'so far' : d.month.slice(0, 4)}</small>
        </button></li>
      ))}
    </ol>
  );
}

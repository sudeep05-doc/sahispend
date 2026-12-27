import { addDays, showDay } from '../dates.ts';
import type { Expense } from '../items.ts';
import { formatMoney } from '../money.ts';
import type { Draft } from './draft.ts';

export interface Twin { certain: boolean; text: string }
/** Finds drafts that are already in your expenses, or repeated in the same batch. */
export function findTwins(drafts: Draft[], expenses: Expense[], typed: boolean): Map<string, Twin> {
  const byRef = new Map(expenses.filter((e) => e.ref).map((e) => [e.ref!, e]));
  const byAmount = Map.groupBy(expenses, (e) => e.amount);
  const used = new Set<string>();
  const refs = new Set<string>();
  const twins = new Map<string, Twin>();
  const say = (e: Expense) => `${formatMoney(e.amount)}${e.note ? ` for ${e.note}` : ''} on ${showDay(e.date, { day: 'numeric', month: 'short' })}`;
  for (const d of drafts) {
    const same = d.ref ? byRef.get(d.ref) : undefined;
    if (same) { twins.set(d.id, { certain: true, text: `Already added: ${say(same)}` }); used.add(same.id); continue; }
    if (d.ref && refs.has(d.ref)) { twins.set(d.id, { certain: true, text: 'The same payment appears twice here' }); continue; }
    if (d.ref) refs.add(d.ref);
    if (d.amount === null) continue;
    // One expense can only explain one draft, so two ₹20 chais on a day aren't both blamed on one entry.
    // Two different bank references are two different payments, whatever the amount.
    const bank = (r?: string) => Boolean(r && !r.startsWith('s:'));
    const near = byAmount.get(d.amount)?.find((e) => !used.has(e.id) && !(bank(d.ref) && bank(e.ref)) && (typed ? e.date === d.date && e.note.toLowerCase() === d.note.toLowerCase() : e.date >= addDays(d.date, -1) && e.date <= addDays(d.date, 1)));
    if (near) { used.add(near.id); twins.set(d.id, { certain: false, text: `You may have added this already: ${say(near)}` }); }
  }
  return twins;
}

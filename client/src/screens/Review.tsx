import { Link } from 'react-router-dom';
import { showDay, showMonth } from '../../../shared/dates.ts';
import { showRhythm } from '../../../shared/insight/bills.ts';
import { ACCOUNT_TYPES } from '../../../shared/accounts.ts';
import { METHODS, type Item } from '../../../shared/items.ts';
import { formatMoney } from '../../../shared/money.ts';
import { useData } from '../data.tsx';
import { useStore } from '../session.tsx';
import { discard, resolve } from '../store.ts';

export function ReviewScreen() {
  const { pending, category, account } = useData();
  const place = (id: string | null) => (id ? (account(id)?.name ?? 'Removed account') : 'Outside your accounts');
  const store = useStore();
  const list = [...pending.values()].filter((p) => p.state !== 'waiting');
  const lines = (i: Item, deleted: boolean): [string, string][] => {
    if (deleted) return [['', 'Deleted']];
    if (i.kind === 'category') return [['Name', `${i.icon} ${i.name}`]];
    if (i.kind === 'budget') return [['Budget', i.amount ? `${formatMoney(i.amount)} a month` : 'Removed'], ['For', i.categoryId ? category(i.categoryId).name : 'Whole month'], ['From', showMonth(i.from)]];
    if (i.kind === 'bill') return [['Bill', i.name], ['Amount', `${i.varies ? 'About ' : ''}${formatMoney(i.amount)}`], ['Repeats', showRhythm(i)], ['Counted from', showDay(i.start, { day: 'numeric', month: 'short', year: 'numeric' })], ['Category', category(i.categoryId).name], ['Paid with', METHODS[i.method]], ['Reminders', i.off ? 'Off' : 'On']];
    if (i.kind === 'account') return [['Account', i.name], ['Kind', ACCOUNT_TYPES[i.type]], [i.start < 0 ? 'Owed' : 'Balance', formatMoney(Math.abs(i.start))], ['Counted from', showDay(i.from, { day: 'numeric', month: 'short', year: 'numeric' })], ['Limit', i.limit ? formatMoney(i.limit) : 'None'], ['Ends in', i.digits.join(', ') || 'Not given']];
    if (i.kind === 'transfer') return [['Moved', formatMoney(i.amount)], ['From', place(i.from)], ['To', place(i.to)], ['Note', i.note || 'None'], ['Date', showDay(i.date, { day: 'numeric', month: 'short', year: 'numeric' })]];
    return [['Amount', formatMoney(i.amount)], ['Note', i.note || 'None'], ['Category', category(i.categoryId).name], ['Date', showDay(i.date, { day: 'numeric', month: 'short', year: 'numeric' })], ['Paid with', METHODS[i.method]], ...(i.accountId ? [['Account', place(i.accountId)] as [string, string]] : [])];
  };
  const Version = ({ name, own, other, pick }: { name: string; own: [string, string][]; other: [string, string][]; pick: () => void }) => (
    <div><h3>{name}</h3><dl>{own.map(([k, v]) => <div key={k} className={other.some(([a, b]) => a === k && b === v) ? '' : 'differs'}>{k && <dt>{k}</dt>}<dd>{v}</dd></div>)}</dl><button className="primary" onClick={pick}>Keep this one</button></div>
  );
  return (
    <>
      <div className="title"><h1>Your decision</h1></div>
      {!list.length && <div className="empty"><h2>All settled</h2><Link to="/">Go to Home</Link></div>}
      {list.map((p) => p.theirs ? (
        <section className="panel" key={p.id}>
          <h2>This was changed on two devices</h2>
          <div className="versions">
            <Version name="On this device" own={lines(p.item, p.deleted)} other={lines(p.theirs, p.theirs.deleted)} pick={() => void resolve(store, p.id, 'mine')} />
            <Version name="On the other device" own={lines(p.theirs, p.theirs.deleted)} other={lines(p.item, p.deleted)} pick={() => void resolve(store, p.id, 'theirs')} />
          </div>
        </section>
      ) : (
        <section className="panel" key={p.id}>
          <h2>This couldn’t be saved to your account</h2>
          <p className="error">{p.reason}</p>
          <dl>{lines(p.item, p.deleted).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          <button className="danger" onClick={() => void discard(store, p.id)}>Undo this change</button>
        </section>
      ))}
    </>
  );
}

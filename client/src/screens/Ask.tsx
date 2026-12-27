import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ask, type Query } from '../../../shared/insight/ask.ts';
import { formatMoney } from '../../../shared/money.ts';
import { useData } from '../data.tsx';
import type { Editing } from './ExpenseSheet.tsx';
import { Rows } from './Rows.tsx';

const START = ['Where did my money go?', 'How much did I spend on food this month?', 'How much more than last month?', 'What was my biggest expense?', 'How much will I spend by month end?', 'Which bills are coming up?'];

export function AskScreen({ edit }: { edit: (e: Editing) => void }) {
  const { expenses, categories, budgets, bills, accounts, transfers, today } = useData();
  const [params, setParams] = useSearchParams();
  const asked = params.get('q') ?? '';
  const [text, setText] = useState('');
  // Each question remembers the one before it, so "and last month?" makes sense.
  const [thread, setThread] = useState<{ q: string; before?: Query }[]>([]);
  const [all, setAll] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const before = thread.at(-1)?.q === asked ? thread.at(-1)!.before : undefined;
  const a = useMemo(() => (asked ? ask(asked, { expenses, categories, budgets, bills, accounts, transfers, today }, before) : null), [asked, before, expenses, categories, budgets, bills, accounts, transfers, today]);

  useEffect(() => { setAll(false); }, [asked]);
  const send = (q: string) => {
    const question = q.trim();
    if (!question) return;
    // The first question may have come from Home, so it isn't in the thread yet.
    setThread((t) => [...(asked && !t.some((x) => x.q === asked) ? [...t, { q: asked }] : t).filter((x) => x.q !== question), { q: question, before: a?.query }]);
    setText('');
    setParams({ q: question });
    top.current?.scrollIntoView({ block: 'nearest' });
  };
  const earlier = thread.filter((t) => t.q !== asked).slice(-4).reverse();
  const list = a?.list ?? [];

  return (
    <>
      <div className="title" ref={top}><h1>Ask</h1></div>
      <section className="quick only">
        <form onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <label htmlFor="ask">Ask about your spending, in English or Hindi</label>
          <div>
            <input id="ask" autoComplete="off" enterKeyHint="search" maxLength={300} placeholder={a ? 'And last month?' : 'How much did I spend on food?'} value={text} onChange={(e) => setText(e.target.value)} />
            <button className="primary" disabled={!text.trim()}>Ask</button>
          </div>
        </form>
      </section>
      {a ? (
        <section className="panel answer" aria-live="polite">
          <p className="soft">{asked}</p>
          <h2>{a.title}</h2>
          {a.detail && <p>{a.detail}</p>}
          {a.notice && <p className="notice">{a.notice}</p>}
          {a.rows && a.rows.length > 0 && <ul className="tally">{a.rows.map((r) => <li key={r.name}><p><span>{r.name}{r.note && <small>{r.note}</small>}</span>{r.amount !== undefined && <b>{formatMoney(r.amount)}</b>}</p>{r.share !== undefined && <i style={{ width: `${Math.max(1, r.share * 100)}%` }} />}</li>)}</ul>}
          {list.length > 1 && <><Rows list={all ? list.slice(0, 200) : list.slice(0, 4)} edit={edit} showDate />{list.length > 4 && !all && <button className="more" onClick={() => setAll(true)}>Show {list.length > 200 ? 'the first 200' : `all ${list.length}`}</button>}</>}
          {a.read.length > 0 && <p className="read"><span className="soft">Based on:</span> {a.read.join(', ')}</p>}
        </section>
      ) : <p className="hint">Answers are added up on this device from what you’ve recorded. Nothing you ask is sent anywhere.</p>}
      <section className="asks" aria-label="Questions to try">
        {(a ? a.next : accounts.length ? ['How much is in my accounts?', ...START] : START).map((q) => <button key={q} onClick={() => send(q)}>{q}</button>)}
      </section>
      {earlier.length > 0 && <section className="asks"><h2>Asked before</h2>{earlier.map((t) => <button key={t.q} onClick={() => { setThread((l) => [...l.filter((x) => x !== t), t]); setParams({ q: t.q }); }}>{t.q}</button>)}</section>}
    </>
  );
}

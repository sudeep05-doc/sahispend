import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { looksLikeBank, readMessages } from '../../shared/capture/bank.ts';
import type { Draft, Reading, Skipped } from '../../shared/capture/draft.ts';
import { findTwins, type Twin } from '../../shared/capture/match.ts';
import { readSentence } from '../../shared/capture/sentence.ts';
import { plainMoney } from '../../shared/money.ts';
import { useData } from './data.tsx';
import { readFile, Unreadable, type AskPassword, type FileReading } from './read.ts';
import { Field, Sheet } from './ui.tsx';

export interface Check extends Draft {
  /** What is in the amount box, which may not be a valid amount yet */
  typed: string;
  /** The person's own choice; until they make one, the app decides */
  tick?: boolean;
  fromText?: boolean;
  /** Likely categories, when it isn't sure enough to fill one in */
  maybe?: string[];
  photo?: { url: string; box?: { x0: number; y0: number; x1: number; y1: number } };
}
interface Capture {
  list: Check[];
  skipped: Skipped[];
  notes: { text: string; bad?: boolean }[];
  twins: Map<string, Twin>;
  busy: string | null;
  readText: (text: string) => string | null;
  readFiles: (files: Iterable<File>) => Promise<boolean>;
  edit: (id: string, change: Partial<Check>) => void;
  setCategory: (id: string, categoryId: string) => void;
  fillRest: (categoryId: string) => void;
  clear: () => void;
}
const Context = createContext<Capture>(null!);
export const useCapture = () => useContext(Context);

/** Drafts live only in memory. They are never stored or synced until the person adds them. */
export function CaptureProvider({ children }: { children: ReactNode }) {
  const { expenses, guess, today } = useData();
  const [state, setState] = useState<{ list: Check[]; skipped: Skipped[]; notes: Capture['notes'] }>({ list: [], skipped: [], notes: [] });
  const [busy, setBusy] = useState<string | null>(null);
  const [lock, setLock] = useState<{ wrong: boolean; name: string; done: (p: string | null) => void } | null>(null);

  const take = useCallback((r: Reading, extra: Partial<Check> = {}, notes: Capture['notes'] = []) => {
    const list = r.drafts.map((d): Check => { const g = d.categoryId ? { id: d.categoryId, maybe: [] } : guess(d.note, d.amount); return { ...d, categoryId: g.id, maybe: g.maybe, typed: d.amount === null ? '' : plainMoney(d.amount), ...extra }; });
    setState((s) => ({ list: [...s.list, ...list], skipped: [...s.skipped, ...r.skipped], notes: [...s.notes, ...notes] }));
  }, [guess]);

  const readText = useCallback((text: string): string | null => {
    const bank = looksLikeBank(text);
    const r = bank ? readMessages(text, today) : readSentence(text, today, expenses.find((e) => !e.ref)?.method);
    if (!r.drafts.length && !bank) return 'Add an amount, like “chai 40”.';
    take(r, bank ? {} : { fromText: true });
    return null;
  }, [today, expenses, take]);

  const readFiles = useCallback(async (files: Iterable<File>): Promise<boolean> => {
    let any = false;
    for (const file of files) {
      setBusy(`Opening ${file.name}…`);
      const ask: AskPassword = (wrong) => new Promise((ok) => setLock({ wrong, name: file.name, done: (p) => { setLock(null); ok(p); } }));
      try {
        const r: FileReading = await readFile(file, today, ask, setBusy);
        if (r.kind === 'receipt') take({ drafts: [r.receipt.draft], skipped: [] }, { photo: { url: r.photo, ...(r.receipt.from?.box && { box: r.receipt.from.box }) } });
        else {
          const { statement: s } = r;
          const notes: Capture['notes'] = [];
          if (s.missed) notes.push({ bad: true, text: `${file.name} seems to have ${s.missed} more ${s.missed === 1 ? 'row' : 'rows'} that couldn’t be read. Compare this list with the file.` });
          if (s.disagree) notes.push({ bad: true, text: `${s.disagree} ${s.disagree === 1 ? 'row doesn’t' : 'rows don’t'} add up with the balance in ${file.name}. They’re marked below.` });
          else if (s.checked) notes.push({ text: `Every amount in ${file.name} adds up with the statement’s own balance.` });
          else notes.push({ text: `${file.name} has no running balance, so its amounts couldn’t be double-checked.` });
          take(s, {}, notes);
        }
        any = true;
      } catch (e) {
        const text = e instanceof Unreadable ? e.message : `${file.name} couldn’t be read.`;
        if (!(e instanceof Unreadable)) console.error(e);
        if (text) { setState((s) => ({ ...s, notes: [...s.notes, { bad: true, text }] })); any = true; }
      }
    }
    setBusy(null);
    return any;
  }, [today, take]);

  const edit = useCallback((id: string, c: Partial<Check>) => setState((s) => ({ ...s, list: s.list.map((d) => (d.id === id ? { ...d, ...c } : d)) })), []);
  // One answer covers every waiting row with the same name.
  const setCategory = useCallback((id: string, categoryId: string) => setState((s) => {
    const note = s.list.find((d) => d.id === id)?.note.toLowerCase();
    return { ...s, list: s.list.map((d) => (d.id === id || (note && !d.categoryId && d.note.toLowerCase() === note) ? { ...d, categoryId: categoryId || null } : d)) };
  }), []);
  const fillRest = useCallback((categoryId: string) => setState((s) => ({ ...s, list: s.list.map((d) => (d.categoryId ? d : { ...d, categoryId })) })), []);
  const clear = useCallback(() => setState((s) => { for (const d of s.list) if (d.photo) URL.revokeObjectURL(d.photo.url); return { list: [], skipped: [], notes: [] }; }), []);
  const twins = useMemo(() => new Map([...findTwins(state.list.filter((d) => !d.fromText), expenses, false), ...findTwins(state.list.filter((d) => d.fromText), expenses, true)]), [state.list, expenses]);
  const value = useMemo(() => ({ ...state, twins, busy, readText, readFiles, edit, setCategory, fillRest, clear }), [state, twins, busy, readText, readFiles, edit, setCategory, fillRest, clear]);
  return <Context value={value}>{children}{lock && <PasswordAsk key={String(lock.wrong)} {...lock} />}</Context>;
}

function PasswordAsk({ wrong, name, done }: { wrong: boolean; name: string; done: (p: string | null) => void }) {
  const [text, setText] = useState('');
  return (
    <Sheet title="This statement is locked" onClose={() => done(null)}>
      <form onSubmit={(e) => { e.preventDefault(); if (text) done(text); }}>
        <p>Enter the password your bank gave for {name}. It’s used once on this device to open the file, and isn’t saved or sent.</p>
        <Field label="Statement password" type="password" autoComplete="off" data-focus="" value={text} onChange={(e) => setText(e.target.value)} error={wrong ? 'That password didn’t open it' : undefined} />
        <div className="actions"><button className="primary">Open statement</button></div>
      </form>
    </Sheet>
  );
}

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addMonths, monthOf, showMonth } from '../../shared/dates.ts';
import { formatMoney } from '../../shared/money.ts';
import { ApiError } from './api.ts';
import { useData } from './data.tsx';
import { useSession } from './session.tsx';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.querySelector<HTMLElement>('[data-focus]')?.focus(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="sheet-in">
        <header><h2 id={id}>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
        {children}
      </div>
    </dialog>
  );
}

interface Note { text: string; act?: () => void; label: string }
const Toasts = createContext<(text: string, act?: () => void, label?: string) => void>(null!);
export const useToast = () => useContext(Toasts);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [note, setNote] = useState<Note | null>(null);
  const timer = useRef(0);
  const show = useCallback((text: string, act?: () => void, label = 'Undo') => {
    clearTimeout(timer.current);
    setNote({ text, act, label });
    timer.current = window.setTimeout(() => setNote(null), act ? 8000 : 4000);
  }, []);
  return (
    <Toasts value={show}>
      {children}
      <div className="toast-slot" role="status">
        {note && <div className="toast"><span>{note.text}</span>{note.act && <button onClick={() => { setNote(null); note.act!(); }}>{note.label}</button>}</div>}
      </div>
    </Toasts>
  );
}

export function Field({ label, hint, error, ...input }: { label: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-describedby={hint || error ? `${id}-h` : undefined} aria-invalid={error ? true : undefined} {...input} />
      {(error || hint) && <p id={`${id}-h`} className={error ? 'error' : 'hint'}>{error || hint}</p>}
    </div>
  );
}

/** Runs a form's work once at a time and shows what went wrong next to it. */
export function useWork() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const run = (work: () => Promise<unknown>) => async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await work(); } catch (x) { setError({ text: x instanceof Error ? x.message : 'Something went wrong.', field: x instanceof ApiError ? x.field : undefined }); } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

export function useMonth(): [string, (m: string) => void] {
  const { today } = useData();
  const [params, set] = useSearchParams();
  const m = params.get('m') ?? '';
  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(m) && m <= monthOf(today) ? m : monthOf(today);
  return [month, (next) => set((p) => { if (next === monthOf(today)) p.delete('m'); else p.set('m', next); return p; }, { replace: true })];
}
export function MonthPicker({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const { today } = useData();
  return (
    <div className="months">
      <button className="icon" aria-label="Previous month" onClick={() => onChange(addMonths(month, -1))}><Icon name="left" /></button>
      <span aria-live="polite">{showMonth(month)}</span>
      <button className="icon" aria-label="Next month" disabled={month >= monthOf(today)} onClick={() => onChange(addMonths(month, 1))}><Icon name="right" /></button>
    </div>
  );
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const over = value > max;
  return (
    <div className={`meter${over ? ' over' : ''}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((value / max) * 100))}>
      <i style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
    </div>
  );
}

/** The last amount counted to, so coming back after adding an expense counts on from there */
const counted = new Map<string, number>();
/** Counts to a new amount, so a change is seen and not only read. Screen readers get the amount itself. */
export function Money({ paise, from = 'month' }: { paise: number; from?: string }) {
  const who = `${useSession().me!.id} ${from}`;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const before = () => counted.get(who) ?? 0;
  const [shown, setShown] = useState(() => (calm ? paise : before()));
  useEffect(() => {
    const start = before(), begin = performance.now();
    counted.set(who, paise);
    if (start === paise || calm) return setShown(paise);
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - begin) / 550));
      setShown(t === 1 ? paise : Math.round((start + (paise - start) * (1 - (1 - t) ** 4)) / 100) * 100);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // A page in the background draws no frames, and must still end on the right amount.
    const end = setTimeout(() => setShown(paise), 700);
    return () => { cancelAnimationFrame(frame); clearTimeout(end); };
  }, [paise, who]);
  return <><span aria-hidden="true">{formatMoney(shown)}</span><span className="sr">{formatMoney(paise)}</span></>;
}

const PATHS = {
  ask: 'M4 5h16v11h-8l-4.5 4v-4H4zM9.5 9a2.5 2.5 0 1 1 3.300 2.400c-.6.2-.8.5-.8 1',
  bank: 'M4 9.5 12 5l8 4.5V11H4zM6 11v6M10 11v6M14 11v6M18 11v6M4 19.5h16', cash: 'M3.5 7h17v10h-17zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6.5 12h.01M17.5 12h.01', wallet: 'M4 7v11h16V8.5H5.5A1.5 1.5 0 0 1 5.5 5.5H17M16 13.2h.5', credit: 'M3.5 6h17v12h-17zM3.5 10h17M7 14.5h4',
  move: 'M5 8.5h13M15 5l3.5 3.5L15 12M19 15.5H6M9 12l-3.5 3.5L9 19', into: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14', out: 'M12 15.5V4.5M7.5 9 12 4.5 16.5 9M5 19.5h14',
  bills: 'M5 6h14v14H5zM5 10.5h14M9 4v4M15 4v4M9 15l2 2 4-4',
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', list: 'M5 6h14M5 12h14M5 18h9', budget: 'M12 3a9 9 0 1 0 9 9h-9zM16 3.5A9 9 0 0 1 20.5 8H16z',
  trends: 'M4 19h16M7 16v-5M12 16V6M17 16v-8', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', plus: 'M12 5v14M5 12h14', check: 'M4.5 12.5l5 5 10-11', close: 'M6 6l12 12M18 6 6 18',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4', receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', cloud: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9.5 4.3 4.3 0 0 1 17.5 18z',
};
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}

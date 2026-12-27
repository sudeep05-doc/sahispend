import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { isQuestion } from '../../../shared/insight/ask.ts';
import { useCapture } from '../capture.tsx';
import { useData } from '../data.tsx';
import { Icon } from '../ui.tsx';

const ASK = ['Where did my money go?', 'How much more than last month?', 'Which bills are coming up?'];

export function QuickAdd() {
  const { accounts } = useData();
  const { readText, readFiles, busy } = useCapture();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const [params, setParams] = useSearchParams();
  const go = useNavigate();

  const send = (value: string) => {
    if (!value.trim()) return;
    if (isQuestion(value)) return void go(`/ask?q=${encodeURIComponent(value.trim())}`);
    const problem = readText(value);
    if (problem) return setError(problem);
    setText('');
    setError('');
    void go('/check');
  };
  const files = async (list: Iterable<File> | null) => { if (list && [...list].length && (await readFiles([...list]))) void go('/check'); };

  // Something shared from another app waits here for a moment.
  useEffect(() => {
    if (!params.has('shared')) return;
    setParams((p) => { p.delete('shared'); return p; }, { replace: true });
    void (async () => {
      const inbox = await caches.open('shared-inbox');
      const found: File[] = [];
      let words = '';
      for (const key of await inbox.keys()) {
        const res = (await inbox.match(key))!;
        if (key.url.endsWith('/text')) words = await res.text();
        else found.push(new File([await res.blob()], decodeURIComponent(res.headers.get('x-name') ?? 'shared file'), { type: res.headers.get('content-type') ?? '' }));
        await inbox.delete(key);
      }
      if (found.length) await files(found); else if (words) { setText(words); send(words); }
    })();
  }, [params]);

  return (
    <section className="quick" aria-label="Quick add" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void files(e.dataTransfer.files); }}>
      <form onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <label htmlFor="quick">Type an expense, bank message or question</label>
        <div>
          <textarea id="quick" rows={1} placeholder="chai 40, auto 120 yesterday" autoComplete="off" value={text} aria-invalid={error ? true : undefined} aria-describedby={error ? 'quick-e' : undefined}
            onChange={(e) => { setText(e.target.value); setError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }}
            onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void files(e.clipboardData.files); } }} />
          <button className="primary" disabled={!text.trim()}>{isQuestion(text) ? 'Ask' : 'Read'}</button>
        </div>
        {error && <p id="quick-e" className="error" role="alert">{error}</p>}
      </form>
      <input ref={picker} type="file" hidden multiple accept="image/*,.pdf,.csv,.txt,.xls,.xlsx" onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ''; void files(list); }} />
      <div className="egs">
        <button className="pick" onClick={() => picker.current!.click()} disabled={busy !== null}><Icon name="receipt" /><span role="status">{busy ?? 'Receipt or statement'}</span></button>
        {(accounts.length ? ['How much is in my accounts?', ...ASK] : ASK).map((q) => <button key={q} onClick={() => send(q)}>{q}</button>)}
      </div>
    </section>
  );
}

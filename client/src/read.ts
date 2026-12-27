// Turns files into drafts. Everything here runs on this device: no photo or statement is ever uploaded.
import { strFromU8, unzipSync } from 'fflate';
import { countMoneyLines, parseDelimited, piecesToTable, readLines, readRows, readStatement, Unreadable, type Piece, type Statement } from '../../shared/capture/statement.ts';
import { looksLikeApp, readReceipt, type Receipt, type Seen } from '../../shared/capture/receipt.ts';

import { firstMark } from './rupee.ts';

declare const __OCR__: string;
export type AskPassword = (wrong: boolean) => Promise<string | null>;
export type Progress = (text: string) => void;
export type FileReading = { kind: 'statement'; statement: Statement } | { kind: 'receipt'; receipt: Receipt; photo: string };
export { Unreadable };

const startsWith = (b: Uint8Array, ...sig: number[]) => sig.every((v, i) => b[i] === v);

export async function readFile(file: File, today: string, ask: AskPassword, say: Progress): Promise<FileReading> {
  if (file.size > 25_000_000) throw new Unreadable(`${file.name} is over 25 MB. Try a smaller file.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (startsWith(bytes, 0x25, 0x50, 0x44, 0x46)) return { kind: 'statement', statement: await readPdf(bytes, today, ask, say) };
  if (startsWith(bytes, 0x50, 0x4b)) return { kind: 'statement', statement: best(readXlsx(bytes), today) };
  if (startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0)) throw new Unreadable('This is an older or locked Excel file, which the app can’t open. Download it from your bank as CSV or PDF instead.');
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(file.name)) return readPhoto(file, today, say);
  const text = new TextDecoder(startsWith(bytes, 0xff, 0xfe) ? 'utf-16le' : 'utf-8').decode(bytes);
  if (text.includes('\u0000')) throw new Unreadable(`${file.name} isn’t a kind of file the app can read. Use a photo, PDF, CSV or XLSX.`);
  // Some banks save a web page and call it .xls
  if (/^\s*(?:<\?xml[^>]*>\s*)?<(?:!doctype|html|table|style|head|meta)/i.test(text)) return { kind: 'statement', statement: best([...new DOMParser().parseFromString(text, 'text/html').querySelectorAll('table')].map((t) => [...t.rows].map((r) => [...r.cells].map((c) => c.textContent!.replace(/\s+/g, ' ').trim()))), today) };
  return { kind: 'statement', statement: best([parseDelimited(text)], today) };
}

/** A workbook can have several sheets: use the one with the most transactions. */
function best(tables: string[][][], today: string): Statement {
  const rows = tables.map((t) => readRows(t, today)).sort((a, b) => b.length - a.length)[0] ?? [];
  if (!rows.length) throw new Unreadable('No transactions found. The file needs a heading row with a date, a description and an amount.');
  return readStatement(rows, today);
}

function readXlsx(bytes: Uint8Array): string[][][] {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes, { filter: (f) => /^xl\/(?:sharedStrings|worksheets\/[^/]+)\.xml$/.test(f.name) && f.originalSize < 60_000_000 }); } catch { throw new Unreadable('This Excel file is damaged or locked.'); }
  const xml = (name: string) => new DOMParser().parseFromString(strFromU8(files[name]!), 'application/xml');
  const all = (n: Document | Element, tag: string) => [...n.getElementsByTagNameNS('*', tag)];
  const shared = files['xl/sharedStrings.xml'] ? all(xml('xl/sharedStrings.xml'), 'si').map((si) => all(si, 't').map((t) => t.textContent).join('')) : [];
  return Object.keys(files).filter((n) => n.includes('worksheets/')).sort().map((name) => all(xml(name), 'row').map((row) => {
    const cells: string[] = [];
    for (const c of all(row, 'c')) {
      const letters = /^[A-Z]+/.exec(c.getAttribute('r') ?? '')?.[0];
      const at = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length;
      const type = c.getAttribute('t');
      const raw = type === 'inlineStr' ? all(c, 't').map((t) => t.textContent).join('') : (all(c, 'v')[0]?.textContent ?? '');
      while (cells.length < at) cells.push('');
      // Spreadsheets store 19.99 as 19.989999999999998
      cells[at] = (type === 's' ? (shared[Number(raw)] ?? '') : !type || type === 'n' ? (/\.\d{3,}|e/i.test(raw) ? Number(raw).toFixed(2) : raw) : raw).replace(/\s+/g, ' ').trim();
    }
    return cells;
  }));
}

async function readPdf(data: Uint8Array, today: string, ask: AskPassword, say: Progress): Promise<Statement> {
  say('Opening the statement…');
  const [pdf, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).catch(() => { throw new Unreadable('The PDF reader needs to download once before it works offline. Connect and try again.'); });
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({ data, verbosity: 0 });
  let stopped = false;
  task.onPassword = (reply: (password: string) => void, reason: number) => {
    void ask(reason === pdf.PasswordResponses.INCORRECT_PASSWORD).then((p) => { if (p === null) { stopped = true; void task.destroy(); } else reply(p); });
  };
  try {
    const doc = await task.promise;
    const pieces: Piece[] = [];
    for (let page = 1; page <= doc.numPages; page++) {
      if (page > 1) say(`Reading page ${page} of ${doc.numPages}…`);
      const content = await (await doc.getPage(page)).getTextContent();
      for (const t of content.items) if ('str' in t && t.str.trim()) pieces.push({ text: t.str, x: t.transform[4], y: t.transform[5], w: t.width, page });
    }
    if (pieces.length < 5) throw new Unreadable('This PDF is a scan with no text in it. Download the statement from your bank instead of scanning it.');
    const { table, lines } = piecesToTable(pieces);
    let rows = readRows(table, today, true);
    if (!rows.length) rows = readLines(lines, today);
    if (!rows.length) throw new Unreadable('No transactions found in this PDF. Try the CSV version from your bank.');
    return readStatement(rows, today, countMoneyLines(lines));
  } catch (e) {
    if (stopped) throw new Unreadable('');
    if (e instanceof Unreadable) throw e;
    throw new Unreadable('This PDF couldn’t be opened. It may be damaged.');
  } finally { void task.destroy(); }
}

/** Straightens the photo's rotation tag, limits its size and drops colour, which makes text easier to read. */
async function prepare(file: Blob): Promise<{ canvas: HTMLCanvasElement; photo: string }> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Unreadable('This photo couldn’t be opened. Try a JPG or PNG.'); }
  const long = Math.max(bitmap.width, bitmap.height);
  const scale = Math.min(2400 / long, Math.max(1, 1400 / Math.min(bitmap.width, bitmap.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const photo = await new Promise<string>((ok) => canvas.toBlob((b) => ok(b ? URL.createObjectURL(b) : ''), 'image/jpeg', 0.85));
  const image = c.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) { const g = (d[i]! * 77 + d[i + 1]! * 150 + d[i + 2]! * 29) >> 8; d[i] = d[i + 1] = d[i + 2] = g; sum += g; }
  // White text on a dark screen reads better the other way round.
  if (sum / (d.length / 4) < 100) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i]!;
  c.putImageData(image, 0, 0);
  return { canvas, photo };
}

/** Evens out shadows on paper by dividing every pixel by the brightness of the paper around it */
function flatten(source: HTMLCanvasElement): HTMLCanvasElement {
  const cell = 16, w = Math.ceil(source.width / cell), h = Math.ceil(source.height / cell);
  const at = (cw: number, ch: number) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; return { c, g: c.getContext('2d', { willReadFrequently: true })! }; };
  const small = at(w, h), wide = at(source.width, source.height);
  small.g.imageSmoothingQuality = wide.g.imageSmoothingQuality = 'high';
  small.g.drawImage(source, 0, 0, w, h);
  const s = small.g.getImageData(0, 0, w, h), paper = new Uint8ClampedArray(s.data);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let top = 1;
    for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(w - 1, x + 2); i++) top = Math.max(top, s.data[(j * w + i) * 4]!);
    const o = (y * w + x) * 4;
    paper[o] = paper[o + 1] = paper[o + 2] = top;
  }
  small.g.putImageData(new ImageData(paper, w, h), 0, 0);
  wide.g.drawImage(small.c, 0, 0, source.width, source.height);
  const back = wide.g.getImageData(0, 0, source.width, source.height).data;
  const out = source.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, source.width, source.height);
  for (let i = 0; i < back.length; i += 4) { const v = ((out.data[i]! / Math.max(1, back[i]!)) - 0.25) * 370; out.data[i] = out.data[i + 1] = out.data[i + 2] = v; }
  wide.g.putImageData(out, 0, 0);
  return wide.c;
}

async function readPhoto(file: Blob, today: string, say: Progress): Promise<FileReading> {
  const { canvas, photo } = await prepare(file);
  say('Getting the receipt reader ready…');
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  let failed = (_: unknown) => {};
  const trouble = new Promise<never>((_, no) => { failed = no; });
  trouble.catch(() => {});
  const offline = () => new Unreadable('The receipt reader needs to download once (about 7 MB) before it works offline. Connect and try again.');
  const worker = await Promise.race([createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: `${__OCR__}/worker.min.js`, corePath: __OCR__, langPath: __OCR__, workerBlobURL: false, cacheMethod: 'none', gzip: true,
    logger: (m) => { if (m.status === 'recognizing text') say(`Reading the receipt… ${Math.round(m.progress * 100)}%`); }, errorHandler: (e) => failed(e),
  }), trouble]).catch(() => { throw offline(); });
  try {
    const look = async (image: HTMLCanvasElement, scale = 1): Promise<Seen[]> => {
      const { data } = await worker.recognize(image, {}, { blocks: true, text: false });
      return (data.blocks ?? []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).filter((l) => l.text.trim())
        .map((l) => {
          const full = (q: { x0: number; y0: number; x1: number; y1: number }) => ({ x0: q.x0 / scale, x1: q.x1 / scale, y0: q.y0 / scale, y1: q.y1 / scale });
          let certain = false;
          const text = l.words.map((w) => {
            if (!/^[\dZz?%&XF€£¥]\d[\d,]*(?:\.\d{1,2})?$/.test(w.text)) return w.text;
            const mark = firstMark(canvas, full(w.bbox), w.text);
            certain = mark !== null;
            return mark === 'misread' ? `₹${w.text.slice(1)}` : mark === 'missed' ? `₹${w.text}` : w.text;
          }).join(' ').trim();
          return { text, sure: l.confidence, box: full(l.bbox), certain };
        });
    };
    const lines = await look(canvas);
    // Payment apps print the amount so large that the reader takes it for a picture. Look again at a smaller size and keep what's new.
    if (looksLikeApp(lines.map((l) => l.text).join('\n')) || readReceipt(lines, today).draft.amount === null) {
      const scale = Math.min(1, 900 / Math.max(canvas.width, canvas.height));
      const small = document.createElement('canvas');
      small.width = Math.round(canvas.width * scale);
      small.height = Math.round(canvas.height * scale);
      const c = small.getContext('2d')!;
      c.imageSmoothingQuality = 'high';
      c.drawImage(canvas, 0, 0, small.width, small.height);
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      for (const l of await look(small, scale)) if (!lines.some((k) => Math.min(k.box!.y1, l.box!.y1) - Math.max(k.box!.y0, l.box!.y0) > 0 && Math.min(k.box!.x1, l.box!.x1) - Math.max(k.box!.x0, l.box!.x0) > 0)) lines.push(l);
    }
    // A photographed table is read in columns; put words back on their printed rows.
    const inRows = (lines: Seen[]) => {
    lines.sort((a, b) => a.box!.y0 - b.box!.y0);
    const joined: Seen[] = [];
    for (const l of lines) {
      const p = joined.at(-1);
      const mid = (l.box!.y0 + l.box!.y1) / 2;
      if (p && mid > p.box!.y0 && mid < p.box!.y1 && l.box!.x0 >= p.box!.x1 - 5) {
        p.text += ` ${l.text}`; p.sure = Math.min(p.sure, l.sure);
        p.box = { x0: p.box!.x0, y0: Math.min(p.box!.y0, l.box!.y0), x1: l.box!.x1, y1: Math.max(p.box!.y1, l.box!.y1) };
      } else joined.push({ ...l });
    }
    return joined;
    };
    const show = (l: Seen[]) => { if ((globalThis as any).sahispendDebug) console.info('[receipt]', l.map((x) => x.text)); return l; };
    let receipt = readReceipt(show(inRows(lines)), today);
    // A bill that doesn't add up may have a shadow over it. Even it out, read again, and keep whichever adds up.
    if (!receipt.proved && !looksLikeApp(lines.map((l) => l.text).join('\n'))) {
      say('Checking the receipt again…');
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
      const again = readReceipt(show(inRows(await look(flatten(canvas)))), today);
      const a = receipt.draft, c = again.draft;
      if (again.proved || a.amount === null) receipt = again;
      else if (c.amount !== null && c.amount !== a.amount) {
        const keep = c.doubts.length < a.doubts.length ? again : receipt, other = keep === again ? a.amount : c.amount;
        receipt = { ...keep, draft: { ...keep.draft, maybeAmounts: [...new Set([other, ...(keep.draft.maybeAmounts ?? [])])].slice(0, 2), doubts: ['The total was hard to read. Check it against the photo.'] } };
      }
      if (receipt.draft.note.length < 3 && a.note) receipt.draft.note = a.note;
    }
    if (receipt.from?.box) receipt.from = { ...receipt.from, box: { x0: receipt.from.box.x0 / canvas.width, x1: receipt.from.box.x1 / canvas.width, y0: receipt.from.box.y0 / canvas.height, y1: receipt.from.box.y1 / canvas.height } };
    return { kind: 'receipt', receipt, photo };
  } finally { await worker.terminate(); }
}

// The text reader has never seen a ₹ and usually calls it a 3 or a 2, so ₹89 becomes 389.
// This looks at the shape of the first character of a number and says whether it is really a digit.
const W = 20, H = 28;
type Shape = { ink: Float32Array; ratio: number; /** Separate characters in the whole crop */ count: number };

/** Cuts out the first separate character of a crop, scaled to a fixed size, with the text as 1 and the paper as 0 */
function firstShape(d: ImageData): Shape | null {
  const { width: w, height: h, data } = d;
  const v = (x: number, y: number) => data[(y * w + x) * 4]!;
  let lo = 255, hi = 0, edge = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const g = v(x, y); lo = Math.min(lo, g); hi = Math.max(hi, g); }
  if (hi - lo < 50) return null;
  const mid = (lo + hi) / 2;
  for (let x = 0; x < w; x++) edge += Number(v(x, 0) < mid) + Number(v(x, h - 1) < mid);
  const dark = edge < w; // dark text on light paper
  const on = (x: number, y: number) => (v(x, y) < mid) === dark;
  const column = (x: number) => { for (let y = 0; y < h; y++) if (on(x, y)) return true; return false; };
  let x0 = 0;
  while (x0 < w && !column(x0)) x0++;
  let x1 = x0;
  while (x1 < w && column(x1)) x1++;
  let count = 0;
  for (let x = x0, was = false; x < w; x++) { const is = column(x); if (is && !was) count++; was = is; }
  let y0 = h, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) if (on(x, y)) { y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  if (x1 - x0 < 3 || y1 - y0 < 8) return null;
  const ink = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    // Average the pixels that fall in this square
    const ax = x0 + (i * (x1 - x0)) / W, bx = x0 + ((i + 1) * (x1 - x0)) / W, ay = y0 + (j * (y1 - y0)) / H, by = y0 + ((j + 1) * (y1 - y0)) / H;
    let sum = 0, n = 0;
    for (let y = Math.floor(ay); y < Math.max(Math.floor(ay) + 1, by); y++) for (let x = Math.floor(ax); x < Math.max(Math.floor(ax) + 1, bx); x++) { if (x < w && y < h) { const g = (v(x, y) - lo) / (hi - lo); sum += dark ? 1 - g : g; n++; } }
    ink[j * W + i] = n ? sum / n : 0;
  }
  return { ink, ratio: (x1 - x0) / (y1 - y0), count };
}

function alike(a: Shape, b: Shape): number {
  let ma = 0, mb = 0;
  for (let i = 0; i < a.ink.length; i++) { ma += a.ink[i]!; mb += b.ink[i]!; }
  ma /= a.ink.length; mb /= b.ink.length;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.ink.length; i++) { const p = a.ink[i]! - ma, q = b.ink[i]! - mb; ab += p * q; aa += p * p; bb += q * q; }
  return ab / Math.sqrt(aa * bb || 1) - Math.abs(Math.log(a.ratio / b.ratio)) * 0.25;
}

let known: { char: string; shape: Shape }[] | null = null;
function samples() {
  if (known) return known;
  known = [];
  const c = document.createElement('canvas');
  c.width = c.height = 110;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  for (const font of ['sans-serif', 'system-ui', 'serif', 'monospace', '"Anek Latin Variable"']) for (const weight of [400, 700]) for (const char of '₹0123456789') {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 110, 110);
    g.fillStyle = '#000'; g.font = `${weight} 72px ${font}`; g.fillText(char, 20, 80);
    const shape = firstShape(g.getImageData(0, 0, 110, 110));
    if (shape) known.push({ char, shape });
  }
  return known;
}

/**
 * What the first printed character of a number is: a ₹ that was read as a digit ('misread'), a ₹ the reader
 * left out ('missed'), or clearly the digit it read ('digit'). Null when unsure, so the person is asked.
 */
export function firstMark(image: HTMLCanvasElement, box: { x0: number; y0: number; x1: number; y1: number }, text: string): 'misread' | 'missed' | 'digit' | null {
  const pad = Math.round((box.y1 - box.y0) * 0.15);
  const x = Math.max(0, Math.floor(box.x0 - pad)), y = Math.max(0, Math.floor(box.y0 - pad));
  const w = Math.min(image.width - x, Math.ceil(box.x1 - box.x0 + pad * 2)), h = Math.min(image.height - y, Math.ceil(box.y1 - box.y0 + pad * 2));
  if (w < 5 || h < 8) return null;
  const shape = firstShape(image.getContext('2d', { willReadFrequently: true })!.getImageData(x, y, w, h));
  if (!shape) return null;
  let sign = -1, same = -1, other = -1;
  for (const k of samples()) { const s = alike(shape, k.shape); if (k.char === '₹') sign = Math.max(sign, s); else { other = Math.max(other, s); if (k.char === text[0]) same = Math.max(same, s); } }
  if (sign > 0.55 && sign > other + 0.04) return shape.count === text.length ? 'misread' : shape.count === text.length + 1 ? 'missed' : null;
  return same > 0.6 && same > sign + 0.08 ? 'digit' : null;
}

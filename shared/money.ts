// Money is always a whole number of paise. Decimals exist only in what people type and read.

export const MAX_AMOUNT = 10_000_000_000; // ₹10 crore

/** Reads what a person typed, e.g. "₹1,23,456.50" → 12345650. Null when it isn't a clear amount. */
export function parseMoney(text: string): number | null {
  const clean = text.trim().replace(/^(₹|rs\.?|inr)\s*/i, '');
  const m = /^(\d{1,3}(?:,\d{2,3})*,\d{3}|\d{1,12})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!m) return null;
  const paise = Number(m[1]!.replaceAll(',', '')) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return paise > 0 && paise <= MAX_AMOUNT ? paise : null;
}

/** 12345650 → "123456.50". Exact, for files and form fields. */
export function plainMoney(paise: number): string {
  const p = Math.abs(paise);
  return `${paise < 0 ? '-' : ''}${Math.floor(p / 100)}${p % 100 ? `.${String(p % 100).padStart(2, '0')}` : ''}`;
}

const full = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger' });
const short = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 });

/** 12345650 → "₹1,23,456.50" */
export const formatMoney = (paise: number) => full.format(plainMoney(paise) as Intl.StringNumericLiteral);
/** 12345650 → "₹1.2L", for chart axes only */
export const shortMoney = (paise: number) => short.format(paise / 100);

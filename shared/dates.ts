// An expense happened on a calendar day, not at a moment. Days are kept as plain
// "yyyy-mm-dd" text, so no time zone can move one to the day before.

const two = (n: number) => String(n).padStart(2, '0');

export const toDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** Today on this device's own calendar */
export const today = () => toDay(new Date());

export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === text;
}

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const monthOf = (day: string) => day.slice(0, 7);
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const i = y! * 12 + m! - 1 + n;
  return `${Math.floor(i / 12)}-${two((i % 12) + 1)}`;
}
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}
export const showDay = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...o }).format(new Date(`${day}T00:00Z`));
export const showMonth = (month: string, style: 'long' | 'short' = 'long') => showDay(`${month}-01`, style === 'long' ? { month: 'long', year: 'numeric' } : { month: 'short' });

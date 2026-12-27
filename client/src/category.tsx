import type { CSSProperties } from 'react';
import { STARTER_CATEGORIES, type Category } from '../../shared/items.ts';

/** Each starter category has its own colour and drawing. White reads on every one, in light and dark. */
const LOOKS: Record<string, [colour: string, drawing: string]> = {
  food: ['#d2540e', 'M7 4v5.5a2.5 2.5 0 0 0 5 0V4M9.5 4v16M17 20v-6h-2.5V9c0-3 1.2-4.6 2.5-5z'],
  groceries: ['#3b8a2e', 'M4 10h16l-1.7 9.5H5.7zM8 10l3-6M16 10l-3-6M10 13.5V16M14 13.5V16'],
  transport: ['#a87700', 'M5 16.5H3.5V10L7 5h9l4.5 6.5v5H19M9.5 16.5h5M3.5 11.5h17M11.5 5v6.5M9.5 17a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0zM19 17a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0z'],
  home: ['#2a6fd1', 'M4 11.5 12 5l8 6.5V20h-5.5v-5.5h-5V20H4z'],
  bills: ['#0b8580', 'M13.5 3 5.5 13.5H11L10 21l8.5-11H12.5z'],
  shopping: ['#c2378a', 'M5.5 8.5h13l1 11.5h-15zM9 11V7.5a3 3 0 0 1 6 0V11'],
  health: ['#1b84b4', 'M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z'],
  fun: ['#7b4fd0', 'M3.5 7h17v3.2a1.8 1.8 0 0 0 0 3.6V17h-17v-3.2a1.8 1.8 0 0 0 0-3.6zM14 9.5v1M14 13.5v1'],
  learning: ['#4c5bc4', 'M12 6.5C10 5 7.5 4.6 4 4.8V18c3.5-.2 6 .2 8 1.7 2-1.5 4.5-1.9 8-1.7V4.8c-3.5-.2-6 .2-8 1.7zM12 6.5v13'],
  family: ['#99603a', 'M5 12h14v8H5zM3.5 8h17v4h-17zM12 8v12M12 8c-.5-2.5-1.7-4-3.3-4a2 2 0 0 0 0 4zM12 8c.5-2.5 1.7-4 3.3-4a2 2 0 0 1 0 4z'],
  travel: ['#747d1b', 'M4 8h16v11.5H4zM9 8V4.5h6V8M8.5 8v11.5M15.5 8v11.5'],
  other: ['#6b7280', 'M4 8l8-4 8 4v8.5l-8 4-8-4zM4 8l8 4 8-4M12 12v8.5'],
};
const COLOURS = Object.values(LOOKS).map(([c]) => c).slice(0, -1);
const DEFAULTS = new Map(STARTER_CATEGORIES.map((c) => [c.id, c.icon]));

export function colourOf(id: string): string {
  if (LOOKS[id]) return LOOKS[id][0];
  let n = 0;
  for (const c of id) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  return COLOURS[n % COLOURS.length]!;
}
export const tint = (id: string) => ({ '--c': colourOf(id) }) as CSSProperties;

/** The drawing, or the emoji if this person chose their own */
export function CategoryIcon({ category: c }: { category: Pick<Category, 'id' | 'icon'> }) {
  const look = DEFAULTS.get(c.id) === c.icon ? LOOKS[c.id] : undefined;
  return (
    <span className={`cat-icon${look ? '' : ' own'}`} style={tint(c.id)} aria-hidden="true">
      {look ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={look[1]} /></svg> : c.icon}
    </span>
  );
}

/** How much of a budget is used, drawn around the category's icon. The words beside it say the same. */
export function Ring({ category, used }: { category: Pick<Category, 'id' | 'icon'>; used: number | null }) {
  const part = Math.min(100, Math.round((used ?? 0) * 100));
  return (
    <span className={`ring${used !== null && used > 1 ? ' over' : ''}`} style={tint(category.id)} aria-hidden="true">
      {used !== null && (
        <svg viewBox="0 0 68 68"><circle cx="34" cy="34" r="31" />{part > 0 && <circle className="part" cx="34" cy="34" r="31" pathLength={100} strokeDasharray={`${part} 100`} />}</svg>
      )}
      <CategoryIcon category={category} />
    </span>
  );
}

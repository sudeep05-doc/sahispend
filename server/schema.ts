import { z } from 'zod';
import { addDays, isDay } from '../shared/dates.ts';
import { MAX_AMOUNT } from '../shared/money.ts';

const id = z.string().regex(/^[A-Za-z0-9:-]{1,64}$/);
const paise = z.number().int('Amounts are whole paise.').max(MAX_AMOUNT);
/** A bank reference, or the mark of a statement row */
const ref = z.string().regex(/^[\w:.-]{1,40}$/).optional();
const at = z.number().int().min(0);
const method = z.enum(['upi', 'card', 'cash', 'bank', 'other']);
const day = z.string().refine((d) => isDay(d) && d >= '2000-01-01' && d <= addDays(new Date().toISOString().slice(0, 10), 1), 'That date is in the future or too far back.');

export const itemSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('expense'), id, amount: paise.positive(), date: day, categoryId: id, note: z.string().max(300), method, at, ref, accountId: id.optional() }),
  z.strictObject({ kind: z.literal('category'), id, name: z.string().trim().min(1).max(40), icon: z.string().min(1).max(16) }),
  z.strictObject({ kind: z.literal('budget'), id, amount: paise.min(0), categoryId: id.nullable(), from: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/) }),
  z.strictObject({ kind: z.literal('bill'), id, name: z.string().trim().min(1).max(80), amount: paise.positive(), varies: z.boolean(), unit: z.enum(['day', 'month']), every: z.number().int().min(1).max(366), start: z.string().refine((d) => isDay(d) && d >= '2000-01-01' && d < '2100-01-01', 'That date is too far away.'), categoryId: id, method, off: z.boolean() }),
  z.strictObject({ kind: z.literal('account'), id, name: z.string().trim().min(1).max(40), type: z.enum(['bank', 'cash', 'wallet', 'credit']), start: paise.min(-MAX_AMOUNT), from: day, at, limit: paise.positive().nullable(), digits: z.array(z.string().regex(/^\d{3,4}$/)).max(8) }),
  z.strictObject({ kind: z.literal('transfer'), id, amount: paise.positive(), date: day, from: id.nullable(), to: id.nullable(), note: z.string().max(300), at, ref }).refine((t) => t.from !== t.to, 'Money has to move between two different places.'),
]);

export const syncBody = z.strictObject({
  user: z.string().max(64),
  since: z.number().int().min(0),
  ops: z.array(z.strictObject({ op: z.uuid(), base: z.number().int().min(0), deleted: z.boolean(), item: z.looseObject({ id }) })).max(200),
});

const email = z.email('Check your email address.').max(160).transform((e) => e.toLowerCase());
const password = z.string().min(10, 'Use at least 10 characters.').max(200);
export const signupBody = z.strictObject({ name: z.string().trim().min(1, 'Add your name.').max(60), email, password });
export const loginBody = z.strictObject({ email, password: z.string().min(1).max(200) });
export const recoverBody = z.strictObject({ email, code: z.string().max(60), password });
export const changeBody = z.strictObject({ current: z.string().max(200), password });
export const confirmBody = z.strictObject({ password: z.string().max(200) });

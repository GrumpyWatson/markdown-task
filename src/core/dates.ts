/** Calendar days are plain `YYYY-MM-DD` strings, so no time zone can shift them. */
export type Day = string;

const pad = (n: number) => String(n).padStart(2, '0');

export const isDay = (s: unknown): s is Day =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUtc(toUtc(s)) === s;

export const toUtc = (day: Day): Date => new Date(`${day}T00:00:00Z`);

export const fromUtc = (d: Date): Day =>
  Number.isNaN(d.getTime()) ? '' : `${String(d.getUTCFullYear()).padStart(4, '0')}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export const localDay = (d: Date): Day => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const addDays = (day: Day, n: number): Day => {
  const d = toUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
};

export const daysBetween = (a: Day, b: Day): number => Math.round((+toUtc(b) - +toUtc(a)) / 864e5);

/** 0 = Sunday … 6 = Saturday */
export const weekday = (day: Day): number => toUtc(day).getUTCDay();

/** Local time with offset, e.g. 2026-12-22T10:35:00+01:00 */
export const timestamp = (d: Date): string => {
  const off = -d.getTimezoneOffset();
  const abs = Math.abs(off);
  return `${localDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${off < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
};

/** Monday of the week a day belongs to. */
export const monday = (day: Day): Day => addDays(day, -((weekday(day) + 6) % 7));

/** The first of the month `n` months away. */
export const firstOfMonth = (day: Day, n = 0): Day => { const d = toUtc(`${day.slice(0, 7)}-01`); d.setUTCMonth(d.getUTCMonth() + n); return fromUtc(d); };

/** Every day of the weeks a month touches, from Monday to Sunday. */
export const monthDays = (day: Day): Day[] => {
  const first = firstOfMonth(day);
  const start = monday(first);
  return Array.from({ length: Math.ceil(daysBetween(start, firstOfMonth(first, 1)) / 7) * 7 }, (_, i) => addDays(start, i));
};

/** Today plus the next three working days, as shown in the day strip. */
export const stripDays = (today: Day): Day[] => {
  const out = [today];
  for (let d = addDays(today, 1); out.length < 4; d = addDays(d, 1)) if (weekday(d) % 6 !== 0) out.push(d);
  return out;
};

/** Local date and time to the minute, `2026-12-28T14:00`: sorts and compares as text. */
export type Moment = string;
export const moment = (d: Date): Moment => timestamp(d).slice(0, 16);
export const isMoment = (s: unknown): s is Moment => typeof s === 'string' && isDay(s.slice(0, 10)) && /^.{10}T([01]\d|2[0-3]):[0-5]\d$/.test(s);

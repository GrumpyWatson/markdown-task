/** A calendar day as `YYYY-MM-DD`. Plain text, so no time zone can move it. */
export type Day = string;
/** Local date and time to the minute, `2026-12-28T14:00`. Sorts and compares as text. */
export type Moment = string;

const two = (n: number) => String(n).padStart(2, '0');
const write = (year: number, month: number, date: number): Day => `${String(year).padStart(4, '0')}-${two(month)}-${two(date)}`;

export const toUtc = (day: Day): Date => new Date(`${day}T00:00:00Z`);
export const fromUtc = (d: Date): Day => (Number.isNaN(+d) ? '' : write(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()));
export const localDay = (d: Date): Day => write(d.getFullYear(), d.getMonth() + 1, d.getDate());

/** True only for days that exist: 2026-02-30 is none. */
export const isDay = (s: unknown): s is Day => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && fromUtc(toUtc(s)) === s;
export const isMoment = (s: unknown): s is Moment => typeof s === 'string' && isDay(s.slice(0, 10)) && /^.{10}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);

export function addDays(day: Day, n: number): Day {
  const d = toUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}
export const daysBetween = (from: Day, to: Day): number => Math.round((+toUtc(to) - +toUtc(from)) / 86_400_000);

/** 0 is Sunday, 6 is Saturday. */
export const weekday = (day: Day): number => toUtc(day).getUTCDay();
export const isWeekend = (day: Day): boolean => weekday(day) % 6 === 0;
export const monday = (day: Day): Day => addDays(day, -((weekday(day) + 6) % 7));

/** The first of the month `n` months away. */
export function firstOfMonth(day: Day, n = 0): Day {
  const d = toUtc(`${day.slice(0, 7)}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return fromUtc(d);
}
/** Every day of the weeks a month touches, from a Monday to a Sunday. */
export function monthDays(day: Day): Day[] {
  const start = monday(firstOfMonth(day));
  const weeks = Math.ceil(daysBetween(start, firstOfMonth(day, 1)) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

/** Today and the three working days after it. */
export function stripDays(today: Day): Day[] {
  const days = [today];
  let d = today;
  while (days.length < 4) {
    d = addDays(d, 1);
    if (!isWeekend(d)) days.push(d);
  }
  return days;
}

/** Local time with its offset, `2026-12-22T10:35:00+01:00`. */
export function timestamp(d: Date): string {
  const offset = -d.getTimezoneOffset();
  const [h, m] = [Math.floor(Math.abs(offset) / 60), Math.abs(offset) % 60];
  return `${localDay(d)}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}${offset < 0 ? '-' : '+'}${two(h)}:${two(m)}`;
}
export const moment = (d: Date): Moment => timestamp(d).slice(0, 16);

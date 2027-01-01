import { type Day, type Moment, localDay, toUtc } from '../core/dates';
import type { Lang } from './i18n';

const localeOf = (lang: Lang) => (lang === 'de' ? 'de-DE' : 'en-GB');

export const SHORT: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
export const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: 'long' };
export const LONG: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };

export const formatDay = (day: Day, lang: Lang, options = SHORT): string =>
  toUtc(day).toLocaleDateString(localeOf(lang), { ...options, timeZone: 'UTC' });

/** Names the year only if it is not the one of `today`. */
export const formatNear = (day: Day, lang: Lang, today: Day): string =>
  formatDay(day, lang, day.slice(0, 4) === today.slice(0, 4) ? SHORT : { ...SHORT, year: 'numeric' });

/** A date in a table: `29 Dec`, with the year if it is another one. */
export const formatDate = (day: Day, lang: Lang, today: Day): string =>
  formatDay(day, lang, { day: 'numeric', month: 'short', ...(day.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) });

export const formatClock = (ms: number, lang: Lang): string =>
  new Date(ms).toLocaleTimeString(localeOf(lang), { hour: '2-digit', minute: '2-digit' });

/** `14:00`, with the day in front if it is not today. */
export function formatMoment(at: Moment, lang: Lang): string {
  const today = localDay(new Date());
  const [day, time] = [at.slice(0, 10), at.slice(11)];
  return day === today ? time : `${formatNear(day, lang, today)} ${time}`;
}

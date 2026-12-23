import { type Day, addDays, weekday } from './dates';

/** Rules are written as RFC 5545, `FREQ=WEEKLY;BYDAY=FR`, which other programs understand, too. */
export type Rule = string;

const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const DAYS: Record<string, number> = {
  sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6, sonnabend: 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
};
const NAMES = Object.keys(DAYS).join('|');
const NUMBERS: Record<string, number> = { zwei: 2, drei: 3, vier: 4, sechs: 6, two: 2, three: 3, four: 4, six: 6 };
const UNITS: [RegExp, string][] = [[/^(tag|day)/i, 'DAILY'], [/^(woche|week)/i, 'WEEKLY'], [/^(monat|month)/i, 'MONTHLY'], [/^(jahr|year)/i, 'YEARLY']];
const JOIN = '(?:,\\s?|\\s(?:und|and|&)\\s)';

/** Every way to say it. The English "Daily" and "Weekly" are also names of meetings, so they count only in lower case. */
const PHRASE = [
  `(?:jede[ns]?|every)\\s(?:(?:${NAMES})(?:${JOIN}(?:jeden\\s|every\\s)?(?:${NAMES}))*)`,
  `(?:jeden\\s(?:zweiten|2\\.)|every\\s(?:other|second))\\s(?:${NAMES})`,
  `(?:${Object.keys(DAYS).slice(0, 8).join('|')})s(?:${JOIN}(?:${Object.keys(DAYS).slice(0, 8).join('|')})s)*`,
  'werktags|an werktagen|jeden (?:werktag|arbeitstag)|(?:on )?weekdays|every (?:weekday|workday)',
  '(?:am |on the )?\\d{1,2}(?:\\.|st|nd|rd|th) (?:jede[ns] monats|(?:of )?every month)',
  'jeden \\d{1,2}\\. (?:im monat|des monats)',
  `(?:alle|every) (?:\\d{1,2}|${Object.keys(NUMBERS).join('|')}) (?:tage|wochen|monate|jahre|days|weeks|months|years)`,
  '(?:every other|every second) (?:day|week|month)',
  'jeden tag|jede woche|jeden monat|jedes jahr|every (?:day|week|month|year)',
  'täglich|wöchentlich|monatlich|jährlich|daily|weekly|monthly|yearly',
].join('|');
export const RULE = `(?:${PHRASE})`;

export function parseRule(phrase: string): Rule | undefined {
  if (/^(Daily|Weekly|Monthly|Yearly)$/.test(phrase)) return undefined;
  const p = phrase.toLowerCase();
  const by = (n: number[]) => CODES.filter((_, i) => n.includes(i)).join(',');
  if (/werktag|arbeitstag|weekday|workday/.test(p)) return 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
  const named = [...p.matchAll(new RegExp(NAMES, 'g'))].map((m) => DAYS[m[0]]!);
  if (named.length) return `FREQ=WEEKLY;${/zweiten|2\.|other|second/.test(p) ? 'INTERVAL=2;' : ''}BYDAY=${by(named)}`;
  const nth = /(\d{1,2})(?:\.|st|nd|rd|th)/.exec(p);
  if (nth) return Number(nth[1]) >= 1 && Number(nth[1]) <= 31 ? `FREQ=MONTHLY;BYMONTHDAY=${Number(nth[1])}` : undefined;
  const many = /(?:alle|every) (\S+) (\S+)/.exec(p);
  if (many) {
    const n = /other|second/.test(many[1]!) ? 2 : (NUMBERS[many[1]!] ?? Number(many[1]));
    const unit = UNITS.find(([re]) => re.test(many[2]!));
    return n >= 1 && unit ? `FREQ=${unit[1]}${n > 1 ? `;INTERVAL=${n}` : ''}` : undefined;
  }
  return /tag|täg|dai|day/.test(p) ? 'FREQ=DAILY' : /w[oö]ch|week/.test(p) ? 'FREQ=WEEKLY' : /mon/.test(p) ? 'FREQ=MONTHLY' : 'FREQ=YEARLY';
}

const parts = (rule: Rule) => Object.fromEntries((/[A-Z]+=[^\s]*/.exec(rule.toUpperCase().replace(/DTSTART[^:\n;]*:[^;\s]*;?/, '').replace(/^RRULE:/, ''))?.[0] ?? '').split(';').filter(Boolean).map((p) => p.split('=') as [string, string]));

/** The same rule always reads the same, whoever wrote it. */
export const plainRule = (rule: Rule): Rule => {
  const { INTERVAL, ...p } = parts(rule);
  return ['FREQ', 'INTERVAL', ...Object.keys(p).filter((k) => k !== 'FREQ').sort()].map((k) => (k === 'INTERVAL' ? (Number(INTERVAL) > 1 ? `INTERVAL=${INTERVAL}` : '') : `${k}=${p[k]}`)).filter(Boolean).join(';');
};

/** The first day on or after `from` that fits. */
export function firstDay(rule: Rule, from: Day): Day {
  const p = parts(rule);
  const days = p.BYDAY?.split(',');
  const fits = days ? (d: Day) => days.includes(CODES[weekday(d)]!) : p.BYMONTHDAY ? (d: Day) => Number(d.slice(8)) === Number(p.BYMONTHDAY) : undefined;
  if (!fits) return from;
  for (let d = from, i = 0; i < 63; i++, d = addDays(d, 1)) if (fits(d)) return d;
  return from;
}

/** In words, or undefined for a rule that is more than these words can say. */
export function describeRule(rule: Rule, lang: 'de' | 'en'): string | undefined {
  const { FREQ, INTERVAL, BYDAY, BYMONTHDAY, WKST: _, ...rest } = parts(rule);
  const n = Number(INTERVAL ?? 1);
  if (Object.keys(rest).length || !(n >= 1)) return undefined;
  const de = lang === 'de';
  if (FREQ === 'WEEKLY' && BYDAY) {
    const days = BYDAY.split(',').map((c) => CODES.indexOf(c));
    if (days.includes(-1) || n > 2) return undefined;
    if (n === 1 && [...days].sort().join() === '1,2,3,4,5') return de ? 'werktags' : 'on weekdays';
    const names = days.map((d) => new Date(Date.UTC(2026, 1, 1 + d)).toLocaleDateString(de ? 'de-DE' : 'en-GB', { weekday: 'long', timeZone: 'UTC' }));
    const all = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${de ? 'und' : 'and'} ${names.at(-1)}` : names[0];
    return de ? `jeden ${n === 2 ? 'zweiten ' : ''}${all}` : `every ${n === 2 ? 'other ' : ''}${all}`;
  }
  if (FREQ === 'MONTHLY' && BYMONTHDAY && n === 1 && Number(BYMONTHDAY) > 0) return de ? `jeden Monat am ${BYMONTHDAY}.` : `every month on day ${BYMONTHDAY}`;
  if (BYDAY || BYMONTHDAY) return undefined;
  const one = { DAILY: ['täglich', 'every day'], WEEKLY: ['jede Woche', 'every week'], MONTHLY: ['jeden Monat', 'every month'], YEARLY: ['jedes Jahr', 'every year'] }[FREQ ?? ''];
  const many = { DAILY: ['Tage', 'days'], WEEKLY: ['Wochen', 'weeks'], MONTHLY: ['Monate', 'months'], YEARLY: ['Jahre', 'years'] }[FREQ ?? ''];
  return !one || !many ? undefined : n === 1 ? one[de ? 0 : 1] : `${de ? 'alle' : 'every'} ${n} ${many[de ? 0 : 1]}`;
}

/** The usual choices for a task on this day. */
export const commonRules = (day: Day): Rule[] => {
  const on = CODES[weekday(day)]!;
  return ['FREQ=DAILY', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', `FREQ=WEEKLY;BYDAY=${on}`, `FREQ=WEEKLY;INTERVAL=2;BYDAY=${on}`, `FREQ=MONTHLY;BYMONTHDAY=${Number(day.slice(8))}`, 'FREQ=YEARLY'];
};

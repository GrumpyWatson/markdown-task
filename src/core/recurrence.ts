import { type Day, addDays, weekday } from './dates';

/** Repetition in the notation of RFC 5545, `FREQ=WEEKLY;BYDAY=FR`, which other programs understand, too. */
export type Rule = string;
type Lang = 'de' | 'en';

const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const GERMAN = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonnabend'];
const ENGLISH = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** Weekday names in both languages with their number, 0 is Sunday. */
export const WEEKDAYS: Readonly<Record<string, number>> = Object.fromEntries([...GERMAN.map((n, i) => [n, Math.min(i, 6)]), ...ENGLISH.map((n, i) => [n, i])]);
export const WEEKDAY_NAMES = Object.keys(WEEKDAYS).join('|');
const NUMBERS: Readonly<Record<string, number>> = { zwei: 2, drei: 3, vier: 4, sechs: 6, two: 2, three: 3, four: 4, six: 6 };
const WORKDAYS = 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';

// ---------- from words ----------

const AND = '(?:,\\s?|\\s(?:und|and|&)\\s)';
const HABIT = `(?:${GERMAN.join('|')})s`;
/** Every way to say it, the longer ones first where one begins like another. */
const PHRASES = [
  `(?:jede[ns]?|every)\\s(?:${WEEKDAY_NAMES})(?:${AND}(?:jeden\\s|every\\s)?(?:${WEEKDAY_NAMES}))*`,
  `(?:jeden\\s(?:zweiten|2\\.)|every\\s(?:other|second))\\s(?:${WEEKDAY_NAMES})`,
  `${HABIT}(?:${AND}${HABIT})*`,
  'werktags', 'an werktagen', 'jeden (?:werktag|arbeitstag)', '(?:on )?weekdays', 'every (?:weekday|workday)',
  '(?:am |on the )?\\d{1,2}(?:\\.|st|nd|rd|th) (?:jede[ns] monats|(?:of )?every month)',
  'jeden \\d{1,2}\\. (?:im monat|des monats)',
  `(?:alle|every) (?:\\d{1,2}|${Object.keys(NUMBERS).join('|')}) (?:tage|wochen|monate|jahre|days|weeks|months|years)`,
  '(?:every other|every second) (?:day|week|month)',
  'jeden tag', 'jede woche', 'jeden monat', 'jedes jahr', 'every (?:day|week|month|year)',
  'täglich', 'wöchentlich', 'monatlich', 'jährlich', 'daily', 'weekly', 'monthly', 'yearly',
];
export const RULE = `(?:${PHRASES.join('|')})`;

const UNITS: [RegExp, string][] = [[/^(?:tag|täg|da[iy])/, 'DAILY'], [/^(?:woche|wöch|week)/, 'WEEKLY'], [/^mon/, 'MONTHLY'], [/^(?:jahr|jähr|year)/, 'YEARLY']];
const unitOf = (word: string) => UNITS.find(([start]) => start.test(word))?.[1];
const every = (unit: string | undefined, n: number) => (unit && n >= 1 ? `FREQ=${unit}${n > 1 ? `;INTERVAL=${n}` : ''}` : undefined);

/** The first line that fits decides. */
const READERS: [RegExp, (m: RegExpExecArray) => Rule | undefined][] = [
  [/werktag|arbeitstag|weekday|workday/, () => WORKDAYS],
  [new RegExp(WEEKDAY_NAMES), ({ input }) => {
    const days = new Set([...input.matchAll(new RegExp(WEEKDAY_NAMES, 'g'))].map((m) => WEEKDAYS[m[0]]));
    return `FREQ=WEEKLY;${/zweiten|2\.|other|second/.test(input) ? 'INTERVAL=2;' : ''}BYDAY=${CODES.filter((_, i) => days.has(i)).join(',')}`;
  }],
  [/(\d{1,2})(?:\.|st|nd|rd|th)/, ([, n]) => (Number(n) >= 1 && Number(n) <= 31 ? `FREQ=MONTHLY;BYMONTHDAY=${Number(n)}` : undefined)],
  [/(?:alle|every) (\S+) (\S+)/, ([, n = '', unit = '']) => every(unitOf(unit), /other|second/.test(n) ? 2 : (NUMBERS[n] ?? Number(n)))],
  [/(\S+)$/, ([, unit = '']) => every(unitOf(unit), 1)],
];

/** Reads a phrase that `RULE` has found. */
export function parseRule(phrase: string): Rule | undefined {
  // With a capital letter these are names of meetings.
  if (/^(?:Daily|Weekly|Monthly|Yearly)$/.test(phrase)) return undefined;
  for (const [fits, read] of READERS) {
    const m = fits.exec(phrase.toLowerCase());
    if (m) return read(m);
  }
  return undefined;
}

// ---------- reading rules ----------

function partsOf(rule: Rule): Record<string, string> {
  const bare = rule.toUpperCase().replace(/DTSTART[^:\n;]*:[^;\s]*;?/, '').replace(/^RRULE:/, '');
  const list = /[A-Z]+=\S*/.exec(bare)?.[0] ?? '';
  return Object.fromEntries(list.split(';').filter(Boolean).map((p) => p.split('=') as [string, string]));
}

/** The same rule always reads the same, whoever wrote it. */
export function plainRule(rule: Rule): Rule {
  const { FREQ, INTERVAL, ...rest } = partsOf(rule);
  return [
    `FREQ=${FREQ}`,
    ...(Number(INTERVAL) > 1 ? [`INTERVAL=${INTERVAL}`] : []),
    ...Object.keys(rest).sort().map((k) => `${k}=${rest[k]}`),
  ].join(';');
}

/** The first day on or after `from` that fits. */
export function firstDay(rule: Rule, from: Day): Day {
  const { BYDAY, BYMONTHDAY } = partsOf(rule);
  if (!BYDAY && !BYMONTHDAY) return from;
  const fits = (d: Day) => (BYDAY ? BYDAY.split(',').includes(CODES[weekday(d)]!) : Number(d.slice(8)) === Number(BYMONTHDAY));
  // Two months are enough to meet every day of a month, the 31st too.
  for (let i = 0; i < 63; i++) if (fits(addDays(from, i))) return addDays(from, i);
  return from;
}

const WORDS: Record<Lang, Record<string, { one: string; many: string }>> = {
  de: { DAILY: { one: 'täglich', many: 'Tage' }, WEEKLY: { one: 'jede Woche', many: 'Wochen' }, MONTHLY: { one: 'jeden Monat', many: 'Monate' }, YEARLY: { one: 'jedes Jahr', many: 'Jahre' } },
  en: { DAILY: { one: 'every day', many: 'days' }, WEEKLY: { one: 'every week', many: 'weeks' }, MONTHLY: { one: 'every month', many: 'months' }, YEARLY: { one: 'every year', many: 'years' } },
};

/** In words, or undefined for a rule that is more than these words can say. */
export function describeRule(rule: Rule, lang: Lang): string | undefined {
  const { FREQ = '', INTERVAL = '1', BYDAY, BYMONTHDAY, WKST: _, ...more } = partsOf(rule);
  const n = Number(INTERVAL);
  const de = lang === 'de';
  if (Object.keys(more).length || !(n >= 1)) return undefined;
  if (FREQ === 'WEEKLY' && BYDAY) {
    const days = BYDAY.split(',').map((c) => (CODES as readonly string[]).indexOf(c));
    if (days.includes(-1) || n > 2) return undefined;
    if (n === 1 && [...days].sort().join() === '1,2,3,4,5') return de ? 'werktags' : 'on weekdays';
    // 1 February 2026 is a Sunday.
    const names = days.map((d) => new Date(Date.UTC(2026, 1, 1 + d)).toLocaleDateString(de ? 'de-DE' : 'en-GB', { weekday: 'long', timeZone: 'UTC' }));
    const last = names.pop();
    const all = names.length ? `${names.join(', ')} ${de ? 'und' : 'and'} ${last}` : last;
    return `${de ? 'jeden' : 'every'} ${n === 2 ? (de ? 'zweiten ' : 'other ') : ''}${all}`;
  }
  if (FREQ === 'MONTHLY' && BYMONTHDAY && n === 1 && Number(BYMONTHDAY) > 0) return de ? `jeden Monat am ${BYMONTHDAY}.` : `every month on day ${BYMONTHDAY}`;
  const words = WORDS[lang][FREQ];
  if (BYDAY || BYMONTHDAY || !words) return undefined;
  return n === 1 ? words.one : `${de ? 'alle' : 'every'} ${n} ${words.many}`;
}

/** The usual choices for a task on this day. */
export function commonRules(day: Day): Rule[] {
  const on = CODES[weekday(day)];
  return ['FREQ=DAILY', WORKDAYS, `FREQ=WEEKLY;BYDAY=${on}`, `FREQ=WEEKLY;INTERVAL=2;BYDAY=${on}`, `FREQ=MONTHLY;BYMONTHDAY=${Number(day.slice(8))}`, 'FREQ=YEARLY'];
}

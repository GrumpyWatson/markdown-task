import { type Day, type Moment, addDays, isDay, localDay, moment, weekday } from './dates';
import { RULE, WEEKDAYS, WEEKDAY_NAMES, firstDay, parseRule } from './recurrence';
import type { NewTask, Priority } from './task';

export type ChipKind = 'due' | 'scheduled' | 'project' | 'priority' | 'waiting' | 'review' | 'area' | 'remind' | 'repeat' | 'unknown-project';
/** One part of the sentence that was understood. `raw` are its words. */
export interface Chip { kind: ChipKind; value: string; raw: string }
export interface QuickEntry {
  title: string;
  due?: Day;
  scheduled?: Day;
  project?: string;
  priority?: Priority;
  waitingFor?: string;
  needsReview?: boolean;
  areas?: string[];
  /** time of day for a reminder, `14:00` */
  time?: string;
  /** or a reminder this many minutes from now */
  minutes?: number;
  /** RFC 5545 rule of a repeating task */
  recurrence?: string;
  /** longer text that came with the title, from the clipboard or another program */
  notes?: string;
  chips: Chip[];
}

// ---------- names ----------

const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** A name as it can be typed behind `#` or `@`. */
export const tagOf = (name: string): string => name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** An exact name wins. Otherwise exactly one has to start with the text. */
export function matchProject(tag: string, projects: readonly string[]): string | undefined {
  const typed = letters(tag);
  const starts = projects.filter((p) => letters(p).startsWith(typed));
  return starts.find((p) => letters(p) === typed) ?? (starts.length === 1 ? starts[0] : undefined);
}

// ---------- dates in words ----------

const NUMERIC = '\\d{4}-\\d\\d-\\d\\d|\\d{1,2}\\.\\s?\\d{1,2}\\.(?:\\d{4}|\\d\\d)?';
const NAMED = `(?:${WEEKDAY_NAMES}),?\\s(?:de[nrm]\\s)?`;
const DATE = `(?:${NAMED}(?:${NUMERIC})|heute|today|übermorgen|day after tomorrow|morgen|tomorrow|${WEEKDAY_NAMES}|${NUMERIC}|in \\d{1,3} (?:tagen|tag|days|day|wochen|woche|weeks|week))`;
const DUE = '(?:bis(?: zum| spätestens)?|spätestens(?: am)?|fällig(?: am)?|by|due(?: on)?|until)';
const WORD_END = '(?=$|[\\s,;:!?.])';
const FROM_TODAY: Readonly<Record<string, number>> = { heute: 0, today: 0, morgen: 1, tomorrow: 1, übermorgen: 2, 'day after tomorrow': 2 };

function resolveDate(words: string, today: Day): Day | undefined {
  const w = words.toLowerCase();
  const named = new RegExp(`^(${WEEKDAY_NAMES}),?\\s(?:de[nrm]\\s)?(.+)$`).exec(w);
  if (named) {
    // "Montag, 3.5." counts only if the third of May is a Monday.
    const day = resolveDate(named[2]!, today);
    return day && weekday(day) === WEEKDAYS[named[1]!] ? day : undefined;
  }
  if (w in FROM_TODAY) return addDays(today, FROM_TODAY[w]!);
  if (w in WEEKDAYS) return addDays(today, (WEEKDAYS[w]! - weekday(today) + 7) % 7 || 7);
  const ahead = /^in (\d+) (\w)/.exec(w);
  if (ahead) return addDays(today, Number(ahead[1]) * (ahead[2] === 'w' ? 7 : 1));
  if (/^\d{4}-/.test(w)) return isDay(w) ? w : undefined;
  const [, date, month, year] = /^(\d{1,2})\.\s?(\d{1,2})\.(\d+)?$/.exec(w) ?? [];
  if (!date || !month) return undefined;
  const inYear = (y: number) => `${y}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`;
  const thisYear = Number(today.slice(0, 4));
  const options = year ? [inYear(year.length === 2 ? 2000 + Number(year) : Number(year))] : [inYear(thisYear), inYear(thisYear + 1)];
  return options.find((d) => isDay(d) && (!!year || d >= today));
}

/** After one of these words a day belongs to the text: "Agenda für Montag" is not planned for Monday. */
const LEADS_ON = [
  'für|vom|von|zum|zur|seit|ab|nach|vor|auf|an|am|im|in|über|bis|den|der|dem|die|das|diesen|dieser|nächsten?|nächster|kommenden?|letzten?|jeden|jeder|guten|oder|und',
  'for|of|from|since|after|before|about|next|last|every|other|this|the|until|by|on|good|or|and|to|vs',
].join('|');
const PART_OF_TEXT = new RegExp(`(?:^|\\s)(?:${LEADS_ON})[\\s,]*$`, 'i');

// ---------- times ----------

/** "um 14 Uhr", "14:30", "at 2 pm". In "10 am Montag" the "am" is German, a day follows. */
const TIME = new RegExp(`(?<=\\s)(?:(um|at)\\s)?(\\d{1,2})(?:([:.])([0-5]\\d))?(?:\\s?(uhr|pm|am(?!\\s(?:${DATE}))))?(?=$|[\\s,;!?.])`, 'giu');
const IN_TIME = /(?<=\s)in (\d{1,3}|einer|an|one) (minuten?|min|minutes?|stunden?|std|hours?)\.?\s*$/i;
/** These words make a time part of the text: "Büro ab 14 Uhr zu". */
const TIME_IN_TEXT = /(?:^|\s)(?:bis|ab|nach|vor|seit|von|gegen|zwischen|und|oder|für|until|by|after|before|from|between|and|or|to|for)\s$|[-–]\s?$/i;
const DATE_BEFORE = new RegExp(`(?:^|\\s)${DATE}[,]?\\s$`, 'iu');
const DATE_AFTER = new RegExp(`^,?\\s(?:(?:${DUE}|am|on)\\s)?${DATE}${WORD_END}`, 'iu');

interface Clock { raw: string; from: number; time: string; /** right next to a day */ beside: boolean }

function readClock(s: string, m: RegExpExecArray): Clock | undefined {
  const [raw, lead, hours, sign, minutes = '00', unit = ''] = m;
  const [before, after] = [s.slice(0, m.index), s.slice(m.index + raw.length)];
  const beside = DATE_BEFORE.test(before) || DATE_AFTER.test(after);
  // "3.15" could be anything, "3.15 Uhr" is a time. A bare number needs both a lead and a day.
  if (sign === '.' && !/^uhr$/i.test(unit)) return undefined;
  const meant = !!unit || (sign === ':' && (!!lead || beside)) || (!!lead && beside);
  if (!meant || (after.trim() && !beside) || TIME_IN_TEXT.test(before)) return undefined;
  let hour = Number(hours);
  if (/^[ap]m$/i.test(unit)) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (/^p/i.test(unit) ? 12 : 0);
  }
  return hour > 23 ? undefined : { raw, from: m.index, time: `${String(hour).padStart(2, '0')}:${minutes}`, beside };
}
/** The one time that is meant as a reminder, at the end or next to a day. With two of them nothing is clear. */
function findClock(s: string): Clock | undefined {
  const found = [...s.matchAll(TIME)].flatMap((m) => readClock(s, m as RegExpExecArray) ?? []);
  return found.length === 1 ? found[0] : undefined;
}

// ---------- the sentence ----------

const squeeze = (s: string) => s.replace(/ {2,}/g, ' ');

interface FoundDate { raw: string; from: number; to: number; lead: boolean; kind?: 'due' | 'scheduled'; day?: Day }

/** What remains of the sentence while its parts are taken out. Always has a space at both ends. */
class Sentence {
  rest: string;
  readonly chips: Chip[] = [];
  constructor(input: string, private ignore: readonly string[]) { this.rest = ` ${input.replace(/\s+/g, ' ').trim()} `; }

  /** The user has switched this part off. */
  isOff = (raw: string) => this.ignore.includes(raw.trim());
  cut(from: number, to: number) { this.rest = squeeze(`${this.rest.slice(0, from)} ${this.rest.slice(to)}`); }
  note(kind: ChipKind, value: string, raw: string) { this.chips.push({ kind, value: value.trim(), raw: raw.trim() }); }

  /** Takes out the first match, if `use` can do something with it. */
  take(pattern: RegExp, use: (found: string) => { kind: ChipKind; value: string }) {
    const m = pattern.exec(this.rest);
    if (!m || this.isOff(m[0])) return;
    const { kind, value } = use(m[1] ?? '');
    this.note(kind, value, m[0]);
    if (kind !== 'unknown-project') this.cut(m.index, m.index + m[0].length);
  }
}

function takeSigns(s: Sentence, out: QuickEntry, { projects, people, areas }: Names) {
  for (const area of areas) {
    if (tagOf(area)) s.take(new RegExp(`\\s#${tagOf(area)}(?=\\s)`, 'iu'), () => { (out.areas ??= []).push(area); return { kind: 'area', value: area }; });
  }
  s.take(/\s#([\p{L}\p{N}_-]+)/u, (tag) => {
    out.project = matchProject(tag, projects);
    return out.project ? { kind: 'project', value: out.project } : { kind: 'unknown-project', value: tag };
  });
  s.take(/\s@([\p{L}\p{N}][\p{L}\p{N}_-]*)(?=\s)/u, (tag) => {
    out.waitingFor = people.find((p) => letters(p) === letters(tag)) ?? tag.replace(/[_-]+/g, ' ').trim();
    return { kind: 'waiting', value: out.waitingFor };
  });
  s.take(/\s\?(?=\s)/, () => { out.needsReview = true; return { kind: 'review', value: '' }; });
  s.take(/\s!{1,3}(?=\s)/, () => { out.priority = 'high'; return { kind: 'priority', value: 'high' }; });
}

/** A repetition is at the start, at the end, or right before a time. In the middle it belongs to the text. */
function takeRule(s: Sentence, out: QuickEntry) {
  const m = new RegExp(`(?<=\\s)${RULE}${WORD_END}`, 'iu').exec(s.rest);
  if (!m || s.isOff(m[0])) return;
  const raw = m[0];
  const before = s.rest.slice(0, m.index);
  const after = s.rest.slice(m.index + raw.length);
  const first = !before.trim() && !!after.trim() && !/^(?:daily|weekly|monthly|yearly)$/i.test(raw);
  const timeFollows = /^,?\s(?:(?:um|at)\s)?\d{1,2}(?:[:.][0-5]\d)?(?:\s?(?:uhr|am|pm))?\s*$/i.test(after);
  const last = (!after.trim() || timeFollows) && !PART_OF_TEXT.test(before);
  const rule = first || last ? parseRule(raw) : undefined;
  if (!rule) return;
  out.recurrence = rule;
  s.note('repeat', rule, raw);
  s.rest = squeeze(`${before} ${after.replace(/^,/, '')}`);
  // "Jeden Freitag 14 Uhr Bericht": the time follows at once.
  const time = first ? /^\s(?:(?:um|at)\s)?([01]?\d|2[0-3])(?:(?:[:.]([0-5]\d))?\suhr|:([0-5]\d))(?=\s)/i.exec(s.rest) : null;
  if (!time || s.isOff(time[0])) return;
  out.time = `${time[1]!.padStart(2, '0')}:${time[2] ?? time[3] ?? '00'}`;
  s.note('remind', out.time, time[0]);
  s.rest = s.rest.slice(time[0].length);
}

/** Returns the words of a time that stood next to a day. */
function takeTime(s: Sentence, out: QuickEntry): string | undefined {
  if (out.time) return undefined;
  const soon = IN_TIME.exec(s.rest);
  if (soon) {
    if (!s.isOff(soon[0])) {
      out.minutes = (Number(soon[1]) || 1) * (/^(?:st|h)/i.test(soon[2]!) ? 60 : 1);
      s.note('remind', soon[0], soon[0]);
      s.cut(soon.index, s.rest.length);
    }
    return undefined;
  }
  const clock = findClock(s.rest);
  if (!clock || s.isOff(clock.raw)) return undefined;
  out.time = clock.time;
  s.note('remind', clock.time, clock.raw);
  s.cut(clock.from, clock.from + clock.raw.length);
  return clock.beside ? clock.raw : undefined;
}

/** What a date means depends on the word before it, and without one on its place in the sentence. */
function dateKind(words: string, due: boolean, on: boolean, before: string, after: string): FoundDate['kind'] {
  const relative = /^(?:heute|morgen|übermorgen|today|tomorrow|day after|in )/i.test(words);
  const digits = /^\d/.test(words);
  // "3.4." could be a chapter. With its year it is always a date.
  const withYear = digits && /\d{4}/.test(words);
  if (due) return 'due';
  if (on) return relative ? undefined : 'scheduled';
  const [starts, ends] = [!before.trim(), !after.trim()];
  if (ends) return (digits && !withYear) || PART_OF_TEXT.test(before) || (starts && !withYear) ? undefined : 'scheduled';
  const partOfDay = /^\s(?:abend|früh|mittag|nachmittag|vormittag|nacht|evening|night|morning|afternoon)/i.test(after);
  return starts && (relative || withYear) && !partOfDay ? 'scheduled' : undefined;
}

function takeDates(s: Sentence, out: QuickEntry, today: Day) {
  const pattern = new RegExp(`(?<=\\s)(?:(${DUE})\\s|(am|on)\\s)?(${DATE})${WORD_END}`, 'giu');
  const found = [...s.rest.matchAll(pattern)].map((m): FoundDate => {
    const [from, to] = [m.index, m.index + m[0].length];
    return { raw: m[0], from, to, lead: !!(m[1] ?? m[2]), kind: dateKind(m[3]!, !!m[1], !!m[2], s.rest.slice(0, from), s.rest.slice(to)), day: resolveDate(m[3]!, today) };
  });
  if (!found.length || found.length > 2 || found.some((f) => !f.kind || !f.day)) return;
  const [a, b] = found as [FoundDate, FoundDate?];
  if (b) {
    // Two dates are clear only as one "am …" and one "bis …". Side by side, "am … bis …" is a period.
    const period = a.kind === 'scheduled' && !s.rest.slice(a.to, b.from).trim();
    if (!a.lead || !b.lead || a.kind === b.kind || period) return;
  }
  for (const f of found.reverse()) {
    if (s.isOff(f.raw)) continue;
    out[f.kind!] = f.day;
    s.note(f.kind!, f.day!, f.raw);
    s.cut(f.from, f.to);
    s.rest = s.rest.replace(/^ [:,] /, ' ');
  }
}

interface Names { projects: string[]; people: string[]; areas: string[] }

/**
 * Understands one sentence in German or English. Whatever is unclear stays in the title.
 * `ignore` holds the words of the parts that the user has switched off.
 */
export function parseQuickEntry(input: string, projects: string[], today: Day, ignore: string[] = [], people: string[] = [], areas: string[] = []): QuickEntry {
  const s = new Sentence(input, ignore);
  const out: QuickEntry = { title: '', chips: s.chips };
  takeSigns(s, out, { projects, people, areas });
  takeRule(s, out);
  const beside = takeTime(s, out);
  takeDates(s, out, today);
  // "Agenda für Montag 14 Uhr": the day has stayed in the text, so its time does, too.
  if (beside && !out.due && !out.scheduled) return parseQuickEntry(input, projects, today, [...ignore, beside], people, areas);
  out.title = s.rest.replace(/\s+([,;])/g, '$1').trim().replace(/[,;]$/, '');
  return out;
}

/**
 * Writes a chosen date into the sentence, as words that can still be edited.
 * The deadline goes first: "am … bis …" side by side would read like a period.
 */
export function withDate(text: string, entry: QuickEntry, kind: 'due' | 'scheduled', day: Day, lang: 'de' | 'en'): string {
  const due = kind === 'due' ? day : entry.due;
  const scheduled = kind === 'scheduled' ? day : entry.scheduled;
  const de = lang === 'de';
  const show = (d: Day) => (de ? d.split('-').reverse().join('.') : d);
  const rest = entry.chips.filter((c) => c.kind === 'due' || c.kind === 'scheduled').reduce((t, c) => t.replace(c.raw, ' '), text);
  return [
    rest.replace(/\s+/g, ' ').trim(),
    due && `${de ? 'bis' : 'by'} ${show(due)}`,
    scheduled && `${de ? 'am' : 'on'} ${show(scheduled)}`,
  ].filter(Boolean).join(' ');
}

/** When the work starts if the sentence names no day, and when to remind. */
function startAndReminder(r: Omit<QuickEntry, 'chips'>, day: Day | undefined, now: Date): { start?: Day; remindAt?: Moment } {
  const today = localDay(now);
  if (r.minutes) {
    const remindAt = moment(new Date(+now + r.minutes * 60_000));
    return { start: remindAt.slice(0, 10), remindAt };
  }
  const start = r.recurrence ? firstDay(r.recurrence, day ?? today) : day;
  if (!r.time) return { start };
  const named = r.scheduled ?? r.due;
  if (named) return { start: start ?? today, remindAt: `${named}T${r.time}` };
  let first = start ?? today;
  // "um 9 Uhr", written at ten, means tomorrow, or the next time of a rule.
  if (`${first}T${r.time}` <= moment(now)) first = r.recurrence ? firstDay(r.recurrence, addDays(today, 1)) : addDays(today, 1);
  return { start: first, remindAt: `${first}T${r.time}` };
}

/** The task a sentence stands for. `day` counts if it names none; waiting and undecided tasks get no day. */
export function newFromEntry(r: Omit<QuickEntry, 'chips'>, day?: Day, now = new Date()): NewTask {
  const { start, remindAt } = startAndReminder(r, day, now);
  const noDay = !!r.due || !!r.waitingFor || !!r.needsReview;
  return {
    title: r.title, project: r.project, priority: r.priority, due: r.due,
    scheduled: r.scheduled ?? (r.recurrence && r.due) ?? (noDay ? undefined : start),
    ...(remindAt && { remindAt }),
    ...(r.recurrence && { recurrence: r.recurrence }),
    ...(r.notes?.trim() && { notes: r.notes }),
    ...(r.waitingFor && { status: 'waiting' as const, waitingFor: r.waitingFor }),
    ...(r.needsReview && { needsReview: true }),
    ...(r.areas?.length && { areas: r.areas }),
  };
}

const LONGEST_TITLE = 200;
/** Text from elsewhere: its first line is the task, and anything longer also goes into the notes. */
export function fromText(text: string): { title: string; notes: string } {
  const clean = text.replace(/\r\n?/g, '\n').trim();
  const line = (clean.split('\n', 1)[0] ?? '').replace(/\s+/g, ' ').trim();
  const title = line.length > LONGEST_TITLE ? `${line.slice(0, LONGEST_TITLE - 1).replace(/\s+\S*$/, '')}…` : line;
  return { title, notes: clean.includes('\n') || title !== line ? clean : '' };
}

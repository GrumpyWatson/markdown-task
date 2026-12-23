import { type Day, addDays, isDay, localDay, moment, weekday } from './dates';
import { RULE, firstDay, parseRule } from './recurrence';
import type { NewTask, Priority } from './task';

export type ChipKind = 'due' | 'scheduled' | 'project' | 'priority' | 'waiting' | 'review' | 'area' | 'remind' | 'repeat' | 'unknown-project';
export interface Chip { kind: ChipKind; value: string; raw: string }
export interface QuickEntry { title: string; due?: Day; scheduled?: Day; project?: string; priority?: Priority; waitingFor?: string; needsReview?: boolean; areas?: string[];
  /** time of day for a reminder, `14:00` */
  time?: string;
  /** or a reminder this many minutes from now */
  minutes?: number;
  /** RFC 5545 rule of a repeating task */
  recurrence?: string;
  /** longer text that came with the title, from the clipboard or another program */
  notes?: string;
  chips: Chip[] }

const DAYS: Record<string, number> = {
  sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6, sonnabend: 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
};
const NAMES = Object.keys(DAYS).join('|');
const NUMERIC = '\\d{4}-\\d\\d-\\d\\d|\\d{1,2}\\.\\s?\\d{1,2}\\.(?:\\d{4}|\\d\\d)?';
const DATE = `(?:(?:${NAMES}),?\\s(?:den\\s|der\\s|dem\\s)?(?:${NUMERIC})|heute|today|übermorgen|day after tomorrow|morgen|tomorrow|${NAMES}|${NUMERIC}|in \\d{1,3} (?:tagen|tag|days|day|wochen|woche|weeks|week))`;
const DUE = '(?:bis(?: zum| spätestens)?|spätestens(?: am)?|fällig(?: am)?|by|due(?: on)?|until)';
/** After one of these words a day belongs to the sentence: "Agenda für Montag" is not planned for Monday. */
const PART_OF_TEXT = /(?:^|\s)(?:für|vom|von|zum|zur|seit|ab|nach|vor|auf|an|am|im|in|über|bis|den|der|dem|die|das|diesen|dieser|nächsten?|nächster|kommenden?|letzten?|jeden|jeder|guten|oder|und|for|of|from|since|after|before|about|next|last|every|other|this|the|until|by|on|good|or|and|to|vs)[\s,]*$/i;

/** "um 14 Uhr", "14:30", "at 2 pm". Before "am" as in "10 am Montag" a day can follow, then it is German. */
const TIME = new RegExp(`(?<=\\s)(?:(um|at)\\s)?(\\d{1,2})(?:([:.])([0-5]\\d))?(?:\\s?(uhr|pm|am(?!\\s(?:${DATE}))))?(?=$|[\\s,;!?.])`, 'giu');
const IN_TIME = /(?<=\s)in (\d{1,3}|einer|an|one) (minuten?|min|minutes?|stunden?|std|hours?)\.?\s*$/i;
/** These words make a time part of the sentence: "Büro ab 14 Uhr zu". */
const TIME_IN_TEXT = /(?:^|\s)(?:bis|ab|nach|vor|seit|von|gegen|zwischen|und|oder|für|until|by|after|before|from|between|and|or|to|for)\s$|[-–]\s?$/i;

/** The one time in the sentence that is meant as a reminder: at the end, or right beside a day. */
function findTime(s: string): { raw: string; from: number; time: string; beside: boolean } | undefined {
  const found = [...s.matchAll(TIME)].flatMap((m) => {
    const [raw, lead, h, sep, min, unit = ''] = m;
    const before = s.slice(0, m.index);
    const after = s.slice(m.index + raw.length);
    const beside = new RegExp(`(?:^|\\s)(?:${DATE})[,]?\\s$`, 'iu').test(before) || new RegExp(`^,?\\s(?:(?:${DUE}|am|on)\\s)?(?:${DATE})(?=$|[\\s,;:!?.])`, 'iu').test(after);
    const clock = sep === ':' || !!unit;
    if ((sep === '.' && !/uhr/i.test(unit)) || !(unit || (clock && (lead || beside)) || (lead && beside)) || (after.trim() && !beside) || TIME_IN_TEXT.test(before)) return [];
    const half = /^[ap]m$/i.test(unit);
    if (half && (Number(h) < 1 || Number(h) > 12)) return [];
    const hour = half ? (Number(h) % 12) + (/^p/i.test(unit) ? 12 : 0) : Number(h);
    return hour > 23 ? [] : [{ raw, from: m.index, time: `${String(hour).padStart(2, '0')}:${min ?? '00'}`, beside }];
  });
  return found.length === 1 ? found[0] : undefined;
}

function resolve(word: string, today: Day): Day | undefined {
  const w = word.toLowerCase();
  const named = new RegExp(`^(${NAMES}),?\\s(?:den\\s|der\\s|dem\\s)?(.+)$`).exec(w);
  if (named) { const d = resolve(named[2]!, today); return d && weekday(d) === DAYS[named[1]!] ? d : undefined; }
  if (w === 'heute' || w === 'today') return today;
  if (w === 'morgen' || w === 'tomorrow') return addDays(today, 1);
  if (w === 'übermorgen' || w === 'day after tomorrow') return addDays(today, 2);
  if (w in DAYS) return addDays(today, (DAYS[w]! - weekday(today) + 7) % 7 || 7);
  if (/^\d{4}-/.test(w)) return isDay(w) ? w : undefined;
  const rel = /^in (\d+) (\D+)$/.exec(w);
  if (rel) return addDays(today, Number(rel[1]) * (/^w/.test(rel[2]!) ? 7 : 1));
  const m = /^(\d{1,2})\.\s?(\d{1,2})\.(\d+)?$/.exec(w);
  if (!m) return undefined;
  const make = (y: number) => `${y}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  if (m[3]) { const d = make(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])); return isDay(d) ? d : undefined; }
  const y = Number(today.slice(0, 4));
  return [make(y), make(y + 1)].find((d) => isDay(d) && d >= today);
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** A project name as it can be typed behind `#`. */
export const tagOf = (project: string) => project.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** An exact name wins, otherwise exactly one project has to start with the text. */
export function matchProject(tag: string, projects: string[]): string | undefined {
  const exact = projects.find((p) => norm(p) === norm(tag));
  const starts = projects.filter((p) => norm(p).startsWith(norm(tag)));
  return exact ?? (starts.length === 1 ? starts[0] : undefined);
}

/**
 * Understands one sentence in German or English. Anything unclear stays in the title.
 * `ignore` holds the raw text of chips the user has switched off.
 */
export function parseQuickEntry(input: string, projects: string[], today: Day, ignore: string[] = [], people: string[] = [], areas: string[] = []): QuickEntry {
  const chips: Chip[] = [];
  let s = ` ${input.replace(/\s+/g, ' ').trim()} `;
  const out: QuickEntry = { title: '', chips };
  const take = (re: RegExp, use: (m: RegExpExecArray) => Omit<Chip, 'raw'> | undefined) => {
    const m = re.exec(s);
    if (!m) return;
    const raw = m[0].trim();
    if (ignore.includes(raw)) return;
    const chip = use(m);
    if (!chip) return;
    chips.push({ ...chip, raw });
    if (chip.kind !== 'unknown-project') s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`.replace(/ {2,}/g, ' ');
  };

  for (const a of areas) {
    if (tagOf(a)) take(new RegExp(`\\s#${tagOf(a)}(?=\\s)`, 'iu'), () => { out.areas = [...(out.areas ?? []), a]; return { kind: 'area', value: a }; });
  }
  take(/\s#([\p{L}\p{N}_-]+)/u, (m) => {
    out.project = matchProject(m[1]!, projects);
    return out.project ? { kind: 'project', value: out.project } : { kind: 'unknown-project', value: m[1]! };
  });
  take(/\s@([\p{L}\p{N}][\p{L}\p{N}_-]*)(?=\s)/u, (m) => {
    out.waitingFor = people.find((p) => norm(p) === norm(m[1]!)) ?? m[1]!.replace(/[_-]+/g, ' ').trim();
    return { kind: 'waiting', value: out.waitingFor };
  });
  take(/\s\?(?=\s)/, () => { out.needsReview = true; return { kind: 'review', value: '' }; });
  take(/\s!{1,3}(?=\s)/, () => { out.priority = 'high'; return { kind: 'priority', value: 'high' }; });

  // A rule stands at the end, at the start, or right before a time. In the middle it belongs to the text.
  const rule = new RegExp(`(?<=\\s)${RULE}(?=$|[\\s,;:!?.])`, 'iu').exec(s);
  if (rule && !ignore.includes(rule[0])) {
    const before = s.slice(0, rule.index);
    const after = s.slice(rule.index + rule[0].length);
    const timed = /^,?\s(?:(?:um|at)\s)?\d{1,2}(?:[:.][0-5]\d)?(?:\s?(?:uhr|am|pm))?\s*$/i.test(after);
    const lead = !before.trim() && !!after.trim() && !/^(daily|weekly|monthly|yearly)$/i.test(rule[0]);
    const value = (lead || ((!after.trim() || timed) && !PART_OF_TEXT.test(before))) && parseRule(rule[0]);
    if (value) {
      out.recurrence = value;
      chips.push({ kind: 'repeat', value, raw: rule[0] });
      s = `${before} ${after.replace(/^,/, '')}`.replace(/ {2,}/g, ' ');
      const start = lead && /^\s(?:(?:um|at)\s)?([01]?\d|2[0-3])(?:(?:[:.]([0-5]\d))?\suhr|:([0-5]\d))(?=\s)/i.exec(s);
      if (start && !ignore.includes(start[0].trim())) {
        out.time = `${start[1]!.padStart(2, '0')}:${start[2] ?? start[3] ?? '00'}`;
        chips.push({ kind: 'remind', value: out.time, raw: start[0].trim() });
        s = s.slice(start[0].length);
      }
    }
  }

  let beside: string | undefined;
  const rel = out.time ? null : IN_TIME.exec(s);
  const clock = rel || out.time ? undefined : findTime(s);
  if (rel && !ignore.includes(rel[0].trim())) {
    out.minutes = (Number(rel[1]) || 1) * (/^(st|h)/i.test(rel[2]!) ? 60 : 1);
    chips.push({ kind: 'remind', value: rel[0].trim(), raw: rel[0].trim() });
    s = `${s.slice(0, rel.index)} `.replace(/ {2,}/g, ' ');
  } else if (clock && !ignore.includes(clock.raw)) {
    out.time = clock.time;
    if (clock.beside) beside = clock.raw;
    chips.push({ kind: 'remind', value: clock.time, raw: clock.raw });
    s = `${s.slice(0, clock.from)} ${s.slice(clock.from + clock.raw.length)}`.replace(/ {2,}/g, ' ');
  }

  // Every date in the sentence, each with the word that leads to it.
  const found = [...s.matchAll(new RegExp(`(?<=\\s)(?:(${DUE})\\s|(am|on)\\s)?(${DATE})(?=$|[\\s,;:!?.])`, 'giu'))].map((m) => {
    const before = s.slice(0, m.index);
    const after = s.slice(m.index + m[0].length);
    const relative = /^(heute|morgen|übermorgen|today|tomorrow|day after|in )/i.test(m[3]!);
    // "3.4." could be a chapter, a date with its year is always a date.
    const vague = /^\d/.test(m[3]!) && !/\d{4}/.test(m[3]!);
    const full = /^\d/.test(m[3]!) && !vague;
    let kind: 'due' | 'scheduled' | undefined;
    if (m[1]) kind = 'due';
    else if (m[2]) kind = relative ? undefined : 'scheduled';
    else if (!after.trim()) kind = vague || PART_OF_TEXT.test(before) || (!before.trim() && !full) ? undefined : 'scheduled';
    else if (!before.trim() && (relative || full) && !/^\s(abend|früh|mittag|nachmittag|vormittag|nacht|evening|night|morning|afternoon)/i.test(after)) kind = 'scheduled';
    return { raw: m[0], from: m.index, to: m.index + m[0].length, lead: !!(m[1] ?? m[2]), kind, day: resolve(m[3]!, today) };
  });
  // One date, or one "am …" plus one "bis …" apart from each other. Anything else stays text.
  const [a, b] = found;
  const clear = found.length === 1 ? !!a!.kind && !!a!.day
    : found.length === 2 && a!.lead && b!.lead && !!a!.day && !!b!.day && !!a!.kind && !!b!.kind && a!.kind !== b!.kind
      && !(a!.kind === 'scheduled' && !s.slice(a!.to, b!.from).trim());
  if (clear) {
    for (const f of [...found].reverse()) {
      if (ignore.includes(f.raw)) continue;
      out[f.kind!] = f.day!;
      chips.push({ kind: f.kind!, value: f.day!, raw: f.raw });
      s = `${s.slice(0, f.from)} ${s.slice(f.to)}`.replace(/ {2,}/g, ' ').replace(/^ [:,] /, ' ');
    }
  }

  // "Agenda für Montag 14 Uhr": the day stayed text, so its time does too.
  if (beside && !out.due && !out.scheduled) return parseQuickEntry(input, projects, today, [...ignore, beside], people, areas);

  out.title = s.replace(/\s+([,;])/g, '$1').trim().replace(/[,;]$/, '');
  return out;
}

/**
 * Writes a chosen date into the sentence, as words that can still be edited.
 * The deadline goes first: "am … bis …" side by side would read like a period.
 */
export function withDate(text: string, entry: QuickEntry, kind: 'due' | 'scheduled', day: Day, lang: 'de' | 'en'): string {
  const show = (d: Day) => (lang === 'de' ? d.split('-').reverse().join('.') : d);
  const dates = { due: entry.due, scheduled: entry.scheduled, [kind]: day };
  let s = text;
  for (const c of entry.chips) if (c.kind === 'due' || c.kind === 'scheduled') s = s.replace(c.raw, ' ');
  return [s.replace(/\s+/g, ' ').trim(), dates.due && `${lang === 'de' ? 'bis' : 'by'} ${show(dates.due)}`, dates.scheduled && `${lang === 'de' ? 'am' : 'on'} ${show(dates.scheduled)}`].filter(Boolean).join(' ');
}

/** The task a sentence stands for. `day` is used if nothing says when; waiting and undecided tasks get none. */
export function newFromEntry(r: Omit<QuickEntry, 'chips'>, day?: Day, now = new Date()): NewTask {
  const waiting = !!r.waitingFor;
  const named = r.scheduled ?? r.due;
  const today = localDay(now);
  let remindAt: string | undefined;
  let start = r.recurrence ? firstDay(r.recurrence, day ?? today) : day;
  if (r.minutes) {
    remindAt = moment(new Date(+now + r.minutes * 6e4));
    start = remindAt.slice(0, 10);
  } else if (r.time) {
    start ??= today;
    // "um 9 Uhr", written at ten, means tomorrow, or the next time of a rule.
    if (!named && `${start}T${r.time}` <= moment(now)) start = r.recurrence ? firstDay(r.recurrence, addDays(today, 1)) : addDays(today, 1);
    remindAt = `${named ?? start}T${r.time}`;
  }
  return {
    title: r.title, project: r.project, priority: r.priority, due: r.due, ...(remindAt ? { remindAt } : {}), ...(r.recurrence ? { recurrence: r.recurrence } : {}), ...(r.notes?.trim() ? { notes: r.notes } : {}),
    scheduled: r.scheduled ?? (r.recurrence && r.due) ?? (r.due || waiting || r.needsReview ? undefined : start),
    ...(waiting ? { status: 'waiting' as const, waitingFor: r.waitingFor } : {}),
    ...(r.needsReview ? { needsReview: true } : {}),
    ...(r.areas?.length ? { areas: r.areas } : {}),
  };
}

/** Text from elsewhere: its first line is the task, everything longer also goes into the notes. */
export function fromText(text: string): { title: string; notes: string } {
  const clean = text.replace(/\r\n?/g, '\n').trim();
  const line = clean.split('\n').find((l) => l.trim())?.replace(/\s+/g, ' ').trim() ?? '';
  const title = line.length > 200 ? `${line.slice(0, 199).replace(/\s+\S*$/, '')}…` : line;
  return { title, notes: clean.includes('\n') || title !== line ? clean : '' };
}

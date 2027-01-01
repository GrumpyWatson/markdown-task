import * as rrule from 'rrule';
import { type Day, addDays, daysBetween, fromUtc, toUtc } from './dates';
import { type Value, readFields, setField } from './document';
import { type Task, asDay, asMoment, entriesOf, entryName, labelField, parseTask } from './model';
import { firstDay } from './recurrence';

/** What can happen to a task, as changes of its text. */
export type Edit = (text: string) => string;

export const setFields = (text: string, fields: Record<string, Value>): string =>
  Object.entries(fields).reduce((t, [key, value]) => setField(t, key, value), text);

const NOT_WAITING = { waitingFor: undefined, waitingSince: undefined };

// ---------- repetition ----------

/** The rule of a task cannot be read. */
export class BadRule extends Error {}

/** rrule ships as CommonJS; bundlers and Node hand it over differently. */
const { RRule } = (rrule as unknown as { default?: typeof rrule }).default ?? rrule;
const spread = (compact: string): Day => `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;

/** The first day of the rule after both the current one and today. */
export function nextOccurrence(t: Task, today: Day): Day | undefined {
  if (!t.recurrence) return undefined;
  const text = t.recurrence.toUpperCase();
  const rule = /(?:[A-Z]+=\S*;)?FREQ=\S*/.exec(text.replace(/DTSTART[^:\n]*:[^;\s]*;?/, ''))?.[0];
  if (!rule) throw new BadRule(t.recurrence);
  const current = t.scheduled ?? t.due ?? today;
  const start = /DTSTART[^:\n]*:(\d{8})/.exec(text)?.[1];
  // Without a start of its own, a rule counts from the first time it was done.
  const first = start ? spread(start) : [...t.completeInstances, current].sort()[0]!;
  const skipped = new Set([...text.matchAll(/EXDATE[^:\n]*:(\S+)/g)].flatMap((m) => m[1]!.split(',').map(spread)));
  try {
    const all = new RRule({ ...RRule.parseString(rule), dtstart: toUtc(first) });
    let next = all.after(toUtc(current > today ? current : today), false);
    for (let i = 0; next && skipped.has(fromUtc(next)) && i < 1000; i++) next = all.after(next, false);
    return next ? fromUtc(next) : undefined;
  } catch { throw new BadRule(t.recurrence); }
}

/** Starts, changes or ends a repetition. It needs a planned day, because other programs count from it. */
export function setRecurrence(text: string, rule: string | undefined, today: Day): string {
  const f = readFields(text);
  const out = setField(text, 'recurrence', rule);
  return rule && !asDay(f.scheduled) ? setField(out, 'scheduled', asDay(f.due) ?? firstDay(rule, today)) : out;
}

// ---------- days ----------

/** Moves a date and keeps the time of day behind it, if there is one. A reminder on the same day comes along. */
export function setDay(text: string, key: 'scheduled' | 'due', to: Day | undefined): string {
  const f = readFields(text);
  const from = asDay(f[key]);
  const remind = asMoment(f.remindAt);
  // A reminder belongs to the day of work, and to the deadline only if there is no such day.
  const comesAlong = !!remind && !!from && from !== to && remind.startsWith(from) && (key === 'scheduled' || !asDay(f.scheduled));
  const time = /^\d{4}-\d\d-\d\d(T.*)$/.exec(String(f[key] ?? ''))?.[1] ?? '';
  const out = comesAlong ? setField(text, 'remindAt', to && to + remind.slice(10)) : text;
  return setField(out, key, to && to + time);
}

/** Plans a task for a day and counts how often it was pushed to a later one. */
export function plan(text: string, to: Day | undefined): string {
  const f = readFields(text);
  const from = asDay(f.scheduled);
  const pushed = f.status !== 'waiting' && !!from && (!to || to > from);
  return setDay(pushed ? setField(text, 'postponed', (Number(f.postponed) || 0) + 1) : text, 'scheduled', to);
}

// ---------- status ----------

export function finish(text: string, file: string, today: Day): string {
  const t = parseTask(file, text)!;
  const next = nextOccurrence(t, today);
  if (!next) return setFields(text, { status: 'done', completedDate: today, ...NOT_WAITING });
  // A repeating task stays open and moves on.
  const current = t.scheduled ?? t.due ?? today;
  const ahead = daysBetween(current, next);
  const instances = entriesOf(readFields(text).complete_instances);
  let out = setFields(text, {
    status: 'open', postponed: undefined, ...NOT_WAITING,
    complete_instances: t.completeInstances.includes(current) ? instances : [...instances, current],
  });
  if (t.scheduled || !t.due) out = setDay(out, 'scheduled', next);
  if (t.due) out = setDay(out, 'due', addDays(t.due, ahead));
  // The reminder keeps its distance to the day, whatever moved with the dates above.
  return t.remindAt ? setField(out, 'remindAt', addDays(t.remindAt.slice(0, 10), ahead) + t.remindAt.slice(10)) : out;
}

export const reopen: Edit = (text) => setFields(text, { status: 'open', completedDate: undefined });
export const cancel = (text: string, today: Day) => setFields(text, { status: 'cancelled', completedDate: today, needsReview: undefined, ...NOT_WAITING });
/** On my own list, neither waiting nor undecided. */
export const makeMine = (text: string, status: 'open' | 'in-progress' = 'open') => setFields(text, { status, needsReview: undefined, completedDate: undefined, ...NOT_WAITING });

/** `who` undefined leaves the name as it is, an empty one removes it. */
export function waitFor(text: string, today: Day, who?: string): string {
  const f = readFields(text);
  const already = f.status === 'waiting';
  const planned = asDay(f.scheduled);
  return setFields(text, {
    status: 'waiting', completedDate: undefined, needsReview: undefined,
    waitingSince: already && f.waitingSince ? String(f.waitingSince) : today,
    // A working day in the past would turn into an overdue follow-up.
    ...(!already && planned && planned <= today ? { scheduled: undefined } : {}),
    ...(who === undefined ? {} : { waitingFor: who || undefined }),
  });
}

// ---------- labels and areas ----------

export function setArea(text: string, name: string, on: boolean): string {
  const others = entriesOf(readFields(text).contexts).filter((e) => entryName(e) !== name);
  return setField(text, 'contexts', on ? [...others, name] : others);
}

/** Replaces the first label and keeps the others. */
export function setProject(text: string, name: string | undefined): string {
  const f = readFields(text);
  const field = labelField(f);
  const old = entriesOf(f[field]);
  const first = old.findIndex((e) => entryName(e) !== undefined);
  const places = [...old.keys()].filter((i) => i !== first && (name === undefined || entryName(old[i]) !== name));
  const others = places.map((i) => old[i]);
  if (name === undefined) {
    // With the old field still in the file, `labels` stays as an empty list, or the old value would show again.
    return setField(text, field, others, { where: places, keepEmpty: field === 'labels' && 'labels' in f && 'projects' in f });
  }
  const same = first >= 0 && entryName(old[first]) === name;
  return setField(text, field, [same ? old[first] : `[[${name}]]`, ...others], { where: [same ? first : undefined, ...places] });
}

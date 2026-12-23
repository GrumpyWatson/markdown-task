import * as rrule from 'rrule';
import { type Day, type Moment, addDays, daysBetween, fromUtc, isDay, isMoment, stripDays, toUtc } from './dates';
import { firstDay } from './recurrence';
import { BrokenFile, type Step, readFields, cleanNotes, readNotes, readSteps, setField } from './document';

export const STATUSES = ['open', 'in-progress', 'waiting', 'done', 'cancelled'] as const;
export type Status = (typeof STATUSES)[number];
export type Priority = 'low' | 'normal' | 'high';

export interface Task {
  /** file name, the identity of a task */
  file: string;
  title: string;
  status: Status;
  priority: Priority;
  due?: Day;
  scheduled?: Day;
  /** when the app should speak up, in local time */
  remindAt?: Moment;
  /** first entry of `labels`, without brackets; most labels are projects or areas of the brain */
  project?: string;
  /** `labels` in the file, or `projects` in files from before brain template v2.8.0 */
  projects: string[];
  /** `contexts` in the file: lists the user made up, a task can be on several */
  areas: string[];
  waitingFor?: string;
  waitingSince?: Day;
  source?: string;
  recurrence?: string;
  completeInstances: Day[];
  completedDate?: Day;
  dateCreated?: string;
  needsReview: boolean;
  sortOrder?: number;
  /** how often it was moved to a later day */
  postponed: number;
  steps: Step[];
  notes: string;
}

export type ProblemReason = 'no-frontmatter' | 'invalid-yaml' | 'invalid-status' | 'missing-title' | 'other-type' | 'unreadable' | 'conflict-copy';

export class BrokenTask extends Error {
  constructor(readonly reason: ProblemReason) {
    super(reason);
  }
}

const str = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : String(v));
const day = (v: unknown) => {
  const s = str(v)?.slice(0, 10);
  return isDay(s) ? s : undefined;
};
const at = (v: unknown) => {
  const s = str(v)?.slice(0, 16).replace(' ', 'T');
  return isMoment(s) ? s : undefined;
};
const list = (v: unknown): string[] => (Array.isArray(v) ? v.flat(3).filter((x) => x !== null && typeof x !== 'object').map(String) : v === undefined || v === null || v === '' || typeof v === 'object' ? [] : [String(v)]);
/** The entries of a list as the file holds them, for changing one without touching the others. */
const entries = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);
/** An unquoted `- [[Name]]` is a list in a list for YAML. */
const entryName = (v: unknown) => { const names = list([v]); return names.length ? linkName(names.join(', ')) : undefined; };

/** `[[folder/Name|Alias]]` → `Name` */
export const linkName = (s: string) => {
  const m = /^\[\[([^\]|#]+)/.exec(s.trim());
  return (m ? m[1]! : s).split('/').pop()!.trim().replace(/\.md$/i, '');
};

/** Returns undefined for notes that are something other than a task. */
export function parseTask(file: string, text: string): Task | undefined {
  let f: Record<string, unknown>;
  try {
    f = readFields(text);
  } catch (e) {
    throw new BrokenTask(e instanceof BrokenFile ? e.reason : 'unreadable');
  }
  const types = list(f.type).map((x) => linkName(x).toLowerCase());
  if (types.length && !types.includes('task')) {
    if (STATUSES.includes(f.status as Status)) throw new BrokenTask('other-type');
    return undefined;
  }
  const title = str(f.title);
  if (!title) throw new BrokenTask('missing-title');
  if (!STATUSES.includes(f.status as Status)) throw new BrokenTask('invalid-status');
  const projects = list(f[labelField(f)]);
  const order = Number(f.sortOrder);
  const scheduled = day(f.scheduled);
  const instances = list(f.complete_instances).map((x) => x.slice(0, 10)).filter(isDay);
  let remindAt = at(f.remindAt);
  // Someone else finished this occurrence and moved the day, but does not know the reminder: it belongs to the next one.
  const rang = remindAt?.slice(0, 10);
  if (rang && f.recurrence && scheduled && scheduled > rang && instances.includes(rang)) remindAt = scheduled + remindAt!.slice(10);
  return {
    file, title, status: f.status as Status,
    priority: f.priority === 'high' || f.priority === 'low' ? f.priority : 'normal',
    due: day(f.due), scheduled, remindAt,
    project: projects[0] ? linkName(projects[0]) : undefined, projects, areas: list(f.contexts).map(linkName),
    waitingFor: /^\s*\[\[/.test(str(f.waitingFor) ?? '') ? linkName(str(f.waitingFor)!) : str(f.waitingFor), waitingSince: day(f.waitingSince) ?? (f.status === 'waiting' ? day(str(f.dateCreated)?.slice(0, 10)) : undefined),
    source: str(f.source), recurrence: str(f.recurrence),
    completeInstances: instances,
    completedDate: day(f.completedDate), dateCreated: str(f.dateCreated),
    needsReview: f.needsReview === true,
    sortOrder: f.sortOrder !== undefined && f.sortOrder !== null && Number.isFinite(order) ? order : undefined,
    postponed: Number.isFinite(Number(f.postponed)) ? Number(f.postponed ?? 0) : 0,
    steps: readSteps(text), notes: readNotes(text),
  };
}

export const isOpen = (t: Task) => t.status === 'open' || t.status === 'in-progress' || t.status === 'waiting';

/** The reminder has come and nobody has reacted yet. */
export const isRinging = (t: Task, now: Moment) => isOpen(t) && !!t.remindAt && t.remindAt <= now;

export type Bucket = Day | 'later';

/** Every open task lands in exactly one bucket, so nothing can disappear from view. */
export function bucketOf(t: Task, today: Day): Bucket {
  if (t.due && t.due <= today) return today;
  const d = t.scheduled ?? t.due;
  if (!d) return 'later';
  if (d <= today) return today;
  return stripDays(today).includes(d) ? d : 'later';
}

export const isLate = (t: Task, today: Day) => isOpen(t) && ((!!t.due && t.due < today) || (!!t.scheduled && t.scheduled < today));

const rank = { high: 0, normal: 1, low: 2 };

export function compareTasks(a: Task, b: Task): number {
  if (a.sortOrder !== undefined || b.sortOrder !== undefined) {
    const d = (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity);
    if (d && !Number.isNaN(d)) return d;
  }
  return rank[a.priority] - rank[b.priority]
    || (a.due ?? a.scheduled ?? '9').localeCompare(b.due ?? b.scheduled ?? '9')
    || a.file.localeCompare(b.file);
}

export class BadRule extends Error {}

const asDay = (compact: string) => `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;

/** First date of the rule after both the current date and today. */
export function nextOccurrence(t: Task, today: Day): Day | undefined {
  if (!t.recurrence) return undefined;
  const current = t.scheduled ?? t.due ?? today;
  // rrule ships as CommonJS; bundlers and Node expose it differently.
  const { RRule } = ((rrule as unknown as { default?: typeof rrule }).default ?? rrule) as typeof rrule;
  const text = t.recurrence.toUpperCase();
  const own = /DTSTART[^:\n]*:(\d{8})/.exec(text)?.[1];
  const first = own ? asDay(own) : [...t.completeInstances, current].sort()[0]!;
  const skip = new Set([...text.matchAll(/EXDATE[^:\n]*:([^\s]+)/g)].flatMap((m) => m[1]!.split(',').map(asDay)));
  const rule = /FREQ=[^\s]*|[A-Z]+=[^\s]*;FREQ=[^\s]*/.exec(text.replace(/DTSTART[^:\n]*:[^;\s]*;?/, ''))?.[0];
  if (!rule) throw new BadRule(t.recurrence);
  try {
    const all = new RRule({ ...RRule.parseString(rule), dtstart: toUtc(first) });
    let next = all.after(toUtc(current > today ? current : today), false);
    for (let i = 0; next && skip.has(fromUtc(next)) && i < 1000; i++) next = all.after(next, false);
    return next ? fromUtc(next) : undefined;
  } catch { throw new BadRule(t.recurrence); }
}

export type Edit = (text: string) => string;
const set = (text: string, fields: Record<string, Parameters<typeof setField>[2]>) =>
  Object.entries(fields).reduce((x, [k, v]) => setField(x, k, v), text);

/** Moves a date but keeps a time of day behind it. A reminder on the same day comes along. */
export const setDay = (text: string, key: 'scheduled' | 'due', to: Day | undefined) => {
  const f = readFields(text);
  const from = day(f[key]);
  const remind = at(f.remindAt);
  // A reminder belongs to the day of work, and to the deadline only if there is no such day.
  if (remind && from && from !== to && remind.startsWith(from) && (key === 'scheduled' || !day(f.scheduled))) {
    text = setField(text, 'remindAt', to && to + remind.slice(10));
  }
  const time = /^\d{4}-\d\d-\d\d(T.*)$/.exec(String(readFields(text)[key] ?? ''))?.[1] ?? '';
  return setField(text, key, to && to + time);
};

/** Plans a task and counts how often it was pushed to a later day. */
export const plan = (text: string, to: Day | undefined) => {
  const f = readFields(text);
  const from = day(f.scheduled);
  const later = f.status !== 'waiting' && from && (!to || to > from);
  return setDay(later ? setField(text, 'postponed', (Number(f.postponed) || 0) + 1) : text, 'scheduled', to);
};

const NOT_WAITING = { waitingFor: undefined, waitingSince: undefined };

export function finish(text: string, file: string, today: Day): string {
  const t = parseTask(file, text)!;
  const f = readFields(text);
  const next = nextOccurrence(t, today);
  if (next) {
    const current = t.scheduled ?? t.due ?? today;
    let out = set(text, { status: 'open', postponed: undefined, ...NOT_WAITING, complete_instances: t.completeInstances.includes(current) ? entries(f.complete_instances) : [...entries(f.complete_instances), current] });
    // The reminder keeps its distance to the day, so it moves here and not with either date.
    const remind = t.remindAt && addDays(t.remindAt.slice(0, 10), daysBetween(current, next)) + t.remindAt.slice(10);
    if (t.scheduled || !t.due) out = setDay(out, 'scheduled', next);
    if (t.due) out = setDay(out, 'due', addDays(t.due, daysBetween(current, next)));
    return remind ? setField(out, 'remindAt', remind) : out;
  }
  return set(text, { status: 'done', completedDate: today, ...NOT_WAITING });
}

export const reopen: Edit = (text) => set(text, { status: 'open', completedDate: undefined });
export const cancel = (text: string, today: Day) => set(text, { status: 'cancelled', completedDate: today, needsReview: undefined, ...NOT_WAITING });
export const makeMine: Edit = (text) => set(text, { status: 'open', needsReview: undefined, completedDate: undefined, ...NOT_WAITING });
export const waitFor = (text: string, today: Day, who?: string) => {
  const f = readFields(text);
  return set(text, {
    status: 'waiting', completedDate: undefined, needsReview: undefined,
    waitingSince: f.status === 'waiting' && f.waitingSince ? String(f.waitingSince) : today,
    // A past working day would otherwise turn into an overdue follow-up.
    ...(f.status !== 'waiting' && day(f.scheduled) && day(f.scheduled)! <= today ? { scheduled: undefined } : {}),
    ...(who === undefined ? {} : { waitingFor: who || undefined }),
  });
};
/** The name a file uses for its labels. An old file keeps the old one, so that the app never changes more than asked. */
export const labelField = (f: Record<string, unknown>) => (Array.isArray(f.labels) || list(f.labels).length || !('projects' in f) ? 'labels' : 'projects');
export const hasLabel = (t: Task, name: string | undefined) => (name ? t.projects.some((p) => linkName(p) === name) : !t.project);

/** Starts, changes or ends a repetition. Every rule needs a planned day, other programs count from it. */
export const setRecurrence = (text: string, rule: string | undefined, today: Day) => {
  const f = readFields(text);
  const out = setField(text, 'recurrence', rule);
  return rule && !day(f.scheduled) ? setField(out, 'scheduled', day(f.due) ?? firstDay(rule, today)) : out;
};
export const setArea = (text: string, name: string, on: boolean) => {
  const rest = entries(readFields(text).contexts).filter((c) => entryName(c) !== name);
  return setField(text, 'contexts', on ? [...rest, name] : rest);
};

export const setProject = (text: string, name: string | undefined) => {
  const f = readFields(text);
  const field = labelField(f);
  const old = entries(f[field]);
  // The first entry with a name is the one the app shows and replaces.
  const first = old.findIndex((e) => entryName(e) !== undefined);
  const stay = [...old.keys()].filter((i) => i !== first && (name === undefined || entryName(old[i]) !== name));
  const rest = stay.map((i) => old[i]);
  const same = first >= 0 && entryName(old[first]) === name;
  if (name !== undefined) return setField(text, field, [same ? old[first] : `[[${name}]]`, ...rest], { where: [same ? first : undefined, ...stay] });
  // With the old field still there, `labels` stays as an empty list: otherwise the old value would show again.
  return setField(text, field, rest, { where: stay, keepEmpty: field === 'labels' && 'labels' in f && 'projects' in f });
};

/** Characters the brain does not allow in file names. */
export const fileTitle = (title: string) =>
  title.replace(/[\u0000-\u001f/\\:*?"<>|#[\]^_]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '') || 'Task';

export interface NewTask {
  title: string; project?: string; due?: Day; scheduled?: Day; remindAt?: Moment; priority?: Priority;
  status?: Status; waitingFor?: string; areas?: string[]; recurrence?: string; needsReview?: boolean; source?: string; steps?: Step[]; notes?: string;
}

export function newTaskText(n: NewTask, now: string): string {
  const q = JSON.stringify;
  return [
    '---', 'type: Task', `title: ${q(n.title)}`, `status: ${n.status ?? 'open'}`, `priority: ${n.priority ?? 'normal'}`,
    ...(n.due ? [`due: ${n.due}`] : []), ...(n.scheduled ? [`scheduled: ${n.scheduled}`] : []), ...(n.remindAt ? [`remindAt: ${n.remindAt}`] : []),
    ...(n.recurrence ? [`recurrence: ${q(n.recurrence)}`] : []),
    ...(n.status === 'done' ? [`completedDate: ${now.slice(0, 10)}`] : []),
    ...(n.status === 'waiting' ? [...(n.waitingFor ? [`waitingFor: ${q(n.waitingFor)}`] : []), `waitingSince: ${now.slice(0, 10)}`] : []),
    ...(n.project ? ['labels:', `  - ${q(`[[${n.project}]]`)}`] : []),
    ...(n.areas?.length ? ['contexts:', ...n.areas.map((a) => `  - ${q(a)}`)] : []),
    ...(n.needsReview ? ['needsReview: true'] : []),
    ...(n.source ? [`source: ${q(n.source)}`] : []),
    `dateCreated: ${now}`, `dateModified: ${now}`, '---', '',
    '## Steps', '', ...(n.steps?.length ? [...n.steps.map((s) => `- [${s.done ? 'x' : ' '}] ${s.text}`), ''] : []),
    '## Notes', '', ...(n.notes?.trim() ? [cleanNotes(n.notes), ''] : []),
  ].join('\n');
}

import { type Day, type Moment, isDay, isMoment, stripDays } from './dates';
import { BrokenFile, type Step, cleanNotes, readFields, readNotes, readSteps } from './document';

export const STATUSES = ['open', 'in-progress', 'waiting', 'done', 'cancelled'] as const;
export type Status = (typeof STATUSES)[number];
export type Priority = 'low' | 'normal' | 'high';

export interface Task {
  /** file name, the identity of a task */
  file: string;
  title: string;
  status: Status;
  priority: Priority;
  /** the deadline */
  due?: Day;
  /** the day the user wants to work on it */
  scheduled?: Day;
  /** when the app should speak up, in local time */
  remindAt?: Moment;
  /** the first label, without brackets */
  project?: string;
  /** `labels` in the file, or `projects` in older files, as written there */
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
  /** written by someone else and not looked at yet */
  needsReview: boolean;
  sortOrder?: number;
  /** how often it was moved to a later day */
  postponed: number;
  steps: Step[];
  notes: string;
}

export type ProblemReason = 'no-frontmatter' | 'invalid-yaml' | 'invalid-status' | 'missing-title' | 'other-type' | 'unreadable' | 'conflict-copy';
export class BrokenTask extends Error {
  constructor(readonly reason: ProblemReason) { super(reason); }
}

// ---------- reading values ----------

const isEmpty = (v: unknown) => v === undefined || v === null || v === '';
export const asText = (v: unknown): string | undefined => (isEmpty(v) ? undefined : String(v));
export const asDay = (v: unknown): Day | undefined => { const s = asText(v)?.slice(0, 10); return isDay(s) ? s : undefined; };
export const asMoment = (v: unknown): Moment | undefined => { const s = asText(v)?.slice(0, 16).replace(' ', 'T'); return isMoment(s) ? s : undefined; };
/** All words in a list, however deep they are. An object is none. */
const asTexts = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.flat(3).filter((x) => x !== null && typeof x !== 'object').map(String);
  return isEmpty(v) || typeof v === 'object' ? [] : [String(v)];
};
/** The entries of a list as the file holds them, for changing one without touching the others. */
export const entriesOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : isEmpty(v) ? [] : [v]);

/** `[[folder/Name|Alias]]` becomes `Name`. */
export function linkName(s: string): string {
  const inside = /^\[\[([^\]|#]+)/.exec(s.trim())?.[1] ?? s;
  return inside.split('/').at(-1)!.trim().replace(/\.md$/i, '');
}
/** The name in one entry of a list. YAML reads an unquoted `- [[Name]]` as a list in a list. */
export const entryName = (v: unknown): string | undefined => { const words = asTexts([v]); return words.length ? linkName(words.join(', ')) : undefined; };

/** The field a file uses for its labels. An older file keeps `projects`, so that no more changes than was asked for. */
export const labelField = (f: Record<string, unknown>): 'labels' | 'projects' =>
  Array.isArray(f.labels) || asTexts(f.labels).length || !('projects' in f) ? 'labels' : 'projects';

/** Undefined for notes that are something else than a task. */
export function parseTask(file: string, text: string): Task | undefined {
  let f: Record<string, unknown>;
  try { f = readFields(text); } catch (e) { throw new BrokenTask(e instanceof BrokenFile ? e.reason : 'unreadable'); }
  const known = STATUSES.includes(f.status as Status);
  const types = asTexts(f.type).map((t) => linkName(t).toLowerCase());
  if (types.length && !types.includes('task')) {
    if (known) throw new BrokenTask('other-type');
    return undefined;
  }
  const title = asText(f.title);
  if (!title) throw new BrokenTask('missing-title');
  if (!known) throw new BrokenTask('invalid-status');

  const status = f.status as Status;
  const scheduled = asDay(f.scheduled);
  const projects = asTexts(f[labelField(f)]);
  const completeInstances = asTexts(f.complete_instances).map((d) => d.slice(0, 10)).filter(isDay);
  const waitingFor = asText(f.waitingFor);
  let remindAt = asMoment(f.remindAt);
  if (remindAt && f.recurrence && scheduled) {
    // A program that does not know the reminder has finished this occurrence and moved the day: the reminder is for the next one.
    const rang = remindAt.slice(0, 10);
    if (scheduled > rang && completeInstances.includes(rang)) remindAt = scheduled + remindAt.slice(10);
  }
  return {
    file, title, status, scheduled, remindAt, projects, completeInstances,
    priority: f.priority === 'high' || f.priority === 'low' ? f.priority : 'normal',
    due: asDay(f.due),
    project: projects[0] ? linkName(projects[0]) : undefined,
    areas: asTexts(f.contexts).map(linkName),
    waitingFor: waitingFor && /^\s*\[\[/.test(waitingFor) ? linkName(waitingFor) : waitingFor,
    waitingSince: asDay(f.waitingSince) ?? (status === 'waiting' ? asDay(f.dateCreated) : undefined),
    source: asText(f.source),
    recurrence: asText(f.recurrence),
    completedDate: asDay(f.completedDate),
    dateCreated: asText(f.dateCreated),
    needsReview: f.needsReview === true,
    sortOrder: !isEmpty(f.sortOrder) && Number.isFinite(Number(f.sortOrder)) ? Number(f.sortOrder) : undefined,
    postponed: Number.isFinite(Number(f.postponed)) ? Number(f.postponed ?? 0) : 0,
    steps: readSteps(text),
    notes: readNotes(text),
  };
}

// ---------- questions about a task ----------

export const isOpen = (t: Task) => t.status === 'open' || t.status === 'in-progress' || t.status === 'waiting';
/** The reminder has come and nobody has reacted yet. */
export const isRinging = (t: Task, now: Moment) => isOpen(t) && !!t.remindAt && t.remindAt <= now;
export const isLate = (t: Task, today: Day) => isOpen(t) && [t.due, t.scheduled].some((d) => !!d && d < today);
export const hasLabel = (t: Task, name: string | undefined) => (name ? t.projects.some((p) => linkName(p) === name) : !t.project);

export type Bucket = Day | 'later';
/** Every open task is in exactly one bucket, so nothing can disappear from view. */
export function bucketOf(t: Task, today: Day): Bucket {
  if (t.due && t.due <= today) return today;
  const day = t.scheduled ?? t.due;
  if (!day) return 'later';
  if (day <= today) return today;
  return stripDays(today).includes(day) ? day : 'later';
}

const RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };
/** An order made by hand counts first, then importance, then the date. */
export function compareTasks(a: Task, b: Task): number {
  const [x, y] = [a.sortOrder ?? Infinity, b.sortOrder ?? Infinity];
  if (x !== y) return x < y ? -1 : 1;
  const date = (t: Task) => t.due ?? t.scheduled ?? '9';
  return RANK[a.priority] - RANK[b.priority] || date(a).localeCompare(date(b)) || a.file.localeCompare(b.file);
}

// ---------- new files ----------

/** Without the characters that are not allowed in file names or links. */
export const fileTitle = (title: string): string =>
  title.replace(/[\u0000-\u001f/\\:*?"<>|#[\]^_]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '') || 'Task';

export interface NewTask {
  title: string;
  project?: string;
  due?: Day;
  scheduled?: Day;
  remindAt?: Moment;
  priority?: Priority;
  status?: Status;
  waitingFor?: string;
  areas?: string[];
  recurrence?: string;
  needsReview?: boolean;
  source?: string;
  steps?: Step[];
  notes?: string;
}

export function newTaskText(n: NewTask, now: string): string {
  const q = JSON.stringify;
  const today = now.slice(0, 10);
  const status = n.status ?? 'open';
  const fields: [name: string, value: string | false | undefined][] = [
    ['type', 'Task'],
    ['title', q(n.title)],
    ['status', status],
    ['priority', n.priority ?? 'normal'],
    ['due', n.due],
    ['scheduled', n.scheduled],
    ['remindAt', n.remindAt],
    ['recurrence', n.recurrence && q(n.recurrence)],
    ['completedDate', status === 'done' && today],
    ['waitingFor', status === 'waiting' && n.waitingFor && q(n.waitingFor)],
    ['waitingSince', status === 'waiting' && today],
    ['labels', n.project && `\n  - ${q(`[[${n.project}]]`)}`],
    ['contexts', n.areas?.map((a) => `\n  - ${q(a)}`).join('')],
    ['needsReview', n.needsReview && 'true'],
    ['source', n.source && q(n.source)],
    ['dateCreated', now],
    ['dateModified', now],
  ];
  const head = fields.filter(([, v]) => v).map(([name, v]) => `${name}:${(v as string).startsWith('\n') ? '' : ' '}${v}`);
  const steps = (n.steps ?? []).map((s) => `- [${s.done ? 'x' : ' '}] ${s.text}`);
  const notes = n.notes?.trim() ? cleanNotes(n.notes) : '';
  const section = (name: string, body: string) => `\n## ${name}\n${body && `\n${body}\n`}`;
  return `---\n${head.join('\n')}\n---\n${section('Steps', steps.join('\n'))}${section('Notes', notes)}`;
}

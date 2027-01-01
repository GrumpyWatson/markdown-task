import { type Day, addDays, daysBetween, isWeekend, stripDays } from './dates';
import type { Flow } from './flows';
import { type Task, bucketOf, hasLabel, isOpen } from './task';

/** Fixed rules only. Every suggestion carries what is needed to explain it. */
export type Suggestion = { id: string; file?: string } & (
  | { rule: 'overdue'; task: Task }
  | { rule: 'follow-up'; task: Task; days: number }
  | { rule: 'postponed'; task: Task; times: number }
  | { rule: 'flow'; task: Task; flow: Flow }
  | { rule: 'full-day'; task: Task; day: Day; count: number; to: Day }
  | { rule: 'no-next-step'; project: string });

export const FULL_DAY = 6;
export const LONG_WAIT = 5;
const OFTEN = 3;
const SHOWN = 3;

/** Someone owes the user something, and the agreed day has come, or without one `after` days are over. 0 means never. */
export function isChasing(t: Task, today: Day, after: number): boolean {
  if (t.status !== 'waiting') return false;
  if (t.scheduled) return t.scheduled <= today;
  return after > 0 && !!t.waitingSince && daysBetween(t.waitingSince, today) >= after;
}

const skipWeekend = (day: Day): Day => (isWeekend(day) ? skipWeekend(addDays(day, 1)) : day);
/** `n` days on, but never on a weekend. */
export const workdayIn = (today: Day, n: number): Day => skipWeekend(addDays(today, n));

/** Still open from an earlier day, or past its deadline without a later plan. */
export const isLeftOver = (t: Task, today: Day): boolean => {
  const day = t.scheduled ?? t.due;
  return (t.status === 'open' || t.status === 'in-progress') && !t.needsReview && !!day && day < today;
};

/** Short words say too little about what something is about. */
const longWords = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 7);

/** The only flow that shares a word with the title, unless the task was made from it. */
export function matchFlow(t: Task, flows: readonly Flow[]): Flow | undefined {
  const words = new Set(longWords(t.title));
  const [hit, another] = flows.filter((f) => longWords(f.name).some((w) => words.has(w)));
  return hit && !another && t.source !== `[[${hit.name}]]` ? hit : undefined;
}

export function suggest(tasks: readonly Task[], today: Day, declined: ReadonlySet<string>, { flows = [], activeProjects = [] }: { flows?: readonly Flow[]; activeProjects?: readonly string[] } = {}): Suggestion[] {
  const open = tasks.filter((t) => isOpen(t) && !t.needsReview);
  const mine = open.filter((t) => t.status !== 'waiting');
  const all: Suggestion[] = [];
  const about = (task: Task) => ({ file: task.file, task });

  for (const t of mine) if (t.due && t.due < today && t.scheduled && t.scheduled > today) all.push({ id: `overdue:${t.file}`, rule: 'overdue', ...about(t) });
  for (const t of open) if (isChasing(t, today, LONG_WAIT)) all.push({ id: `follow-up:${t.file}`, rule: 'follow-up', ...about(t), days: t.waitingSince ? daysBetween(t.waitingSince, today) : 0 });
  for (const t of mine) if (t.postponed >= OFTEN && !t.steps.length) all.push({ id: `postponed:${t.file}`, rule: 'postponed', ...about(t), times: t.postponed });
  for (const day of stripDays(today)) {
    const planned = mine.filter((t) => bucketOf(t, today) === day);
    if (planned.length < FULL_DAY) continue;
    // Only something without a deadline may move, the least important first.
    const movable = planned.filter((t) => !t.due && t.priority !== 'high' && !t.recurrence).reverse();
    const task = movable.find((t) => t.priority === 'low') ?? movable[0];
    const to = Array.from({ length: 15 }, (_, i) => addDays(day, i + 1)).find((d) => !isWeekend(d) && mine.filter((t) => (t.scheduled ?? t.due) === d).length < FULL_DAY - 1);
    if (task && to) all.push({ id: `full-day:${day}:${task.file}`, rule: 'full-day', ...about(task), day, count: planned.length, to });
  }
  for (const t of mine) {
    const flow = t.steps.length ? undefined : matchFlow(t, flows);
    if (flow) all.push({ id: `flow:${t.file}`, rule: 'flow', ...about(t), flow });
  }
  for (const project of activeProjects) if (!tasks.some((t) => isOpen(t) && hasLabel(t, project))) all.push({ id: `no-next-step:${project}`, rule: 'no-next-step', project });

  // One suggestion per task at a time.
  const files = new Set<string>();
  return all.filter((s) => {
    if (declined.has(s.id) || (s.file && files.has(s.file))) return false;
    if (s.file) files.add(s.file);
    return true;
  }).slice(0, SHOWN);
}

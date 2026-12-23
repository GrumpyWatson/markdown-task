import { type Day, addDays, daysBetween, stripDays, weekday } from './dates';
import type { Flow } from './flows';
import { type Task, bucketOf, isOpen, linkName } from './task';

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

/** Someone owes the user something and the agreed day has come, or without one it has been `after` days. 0 means never. */
export const isChasing = (t: Task, today: Day, after: number) =>
  t.status === 'waiting' && (t.scheduled ? t.scheduled <= today : after > 0 && !!t.waitingSince && daysBetween(t.waitingSince, today) >= after);

/** `n` days on, but never on a weekend. */
export const workdayIn = (today: Day, n: number): Day => {
  let d = addDays(today, n);
  while (weekday(d) % 6 === 0) d = addDays(d, 1);
  return d;
};

/** Planned for an earlier day, or past its deadline without a later plan, and still open. */
export const isLeftOver = (t: Task, today: Day) =>
  (t.status === 'open' || t.status === 'in-progress') && !t.needsReview && (t.scheduled ? t.scheduled < today : !!t.due && t.due < today);

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 7);

export function matchFlow(t: Task, flows: Flow[]): Flow | undefined {
  const mine = new Set(words(t.title));
  const hits = flows.filter((f) => words(f.name).some((w) => mine.has(w)));
  return hits.length === 1 && `[[${hits[0]!.name}]]` !== t.source ? hits[0] : undefined;
}

export function suggest(tasks: Task[], today: Day, declined: ReadonlySet<string>, o: { flows?: Flow[]; activeProjects?: string[] } = {}): Suggestion[] {
  const open = tasks.filter((t) => isOpen(t) && !t.needsReview);
  const mine = open.filter((t) => t.status !== 'waiting');
  const out: Suggestion[] = [];
  const add = (s: Suggestion) => { if (!declined.has(s.id)) out.push(s); };

  for (const t of mine) {
    if (t.due && t.due < today && t.scheduled && t.scheduled > today) add({ id: `overdue:${t.file}`, file: t.file, rule: 'overdue', task: t });
  }
  for (const t of open) {
    const days = t.waitingSince ? daysBetween(t.waitingSince, today) : 0;
    if (isChasing(t, today, LONG_WAIT)) add({ id: `follow-up:${t.file}`, file: t.file, rule: 'follow-up', task: t, days });
  }
  for (const t of mine) {
    if (t.postponed >= 3 && !t.steps.length) add({ id: `postponed:${t.file}`, file: t.file, rule: 'postponed', task: t, times: t.postponed });
  }
  const strip = stripDays(today);
  const on = (d: Day) => mine.filter((t) => bucketOf(t, today) === d);
  for (const d of strip) {
    const list = on(d);
    if (list.length < FULL_DAY) continue;
    // Only something without a deadline may move, the least important first.
    const task = [...list].reverse().sort((a, b) => Number(b.priority === 'low') - Number(a.priority === 'low')).find((t) => !t.due && t.priority !== 'high' && !t.recurrence);
    let to = addDays(d, 1);
    for (let i = 0; i < 14 && (weekday(to) % 6 === 0 || mine.filter((t) => (t.scheduled ?? t.due) === to).length >= FULL_DAY - 1); i++) to = addDays(to, 1);
    if (task && weekday(to) % 6 !== 0) add({ id: `full-day:${d}:${task.file}`, file: task.file, rule: 'full-day', task, day: d, count: list.length, to });
  }
  for (const t of mine) {
    const flow = t.steps.length ? undefined : matchFlow(t, o.flows ?? []);
    if (flow) add({ id: `flow:${t.file}`, file: t.file, rule: 'flow', task: t, flow });
  }
  for (const project of o.activeProjects ?? []) {
    if (!tasks.some((t) => isOpen(t) && t.projects.some((p) => linkName(p) === project))) add({ id: `no-next-step:${project}`, rule: 'no-next-step', project });
  }
  const used = new Set<string>();
  return out.filter((s) => !s.file || (!used.has(s.file) && used.add(s.file))).slice(0, 3);
}

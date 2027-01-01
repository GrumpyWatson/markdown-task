import { type Day, addDays, daysBetween } from '../../core/dates';
import { parseQuickEntry } from '../../core/quick-entry';
import { type Bucket, type Task, bucketOf, hasLabel, isOpen } from '../../core/task';
import { withoutSlash } from '../parts/entry';

/** What the middle of the window shows. This file knows which tasks belong there, and nothing about drawing. */
export type View =
  | { kind: 'day'; day: Bucket }
  | { kind: 'waiting' | 'review' | 'week' | 'board' | 'flows' | 'outside' }
  | { kind: 'trash'; done: boolean }
  | { kind: 'area'; name: string }
  | { kind: 'project'; name: string | undefined };

export const BOARD = ['open', 'in-progress', 'waiting', 'done'] as const;
export type BoardStatus = (typeof BOARD)[number];
export interface Column { items: Task[]; day?: Day; status?: BoardStatus }

/** Something the user can do now, neither waiting nor finished. */
export const isActive = (t: Task): boolean => t.status === 'open' || t.status === 'in-progress';

export interface Scene {
  tasks: Task[];
  today: Day;
  /** undecided tasks are kept apart in the inbox */
  inbox: boolean;
  /** changed by others since the user last looked */
  outside: Task[];
  weekStart: Day;
}
const decided = (s: Scene) => (t: Task) => !(s.inbox && t.needsReview);
const TRASH_LIMIT = 300;
const WORKDAYS = 5;
const DONE_DAYS = 7;

/** The tasks of a view that is a plain list. */
function listOf(view: View, s: Scene): Task[] {
  const { tasks, today } = s;
  const calm = decided(s);
  const finishedToday = (t: Task) => t.status === 'done' && t.completedDate === today;
  const current = (t: Task) => isOpen(t) || finishedToday(t);
  switch (view.kind) {
    case 'day': return tasks.filter((t) => ((isActive(t) && calm(t)) || finishedToday(t)) && bucketOf(t, today) === view.day);
    case 'waiting': return tasks.filter((t) => t.status === 'waiting' && calm(t));
    case 'review': return tasks.filter((t) => t.needsReview && isOpen(t));
    case 'outside': return tasks.filter((t) => s.outside.includes(t));
    case 'area': return tasks.filter((t) => t.areas.includes(view.name) && current(t));
    case 'project': return tasks.filter((t) => hasLabel(t, view.name) && current(t));
    case 'trash': return tasks
      .filter((t) => t.status === (view.done ? 'done' : 'cancelled'))
      .sort((a, b) => (b.completedDate ?? '').localeCompare(a.completedDate ?? '') || b.file.localeCompare(a.file))
      .slice(0, TRASH_LIMIT);
    default: return [];
  }
}

/** The day a task stands on in a calendar: what is late stands on today. */
export const plannedDay = (t: Task, today: Day): Day | undefined => (bucketOf(t, today) === today ? today : t.scheduled ?? t.due);

function weekColumns(s: Scene): Column[] {
  const active = s.tasks.filter((t) => isActive(t) && decided(s)(t));
  return Array.from({ length: 7 }, (_, i) => addDays(s.weekStart, i))
    .map((day) => ({ day, items: active.filter((t) => plannedDay(t, s.today) === day) }))
    // A weekend only shows up when there is something on it.
    .filter((c, i) => i < WORKDAYS || c.items.length > 0 || c.day === s.today);
}
function boardColumns(s: Scene): Column[] {
  const recent = (t: Task) => t.status !== 'done' || (!!t.completedDate && daysBetween(t.completedDate, s.today) < DONE_DAYS);
  return BOARD.map((status) => ({ status, items: s.tasks.filter((t) => t.status === status && decided(s)(t) && recent(t)) }));
}

export interface Listing {
  searching: boolean;
  /** empty unless the view has columns */
  columns: Column[];
  /** every task on screen, in the order of the arrow keys */
  list: Task[];
  /** rows with steps and an order of their own; columns have neither */
  rows: boolean;
}
/** What is on screen. `wanted` is the text to search for. */
export function listing(view: View, scene: Scene, wanted: string): Listing {
  const hits = wanted.length > 1 ? scene.tasks.filter((t) => isOpen(t) && t.title.toLowerCase().includes(wanted)) : [];
  if (hits.length) return { searching: true, columns: [], list: hits, rows: true };
  const columns = view.kind === 'week' ? weekColumns(scene) : view.kind === 'board' ? boardColumns(scene) : [];
  const split = columns.length > 0;
  return { searching: false, columns, list: split ? columns.flatMap((c) => c.items) : listOf(view, scene), rows: !split && view.kind !== 'flows' };
}

/** While a day is open the entry field understands dates and labels, so only the title is searched for. */
export function searchText(view: View, typed: string, known: { projects: string[]; people: string[]; areas: string[]; today: Day }): string {
  const text = view.kind === 'day' && typed.trim() ? parseQuickEntry(withoutSlash(typed), known.projects, known.today, [], known.people, known.areas).title : typed;
  return text.trim().toLowerCase();
}

/** The list in which a task can be found. */
export const homeOf = (t: Task, today: Day): View => (t.status === 'waiting' ? { kind: 'waiting' } : { kind: 'day', day: bucketOf(t, today) });

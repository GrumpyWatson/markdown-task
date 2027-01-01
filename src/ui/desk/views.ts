import { type Day, addDays, daysBetween, monthDays } from '../../core/dates';
import { parseQuickEntry } from '../../core/quick-entry';
import { readSort, sortTasks } from '../../core/table';
import { type Bucket, type Task, bucketOf, hasLabel, isOpen } from '../../core/task';
import { withoutSlash } from '../parts/entry';

/** What the middle of the window shows. This file knows which tasks belong there, and nothing about drawing. */
export type View =
  | { kind: 'day'; day: Bucket }
  | { kind: 'waiting' | 'review' | 'week' | 'month' | 'board' | 'table' | 'flows' | 'outside' }
  | { kind: 'trash'; done: boolean }
  | { kind: 'area'; name: string }
  | { kind: 'project'; name: string | undefined };

export const BOARD = ['open', 'in-progress', 'waiting', 'done'] as const;
export type BoardStatus = (typeof BOARD)[number];
export interface Column { items: Task[]; day?: Day; status?: BoardStatus }
/** A day of the month. It shows all of its tasks, or the first ones and how many `more` there are. */
export interface Cell { day: Day; items: Task[]; more: number; /** it was unfolded and can be folded again */ unfolded: boolean }

export const TABLE_SHOWS = ['open', 'done', 'all'] as const;
export type TableShow = (typeof TABLE_SHOWS)[number];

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
  month: Day;
  /** the day of the month that shows all of its tasks */
  unfolded?: Day;
  table: { show: TableShow; sort: string; lang: string };
}
const decided = (s: Scene) => (t: Task) => !(s.inbox && t.needsReview);
const TRASH_LIMIT = 300;
const WORKDAYS = 5;
const DONE_DAYS = 7;
/** Lines that fit into a day of the month. */
const CELL = 3;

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
    case 'table': return sortTasks(tasks.filter((t) => inTable(t, s.table.show, finishedToday(t))), readSort(s.table.sort), s.table.lang);
    default: return [];
  }
}
/** Deleted tasks are only in the trash. What was finished today stays among the open ones, like in the lists. */
function inTable(t: Task, show: TableShow, finishedToday: boolean): boolean {
  if (show === 'done') return t.status === 'done';
  return t.status !== 'cancelled' && (show === 'all' || isOpen(t) || finishedToday);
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
/** Open tasks stand on their planned day, finished ones on the day they were ticked off, so the past is not empty. */
function monthCells(s: Scene): Cell[] {
  const active = s.tasks.filter((t) => isActive(t) && decided(s)(t));
  const done = s.tasks.filter((t) => t.status === 'done');
  return monthDays(s.month).map((day) => {
    const all = [...active.filter((t) => plannedDay(t, s.today) === day), ...done.filter((t) => t.completedDate === day)];
    const fits = all.length <= CELL;
    if (fits || s.unfolded === day) return { day, items: all, more: 0, unfolded: !fits };
    // The last line says how many are missing.
    return { day, items: all.slice(0, CELL - 1), more: all.length - CELL + 1, unfolded: false };
  });
}
function boardColumns(s: Scene): Column[] {
  const recent = (t: Task) => t.status !== 'done' || (!!t.completedDate && daysBetween(t.completedDate, s.today) < DONE_DAYS);
  return BOARD.map((status) => ({ status, items: s.tasks.filter((t) => t.status === status && decided(s)(t) && recent(t)) }));
}

export interface Listing {
  searching: boolean;
  /** how the middle is drawn; what was searched for is always in rows */
  layout: 'rows' | 'columns' | 'month' | 'table' | 'flows';
  /** the week or the board, otherwise empty */
  columns: Column[];
  /** the days of the month, otherwise empty */
  cells: Cell[];
  /** every task on screen, in the order of the arrow keys */
  list: Task[];
  /** rows with steps and an order of their own, which nothing else has */
  rows: boolean;
}
/** What is on screen. `wanted` is the text to search for. */
export function listing(view: View, scene: Scene, wanted: string): Listing {
  const hits = wanted.length > 1 ? scene.tasks.filter((t) => isOpen(t) && t.title.toLowerCase().includes(wanted)) : [];
  const show = (layout: Listing['layout'], list: Task[], parts: Partial<Listing> = {}): Listing =>
    ({ searching: false, layout, columns: [], cells: [], list, rows: layout === 'rows', ...parts });
  if (hits.length) return show('rows', hits, { searching: true });
  switch (view.kind) {
    case 'week': case 'board': {
      const columns = view.kind === 'week' ? weekColumns(scene) : boardColumns(scene);
      return show('columns', columns.flatMap((c) => c.items), { columns });
    }
    case 'month': {
      const cells = monthCells(scene);
      return show('month', cells.flatMap((c) => c.items), { cells });
    }
    case 'table': return show('table', listOf(view, scene));
    case 'flows': return show('flows', []);
    default: return show('rows', listOf(view, scene));
  }
}

/** While a day is open the entry field understands dates and labels, so only the title is searched for. */
export function searchText(view: View, typed: string, known: { projects: string[]; people: string[]; areas: string[]; today: Day }): string {
  const text = view.kind === 'day' && typed.trim() ? parseQuickEntry(withoutSlash(typed), known.projects, known.today, [], known.people, known.areas).title : typed;
  return text.trim().toLowerCase();
}

/** The list in which a task can be found. */
export function homeOf(t: Task, today: Day): View {
  if (t.status === 'done' && t.completedDate !== today) return { kind: 'trash', done: true };
  return t.status === 'waiting' ? { kind: 'waiting' } : { kind: 'day', day: bucketOf(t, today) };
}

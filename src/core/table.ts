import { STATUSES, type Task, linkName } from './task';

/** Everything the table can show, in the order it is offered. */
export const COLUMNS = [
  'title', 'status', 'labels', 'areas', 'priority', 'scheduled', 'due', 'waitingFor',
  'remindAt', 'recurrence', 'steps', 'notes', 'created', 'completed', 'source', 'file',
] as const;
export type Column = (typeof COLUMNS)[number];
export const DEFAULT_COLUMNS: readonly Column[] = ['title', 'status', 'labels', 'priority', 'scheduled', 'due'];

const isColumn = (name: string): name is Column => (COLUMNS as readonly string[]).includes(name);

/** The chosen columns in their order. What is unknown or repeated is left out, and the title is always there. */
export function readColumns(saved: readonly string[]): Column[] {
  const chosen = [...new Set(saved.filter(isColumn))];
  if (!chosen.length) return [...DEFAULT_COLUMNS];
  return chosen.includes('title') ? chosen : ['title', ...chosen];
}

/** Puts a column in front of another one, or behind it. */
export function moveColumn(columns: readonly Column[], column: Column, target: Column, behind: boolean): Column[] {
  if (column === target) return [...columns];
  return columns.filter((c) => c !== column).flatMap((c) => (c !== target ? [c] : behind ? [c, column] : [column, c]));
}

// ---------- sorting ----------

export interface Sort { by: Column; down: boolean }
/** The settings keep a sort as text: `due`, `due:down`, or nothing for the order of the lists. */
export function readSort(text: string): Sort | undefined {
  const [by = '', way] = text.split(':');
  return isColumn(by) ? { by, down: way === 'down' } : undefined;
}
/** What a click on a heading does: up, down, and back to the order of the lists. */
export function nextSort(text: string, by: Column): string {
  const sort = readSort(text);
  if (sort?.by !== by) return by;
  return sort.down ? '' : `${by}:down`;
}

const PRIORITY = { high: 0, normal: 1, low: 2 };
/** What a column is sorted by. Undefined is an empty cell. */
const KEYS: Record<Column, (t: Task) => string | number | undefined> = {
  title: (t) => t.title,
  status: (t) => STATUSES.indexOf(t.status),
  labels: (t) => t.projects.map(linkName).join(', '),
  areas: (t) => t.areas.join(', '),
  priority: (t) => PRIORITY[t.priority],
  scheduled: (t) => t.scheduled,
  due: (t) => t.due,
  waitingFor: (t) => t.waitingFor,
  remindAt: (t) => t.remindAt,
  recurrence: (t) => t.recurrence,
  steps: (t) => (t.steps.length ? t.steps.filter((s) => s.done).length / t.steps.length : undefined),
  notes: (t) => t.notes.trim(),
  created: (t) => t.dateCreated,
  completed: (t) => t.completedDate,
  source: (t) => t.source,
  file: (t) => t.file,
};

/** Empty cells stay at the end either way, and equal ones keep their order. */
export function sortTasks(tasks: readonly Task[], sort: Sort | undefined, lang: string): Task[] {
  if (!sort) return [...tasks];
  const { compare } = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });
  const keyed = tasks.map((task) => ({ task, key: KEYS[sort.by](task) }));
  const isEmpty = ({ key }: { key?: string | number }) => key === undefined || key === '';
  const filled = keyed.filter((k) => !isEmpty(k)).sort((a, b) => {
    const order = typeof a.key === 'number' && typeof b.key === 'number' ? a.key - b.key : compare(String(a.key), String(b.key));
    return sort.down ? -order : order;
  });
  return [...filled, ...keyed.filter(isEmpty)].map((k) => k.task);
}

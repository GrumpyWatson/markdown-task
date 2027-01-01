import { type Task, STATUSES, linkName } from './task';

/** Everything the table can show. */
export const COLUMNS = ['title', 'status', 'labels', 'areas', 'priority', 'scheduled', 'due', 'waitingFor', 'remindAt', 'recurrence', 'steps', 'notes', 'created', 'completed', 'source', 'file'] as const;
export type Column = (typeof COLUMNS)[number];
export const DEFAULT_COLUMNS: readonly Column[] = ['title', 'status', 'labels', 'priority', 'scheduled', 'due'];

const isColumn = (s: string): s is Column => (COLUMNS as readonly string[]).includes(s);

/** The chosen columns in their order. Unknown and repeated names are skipped, and the title is always there. */
export function readColumns(saved: readonly string[]): Column[] {
  const known = [...new Set(saved.filter(isColumn))];
  return known.length === 0 ? [...DEFAULT_COLUMNS] : known.includes('title') ? known : ['title', ...known];
}

/** Puts a column in front of or behind another one. */
export function moveColumn(columns: readonly Column[], column: Column, target: Column, after: boolean): Column[] {
  if (column === target) return [...columns];
  const rest = columns.filter((c) => c !== column);
  rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, column);
  return rest;
}

export interface Sort { by: Column; down: boolean }
/** Kept as text, `due` or `due:down`; empty for the order of the lists. */
export const readSort = (s: string): Sort | undefined => {
  const [by = '', way] = s.split(':');
  return isColumn(by) ? { by, down: way === 'down' } : undefined;
};
/** A click on a heading: up, down, then back to the order of the lists. */
export const nextSort = (now: string, by: Column): string => {
  const s = readSort(now);
  return s?.by !== by ? by : s.down ? '' : `${by}:down`;
};

const RANK = { high: 0, normal: 1, low: 2 };
const value = (t: Task, c: Column): string | number | undefined => {
  switch (c) {
    case 'title': return t.title;
    case 'status': return STATUSES.indexOf(t.status);
    case 'labels': return t.projects.map(linkName).join(', ') || undefined;
    case 'areas': return t.areas.join(', ') || undefined;
    case 'priority': return RANK[t.priority];
    case 'steps': return t.steps.length ? t.steps.filter((s) => s.done).length / t.steps.length : undefined;
    case 'notes': return t.notes.trim() || undefined;
    case 'created': return t.dateCreated;
    case 'completed': return t.completedDate;
    default: return t[c] || undefined;
  }
};

/** Empty cells stay at the end in both directions, equal ones keep their order. */
export function sortTasks(tasks: readonly Task[], sort: Sort | undefined, lang: string): Task[] {
  if (!sort) return [...tasks];
  const text = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });
  const way = sort.down ? -1 : 1;
  return tasks.map((t) => ({ t, v: value(t, sort.by) })).sort((a, b) => {
    if (a.v === undefined || b.v === undefined) return Number(a.v === undefined) - Number(b.v === undefined);
    return way * (typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : text.compare(String(a.v), String(b.v)));
  }).map(({ t }) => t);
}

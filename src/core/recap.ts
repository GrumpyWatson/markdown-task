import { type Day, addDays } from './dates';
import type { Task } from './task';

export interface RecapGroup { project?: string; items: { task: Task; times: number }[] }

/** What was finished in the week that starts on this Monday, by project. A repeating task counts for each time. */
export function recap(tasks: Task[], start: Day): RecapGroup[] {
  const end = addDays(start, 6);
  const within = (d: Day | undefined) => !!d && d >= start && d <= end;
  const groups = new Map<string | undefined, RecapGroup>();
  for (const task of [...tasks].sort((a, b) => (a.completedDate ?? '').localeCompare(b.completedDate ?? '') || a.title.localeCompare(b.title))) {
    // A repeating task notes the planned day of each time it was done.
    const times = (task.status === 'done' && within(task.completedDate) ? 1 : 0) + new Set(task.completeInstances.filter(within)).size;
    if (!times) continue;
    const g = groups.get(task.project) ?? { project: task.project, items: [] };
    g.items.push({ task, times });
    groups.set(task.project, g);
  }
  return [...groups.values()].sort((a, b) => Number(!a.project) - Number(!b.project) || (a.project ?? '').localeCompare(b.project ?? ''));
}

export const recapText = (title: string, groups: RecapGroup[], noProject: string) =>
  [title, ...groups.map((g) => [g.project ?? noProject, ...g.items.map((i) => `- ${i.task.title}${i.times > 1 ? ` (${i.times}×)` : ''}`)].join('\n'))].join('\n\n');

/** ISO week number of the week that starts on this Monday. */
export const weekNumber = (start: Day): number => {
  const thursday = addDays(start, 3);
  const first = `${thursday.slice(0, 4)}-01-01`;
  return Math.floor((Date.parse(thursday) - Date.parse(first)) / 6048e5) + 1;
};

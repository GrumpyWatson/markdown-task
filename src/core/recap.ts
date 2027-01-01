import { type Day, addDays, daysBetween } from './dates';
import type { Task } from './task';

export interface RecapGroup { project?: string; items: { task: Task; times: number }[] }

/** What was finished in the week that starts on this Monday, by label. A repeating task counts for each time. */
export function recap(tasks: readonly Task[], start: Day): RecapGroup[] {
  const end = addDays(start, 6);
  const inWeek = (d: Day | undefined) => !!d && d >= start && d <= end;
  const items = tasks.map((task) => {
    // A repeating task notes the planned day of each time it was done.
    const repeated = new Set(task.completeInstances.filter(inWeek)).size;
    return { task, times: repeated + Number(task.status === 'done' && inWeek(task.completedDate)) };
  }).filter((i) => i.times > 0).sort((a, b) => (a.task.completedDate ?? '').localeCompare(b.task.completedDate ?? '') || a.task.title.localeCompare(b.task.title));
  const groups = new Map<string | undefined, RecapGroup>();
  for (const item of items) {
    const { project } = item.task;
    if (!groups.has(project)) groups.set(project, { project, items: [] });
    groups.get(project)!.items.push(item);
  }
  // What has no label comes last.
  return [...groups.values()].sort((a, b) => Number(!a.project) - Number(!b.project) || (a.project ?? '').localeCompare(b.project ?? ''));
}

export function recapText(title: string, groups: readonly RecapGroup[], noProject: string): string {
  const blocks = groups.map((g) => [g.project ?? noProject, ...g.items.map(({ task, times }) => `- ${task.title}${times > 1 ? ` (${times}×)` : ''}`)].join('\n'));
  return [title, ...blocks].join('\n\n');
}

/** ISO number of the week that starts on this Monday. The Thursday decides the year. */
export function weekNumber(start: Day): number {
  const thursday = addDays(start, 3);
  return Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1;
}

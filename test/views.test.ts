import { describe, expect, it } from 'vitest';
import { meetingLink, minutesTaken, nextEvent, sortEvents } from '../src/core/agenda';
import { recap } from '../src/core/recap';
import { isChasing, isLeftOver, matchFlow, suggest, workdayIn } from '../src/core/suggest';
import type { Task } from '../src/core/task';
import { bucketOf, isRinging } from '../src/core/task';
import { type Scene, type View, homeOf, listing, searchText } from '../src/ui/desk/views';
import { TODAY, like } from './helpers';

const scene = (tasks: Task[], over: Partial<Scene> = {}): Scene => ({ tasks, today: TODAY, inbox: true, outside: [], weekStart: '2026-12-21', month: '2026-12-01', table: { show: 'open', sort: '', lang: 'en' }, ...over });
const titles = (view: View, s: Scene, wanted = '') => listing(view, s, wanted).list.map((t) => t.title);

describe('which tasks a view shows', () => {
  const tasks = [
    like('late', { scheduled: '2026-12-18' }), like('today', { scheduled: TODAY }), like('thursday', { scheduled: '2026-12-24' }), like('undated'),
    like('asked', { status: 'waiting', waitingFor: 'Kim' }), like('new', { needsReview: true, scheduled: TODAY }),
    like('finished', { status: 'done', completedDate: TODAY, scheduled: TODAY }), like('older', { status: 'done', completedDate: '2026-12-02', areas: ['Home'] }),
    like('deleted', { status: 'cancelled', completedDate: TODAY }), like('labelled', { project: 'Portal', projects: ['[[Portal]]'], areas: ['Home'], due: '2027-03-01' }),
  ];
  it.each<[View, string[]]>([
    [{ kind: 'day', day: TODAY }, ['late', 'today', 'finished']],
    [{ kind: 'day', day: '2026-12-24' }, ['thursday']],
    [{ kind: 'day', day: 'later' }, ['undated', 'labelled']],
    [{ kind: 'waiting' }, ['asked']],
    [{ kind: 'review' }, ['new']],
    [{ kind: 'area', name: 'Home' }, ['labelled']],
    [{ kind: 'project', name: 'Portal' }, ['labelled']],
    [{ kind: 'trash', done: false }, ['deleted']],
    [{ kind: 'trash', done: true }, ['finished', 'older']],
    [{ kind: 'flows' }, []],
  ])('%o', (view, want) => expect(titles(view, scene(tasks))).toEqual(want));

  it('without an inbox, undecided tasks are ordinary ones', () => expect(titles({ kind: 'day', day: TODAY }, scene(tasks, { inbox: false }))).toContain('new'));
  it('the week has five days, and a weekend only if it is needed', () => {
    const week = (s: Scene) => listing({ kind: 'week' }, s, '').columns;
    expect(week(scene(tasks)).map((c) => c.items.length)).toEqual([0, 2, 0, 1, 0]);
    expect(week(scene([...tasks, like('sunday', { scheduled: '2026-12-27' })])).map((c) => c.day?.slice(8))).toEqual(['21', '22', '23', '24', '25', '27']);
  });
  it('the board keeps what was finished in the last days', () => {
    const { columns, rows } = listing({ kind: 'board' }, scene(tasks), '');
    expect(columns.map((c) => c.items.length)).toEqual([5, 0, 1, 1]);
    expect(rows).toBe(false);
  });
  it('a day of the month shows three tasks, or two and how many more', () => {
    const month = (s: Scene, day: string) => listing({ kind: 'month' }, s, '').cells.find((c) => c.day === day)!;
    const all = scene([...tasks, like('fourth', { scheduled: TODAY })]);
    expect(month(scene(tasks), TODAY)).toMatchObject({ items: [{ title: 'late' }, { title: 'today' }, { title: 'finished' }], more: 0, unfolded: false });
    expect(month(all, TODAY)).toMatchObject({ items: [{ title: 'late' }, { title: 'today' }], more: 2, unfolded: false });
    expect(month({ ...all, unfolded: TODAY }, TODAY)).toMatchObject({ items: { length: 4 }, more: 0, unfolded: true });
  });
  it('the month keeps finished tasks on the day they were ticked off', () => {
    const { cells, list, rows, layout } = listing({ kind: 'month' }, scene(tasks), '');
    expect(cells).toHaveLength(35);
    expect(cells.find((c) => c.day === '2026-12-02')!.items.map((t) => t.title)).toEqual(['older']);
    expect(list.map((t) => t.title)).not.toContain('deleted');
    expect({ rows, layout }).toEqual({ rows: false, layout: 'month' });
  });
  it('the table shows open, finished or all tasks, and never deleted ones', () => {
    const table = (show: 'open' | 'done' | 'all', sort = '') => titles({ kind: 'table' }, scene(tasks, { table: { show, sort, lang: 'en' } }));
    expect(table('open')).toEqual(['late', 'today', 'thursday', 'undated', 'asked', 'new', 'finished', 'labelled']);
    expect(table('done')).toEqual(['finished', 'older']);
    expect(table('all')).toHaveLength(9);
    expect(table('done', 'title:down')).toEqual(['older', 'finished']);
  });
  it('searching looks at every open task, from two letters on', () => {
    expect(listing({ kind: 'week' }, scene(tasks), 'la')).toMatchObject({ searching: true, rows: true, columns: [], list: [{ title: 'late' }, { title: 'labelled' }] });
    expect(titles({ kind: 'waiting' }, scene(tasks), 'l')).toEqual(['asked']);
    expect(searchText({ kind: 'day', day: TODAY }, 'Late morgen #portal', { projects: ['Portal'], people: [], areas: [], today: TODAY })).toBe('late');
    expect(searchText({ kind: 'waiting' }, ' Late morgen ', { projects: [], people: [], areas: [], today: TODAY })).toBe('late morgen');
  });
  it('every open task has a home where it is shown', () => {
    for (const t of tasks.filter((t) => ['open', 'waiting'].includes(t.status) && !t.needsReview)) expect(titles(homeOf(t, TODAY), scene(tasks))).toContain(t.title);
    expect(homeOf(like('old', { status: 'done', completedDate: '2026-12-02' }), TODAY)).toEqual({ kind: 'trash', done: true });
  });
});

describe('what the app says by itself', () => {
  it('has at most three suggestions, and none that was declined', () => {
    const tasks = [1, 2, 3, 4, 5].map((n) => like(`t${n}`, { due: '2026-12-01', scheduled: '2027-01-04' }));
    const first = suggest(tasks, TODAY, new Set());
    expect(first).toHaveLength(3);
    expect(suggest(tasks, TODAY, new Set(first.map((s) => s.id))).some((s) => first.some((f) => f.id === s.id))).toBe(false);
  });
  it('proposes a flow for a task without steps', () => {
    const flow = { name: 'Release notes', summary: '', steps: ['a'] };
    expect(matchFlow(like('Write the release notes'), [flow])).toBe(flow);
    expect(matchFlow(like('Something else'), [flow])).toBeUndefined();
  });
  it('chases after some days, or on the agreed one', () => {
    const t = like('a', { status: 'waiting', waitingSince: '2026-12-17' });
    expect([3, 5, 7, 0].map((n) => isChasing(t, TODAY, n))).toEqual([true, true, false, false]);
    expect(isChasing({ ...t, scheduled: '2026-12-23' }, TODAY, 3)).toBe(false);
    expect(workdayIn(TODAY, 4)).toBe('2026-12-28');
  });
  it('knows what was left behind and what rings', () => {
    expect(isLeftOver(like('a', { scheduled: '2026-12-21' }), TODAY)).toBe(true);
    expect(isLeftOver(like('a', { scheduled: TODAY }), TODAY)).toBe(false);
    const t = like('a', { remindAt: `${TODAY}T14:00` });
    expect([isRinging(t, `${TODAY}T13:59`), isRinging(t, `${TODAY}T14:00`), isRinging({ ...t, status: 'done' }, `${TODAY}T15:00`)]).toEqual([false, true, false]);
    expect(bucketOf(like('a', { due: '2026-12-01' }), TODAY)).toBe(TODAY);
  });
  it('looks back at a week by project', () => {
    const done = (title: string, project?: string, day = TODAY) => like(title, { status: 'done', completedDate: day, project, projects: project ? [project] : [] });
    const groups = recap([done('a', 'Portal'), done('b'), done('c', 'Portal'), done('old', 'Portal', '2026-12-20')], '2026-12-21');
    expect(groups.map((g) => [g.project, g.items.length])).toEqual([['Portal', 2], [undefined, 1]]);
  });
});

describe('events of the day', () => {
  const at = (title: string, start: number, end: number, text = '') => ({ title, start, end, all_day: false, place: '', text });
  const events = [at('b', 100, 200), at('a', 50, 150, 'see https://example.org and https://teams.microsoft.com/l/x'), { ...at('holiday', 0, 1000), all_day: true }];
  it('come in order, whole days first, and overlapping time counts once', () => {
    expect(sortEvents(events).map((e) => e.title)).toEqual(['holiday', 'a', 'b']);
    expect(nextEvent(sortEvents(events), 160)?.title).toBe('b');
    const minute = 60_000;
    expect(minutesTaken([at('x', 0, 30 * minute), at('y', 15 * minute, 60 * minute)], 0, 90 * minute)).toBe(60);
  });
  it('offer the link to the meeting and no other', () => {
    expect(meetingLink(events[1]!)?.url).toContain('teams.microsoft.com');
    expect(meetingLink(events[0]!)).toBeUndefined();
  });
});

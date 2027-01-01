import { describe, expect, it } from 'vitest';
import { firstOfMonth, monthDays, weekday } from '../src/core/dates';
import { COLUMNS, DEFAULT_COLUMNS, type Sort, moveColumn, nextSort, readColumns, readSort, sortTasks } from '../src/core/table';
import type { Task } from '../src/core/task';
import { like } from './helpers';

describe('the days of a month', () => {
  it('goes from month to month', () => {
    expect(['2026-12-31', '2026-01-31'].map((d) => firstOfMonth(d, 1))).toEqual(['2027-01-01', '2026-02-01']);
    expect(firstOfMonth('2026-01-15', -1)).toBe('2025-12-01');
  });
  it.each([['2026-12-22', 35, '2026-11-30', '2027-01-03'], ['2027-02-10', 28, '2027-02-01', '2027-02-28'], ['2026-08-01', 42, '2026-07-27', '2026-09-06']])('%s has whole weeks', (day, count, first, last) => {
    const days = monthDays(day);
    expect([days.length, days[0], days.at(-1)]).toEqual([count, first, last]);
    expect(weekday(days[0]!)).toBe(1);
  });
});

describe('columns of the table', () => {
  it('reads what was saved and repairs the rest', () => {
    expect(readColumns([])).toEqual(DEFAULT_COLUMNS);
    expect(readColumns(['gone'])).toEqual(DEFAULT_COLUMNS);
    expect(readColumns(['due', 'gone', 'due', 'status'])).toEqual(['title', 'due', 'status']);
    expect(readColumns(['due', 'title'])).toEqual(['due', 'title']);
  });
  it('moves a column in front of another or behind it', () => {
    expect(moveColumn(['title', 'status', 'due'], 'due', 'title', false)).toEqual(['due', 'title', 'status']);
    expect(moveColumn(['title', 'status', 'due'], 'title', 'status', true)).toEqual(['status', 'title', 'due']);
    expect(moveColumn(['title', 'due'], 'due', 'due', true)).toEqual(['title', 'due']);
  });
});

describe('sorting the table', () => {
  const by = (tasks: Task[], sort?: Sort) => sortTasks(tasks, sort, 'de').map((t) => t.title);
  it('a heading sorts up, then down, then not at all', () => {
    const clicks = ['due', 'due', 'due'].reduce<string[]>((all, c) => [...all, nextSort(all.at(-1)!, c as 'due')], ['title:down']);
    expect(clicks.slice(1)).toEqual(['due', 'due:down', '']);
    expect([readSort('due:down'), readSort('due'), readSort(''), readSort('gone')]).toEqual([{ by: 'due', down: true }, { by: 'due', down: false }, undefined, undefined]);
  });
  it('knows numbers and umlauts, and keeps empty cells at the end', () => {
    expect(by([like('Zahl'), like('Teil 10'), like('Ärger'), like('Teil 9')], { by: 'title', down: false })).toEqual(['Ärger', 'Teil 9', 'Teil 10', 'Zahl']);
    const tasks = [like('none'), like('late', { due: '2027-01-05' }), like('soon', { due: '2026-12-24' })];
    expect(by(tasks, { by: 'due', down: false })).toEqual(['soon', 'late', 'none']);
    expect(by(tasks, { by: 'due', down: true })).toEqual(['late', 'soon', 'none']);
    expect(by(tasks)).toEqual(['none', 'late', 'soon']);
  });
  it('sorts priorities by weight and steps by how much is done', () => {
    expect(by([like('low', { priority: 'low' }), like('high', { priority: 'high' }), like('normal')], { by: 'priority', down: false })).toEqual(['high', 'normal', 'low']);
    const steps = (...done: boolean[]) => ({ steps: done.map((d, i) => ({ text: `${i}`, done: d })) as Task['steps'] });
    expect(by([like('no steps'), like('all', steps(true, true)), like('half', steps(true, false)), like('nothing', steps(false))], { by: 'steps', down: false })).toEqual(['nothing', 'half', 'all', 'no steps']);
  });
  it('equal tasks keep their order, whatever the column', () => {
    for (const column of COLUMNS) for (const down of [false, true]) {
      const same = ['a', 'b', 'c'].map((file) => ({ ...like('same'), file: column === 'file' ? 'same.md' : file }));
      expect(sortTasks(same, { by: column, down }, 'en'), column).toEqual(same);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { Conflict } from '../src/core/store';
import { NOW, TODAY, note, open } from './helpers';

const A = '2026-12-01 A.md';
const B = '2026-12-01 B.md';
const two = () => open({ [A]: note('A', 'due: 2027-01-15\n'), [B]: note('B') });

describe('changes from outside', () => {
  it('survive a change to another field', async () => {
    const { folder, store, find } = await two();
    const seen = find('A');
    folder.files.set(A, folder.files.get(A)!.replace('title: "A"', 'title: "A by Kim"'));
    await store.setDue(seen, '2027-02-01');
    expect(folder.files.get(A)).toMatch(/A by Kim[\s\S]*due: 2027-02-01/);
  });
  it('to the same field are asked about, and nothing is written', async () => {
    const { folder, store, find } = await two();
    const seen = find('A');
    folder.files.set(A, folder.files.get(A)!.replace('2027-01-15', '2027-01-20'));
    await expect(store.setDue(seen, '2027-02-01')).rejects.toMatchObject({ field: 'due', mine: '2027-02-01', theirs: '2027-01-20' } satisfies Partial<Conflict>);
    expect(folder.written).toEqual([]);
    await store.setDue(seen, '2027-02-01', true);
    expect(folder.files.get(A)).toContain('due: 2027-02-01');
  });
  it('are listed until they have been seen, but our own are not', async () => {
    const { folder, store, find } = await two();
    const marks = store.marks();
    await store.toggleDone(find('B'));
    folder.files.set(A, folder.files.get(A)!.replace('"A"', '"A2"'));
    await store.refresh();
    expect(store.changedSince(marks).map((t) => t.title)).toEqual(['A2']);
    expect(store.changedSince(store.marks())).toEqual([]);
  });
});

describe('undo', () => {
  it('gives back the same file, step by step', async () => {
    const { folder, store, find } = await two();
    const before = new Map(folder.files);
    await store.toggleDone(find('A'));
    await store.addStep(find('B'), 'First');
    await store.schedule(find('B'), '2026-12-24');
    while (store.canUndo) await store.undo();
    expect(folder.files).toEqual(before);
  });
  it('refuses if somebody else has changed the same field since', async () => {
    const { folder, store, find } = await two();
    await store.setDue(find('A'), '2027-02-01');
    folder.files.set(A, folder.files.get(A)!.replace('2027-02-01', '2027-03-01'));
    await expect(store.undo()).rejects.toThrow(Conflict);
    expect(folder.files.get(A)).toContain('due: 2027-03-01');
  });
  it('of a new task deletes no file', async () => {
    const { folder, store } = await two();
    const file = await store.create({ title: 'New: one/two?' });
    expect(file).toBe(`${TODAY} New one two.md`);
    await store.undo();
    expect(folder.files.get(file)).toContain('status: cancelled');
  });
});

describe('several files at once', () => {
  it('a task becomes a step and its file stays', async () => {
    const { folder, store, find } = await two();
    await store.taskToStep(find('A'), find('B'));
    expect(find('B').steps.map((s) => s.text)).toEqual(['A']);
    expect(folder.files.get(A)).toMatch(/status: cancelled[\s\S]*→ \[\[2026-12-01 B\]\]/);
  });
  it('all or nothing', async () => {
    const { folder, store, find } = await two();
    const before = new Map(folder.files);
    folder.locked.add(B);
    await expect(store.taskToStep(find('A'), find('B'))).rejects.toThrow();
    expect(folder.files).toEqual(before);
    expect(store.canUndo).toBe(false);
  });
  it('a step becomes a task', async () => {
    const { store, find } = await two();
    await store.addStep(find('A'), 'Call Kim');
    await store.stepToTask(find('A'), 0, {});
    expect(find('A').steps).toEqual([]);
    expect(find('Call Kim').status).toBe('open');
  });
  it('sorting puts a task where it was dropped, counted without the task itself', async () => {
    const files = Object.fromEntries(['A', 'B', 'C', 'D'].map((n) => [`2026-12-01 ${n}.md`, note(n)]));
    for (const [from, to, want] of [[0, 3, 'BCDA'], [3, 0, 'DABC'], [1, 2, 'ACBD'], [2, 2, 'ABCD']] as const) {
      const { store } = await open(files);
      await store.reorder(store.tasks, store.tasks[from]!, to);
      expect(store.tasks.map((t) => t.title).join('')).toBe(want);
    }
  });
  it('an idea goes into the backlog of its project', async () => {
    const { folder, store, find } = await open({ [A]: note('A', 'labels:\n  - "[[Portal]]"\n'), [B]: note('B'), 'backlog:Portal': '---\ntype: Note\n---\n\n## Open\n' });
    await store.toIdea(find('A'));
    expect(folder.files.get('backlog:Portal')).toContain('- [ ] A');
    await expect(store.toIdea(find('B'))).rejects.toThrow();
  });
});

describe('repeating tasks', () => {
  it('move on with the same distance to the deadline and the reminder', async () => {
    const { store, find } = await open({ [A]: note('A', 'scheduled: 2026-12-22\ndue: 2026-12-24\nremindAt: 2026-12-22T09:00\nrecurrence: FREQ=WEEKLY\n') });
    await store.toggleDone(find('A'));
    expect(find('A')).toMatchObject({ status: 'open', scheduled: '2026-12-29', due: '2026-12-31', remindAt: '2026-12-29T09:00', completeInstances: ['2026-12-22'] });
  });
  it('end when the rule does', async () => {
    const { store, find } = await open({ [A]: note('A', 'scheduled: 2026-12-22\nrecurrence: FREQ=DAILY;UNTIL=20261222\n') });
    await store.toggleDone(find('A'));
    expect(find('A').status).toBe('done');
  });
});

describe('files that need the user', () => {
  it('are shown with the reason and never written', async () => {
    const { folder, store } = await open({ 'a.md': 'text', 'b.md': '---\n[broken\n---\n', 'c.md': note('C').replace('open', 'later'), 'd.md': '---\ntype: Meeting\n---\n', [A]: note('A') });
    expect(store.tasks.map((t) => t.title)).toEqual(['A']);
    expect(Object.fromEntries(store.problems.map((p) => [p.file, p.reason]))).toMatchObject({ 'a.md': 'no-frontmatter', 'b.md': 'invalid-yaml', 'c.md': 'invalid-status' });
    expect(folder.written).toEqual([]);
  });
});

describe('the trash', () => {
  it('lets only go what was deleted, and asks the file itself', async () => {
    const { folder, store, find } = await two();
    await store.discard(find('A'));
    await store.discard(find('B'));
    folder.files.set(B, folder.files.get(B)!.replace('cancelled', 'open'));
    await store.purge([A, B]);
    expect(folder.removed).toEqual([A]);
    expect([...folder.files.keys()]).toEqual([B]);
  });
  it('brings a task back', async () => {
    const { store, find } = await two();
    await store.discard(find('A'));
    await store.toggleDone(find('A'));
    expect(find('A')).toMatchObject({ status: 'open', completedDate: undefined });
  });
});

it('never uses a name that exists anywhere in the notes', async () => {
  const { folder, store } = await two();
  folder.others.add(`${TODAY} new.md`);
  await store.refresh();
  expect(await store.create({ title: 'New' })).toBe(`${TODAY} New 2.md`);
  expect(store.today).toBe(TODAY);
  expect(NOW.getDay()).toBe(2);
});

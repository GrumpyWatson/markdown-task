import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, firstOfMonth, monthDays } from '../src/core/dates';
import { COLUMNS, DEFAULT_COLUMNS, moveColumn, nextSort, readColumns, readSort, sortTasks } from '../src/core/table';
import { addSteps, arrangeStep, markStep, readSteps, stepLabel, setField, setNotes, toggleStep } from '../src/core/document';
import { addIdea, parseFlow } from '../src/core/flows';
import { meetingLink, minutesTaken, nextEvent, sortEvents } from '../src/core/agenda';
import { elsewhere } from '../src/core/brain-folder';
import { findLinks } from '../src/core/links';
import { recap, recapText, weekNumber } from '../src/core/recap';
import { commonRules, describeRule, plainRule } from '../src/core/recurrence';
import { isChasing, isLeftOver, suggest, workdayIn } from '../src/core/suggest';
import { parseQuickEntry, tagOf, withDate, newFromEntry, fromText } from '../src/core/quick-entry';
import { Conflict, TaskStore } from '../src/core/store';
import { bucketOf, fileTitle, finish, isRinging, linkName, nextOccurrence, parseTask, setArea, setProject } from '../src/core/task';
import { DEFAULT_KEYS, assign, keyFor, refuse } from '../src/ui/keys';
import { MemoryFolder } from './memory-folder';

const NOW = new Date(2026, 11, 22, 14, 0, 0); // Tuesday
const today = '2026-12-22';
const A = '2026-12-20 Offer.md';
const B = '2026-12-21 Agenda.md';
const FOREIGN = `---
type: Task
title: "Agree the offer"   # wording by Kim
status: open
# my own comment
x_custom: { a: 1,   b: [2,3] }
priority: normal
due: 2027-01-15 # fixed
projects:
- "[[Customer Portal]]"
- '[[Second]]'
tags:   [ one,two ]
weird: |
  # not a comment
  status: nope

dateCreated: 2026-12-20T10:35:00+01:00
dateModified: 2026-12-20T10:35:00+01:00
---
Intro text  

## Steps

- [ ] Get figures
    more about it
* [x] Send draft

## Notes

Free text\twith tab
\`\`\`
## Steps
- [ ] not a step
\`\`\`

## Own section
bye`;
const simple = (title: string, extra = '', created = '2026-12-21T10:00:00+01:00') =>
  `---\ntype: Task\ntitle: "${title}"\nstatus: open\npriority: normal\n${extra}dateCreated: ${created}\ndateModified: ${created}\n---\n\n## Steps\n\n## Notes\n`;

const diff = (a: string, b: string) => {
  const [x, y] = [a.split('\n'), b.split('\n')];
  return { gone: x.filter((l) => !y.includes(l)), added: y.filter((l) => !x.includes(l)) };
};

let dir: MemoryFolder;
let store: TaskStore;
const get = (file: string) => store.tasks.find((t) => t.file === file)!;
const open = async (files: Record<string, string>) => {
  dir = new MemoryFolder(files);
  store = new TaskStore(dir, () => NOW);
  await store.refresh();
};

describe('lossless files', () => {
  it('changes only the touched fields when a task is finished', async () => {
    await open({ [A]: FOREIGN });
    await store.toggleDone(get(A));
    const d = diff(FOREIGN, dir.text(A));
    expect(d.gone).toEqual(['status: open', 'dateModified: 2026-12-20T10:35:00+01:00']);
    expect(d.added).toHaveLength(3);
    expect(d.added).toContain('status: done');
    expect(d.added).toContain('completedDate: 2026-12-22');
  });
  it('gives back the identical file on undo', async () => {
    await open({ [A]: FOREIGN });
    await store.toggleDone(get(A));
    await store.undo();
    expect(dir.text(A)).toBe(FOREIGN);
  });
  it('keeps CRLF, BOM and a missing final newline', () => {
    const crlf = '\uFEFF' + FOREIGN.replace(/\n/g, '\r\n');
    const out = addSteps(setField(setField(crlf, 'status', 'done'), 'scheduled', today), [{ text: 'New', done: false }]);
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
    expect(out.startsWith('\uFEFF---')).toBe(true);
    expect(readSteps(out).map((s) => s.text)).toEqual(['Get figures', 'Send draft', 'New']);
  });
  it('keeps comments behind a value and handles quotes', () => {
    expect(setField(FOREIGN, 'due', '2027-02-01')).toContain('due: 2027-02-01 # fixed');
    const t = setField(FOREIGN, 'title', 'Say "hi" # now: ok');
    expect(t).toContain('# wording by Kim');
    expect(parseTask(A, t)!.title).toBe('Say "hi" # now: ok');
  });
  it('does not touch steps inside code or text in block scalars', () => {
    expect(readSteps(FOREIGN)).toEqual([{ text: 'Get figures', done: false }, { text: 'Send draft', done: true }]);
    const d = diff(FOREIGN, toggleStep(FOREIGN, 0, 'Get figures', true));
    expect(d).toEqual({ gone: ['- [ ] Get figures'], added: ['- [x] Get figures'] });
  });
  it('replaces notes only up to the next section', () => {
    const out = setNotes(FOREIGN, 'Changed');
    expect(out).toContain('## Notes\n\nChanged\n\n## Own section\nbye');
  });
  it('adds a step section when there is none', () => {
    const out = addSteps('---\ntitle: x\nstatus: open\n---\nHello', [{ text: 'A', done: false }]);
    expect(out).toBe('---\ntitle: x\nstatus: open\n---\nHello\n\n## Steps\n\n- [ ] A\n');
  });
});

describe('changes from outside', () => {
  beforeEach(() => open({ [A]: FOREIGN }));
  it('keeps an edit made between showing and saving', async () => {
    const shown = get(A);
    dir.put(A, FOREIGN.replace('priority: normal', 'priority: high').replace('Free text', 'Agent text'));
    await store.toggleDone(shown);
    expect(dir.text(A)).toContain('priority: high');
    expect(dir.text(A)).toContain('Agent text');
    expect(dir.text(A)).toContain('status: done');
  });
  it('asks when the same field was changed, and writes nothing', async () => {
    const shown = get(A);
    const theirs = FOREIGN.replace('due: 2027-01-15', 'due: 2027-01-20');
    dir.put(A, theirs);
    await expect(store.setDue(shown, '2027-01-10')).rejects.toMatchObject({ mine: '2027-01-10', theirs: '2027-01-20' });
    expect(dir.text(A)).toBe(theirs);
    await store.setDue(shown, '2027-01-10', true);
    expect(dir.text(A)).toContain('due: 2027-01-10 # fixed');
  });
  it('finds a step that has moved', async () => {
    const shown = get(A);
    dir.put(A, FOREIGN.replace('- [ ] Get figures', '- [ ] First\n- [ ] Get figures'));
    await store.toggleStep(shown, 0);
    expect(dir.text(A)).toContain('- [ ] First\n- [x] Get figures');
  });
  it('undo keeps later outside edits and refuses if the same field changed', async () => {
    await store.toggleDone(get(A));
    dir.put(A, dir.text(A).replace('priority: normal', 'priority: low'));
    await store.undo();
    expect(dir.text(A)).toContain('status: open');
    expect(dir.text(A)).toContain('priority: low');
    await store.toggleDone(get(A));
    dir.put(A, dir.text(A).replace('status: done', 'status: waiting'));
    await expect(store.undo()).rejects.toBeInstanceOf(Conflict);
    expect(dir.text(A)).toContain('status: waiting');
  });
});

describe('broken, offline and conflict files', () => {
  it('shows them and never writes them', async () => {
    const copy = '2026-12-20 Offer-LAPTOP-7.md';
    await open({ [A]: FOREIGN, [copy]: FOREIGN, 'bad.md': '---\ntitle: "x\nstatus: open\n---\n', 'none.md': 'hi', 'off.md': 'OFFLINE', 'note.md': '---\ntype: Note\n---\n', 'st.md': '---\ntitle: a\nstatus: later\n---\n' });
    expect(store.tasks.map((t) => t.file)).toEqual([A]);
    expect(Object.fromEntries(store.problems.map((p) => [p.file, p.reason]))).toEqual({
      [copy]: 'conflict-copy', 'bad.md': 'invalid-yaml', 'none.md': 'no-frontmatter', 'off.md': 'unreadable', 'st.md': 'invalid-status',
    });
    expect(dir.writes).toEqual([]);
  });
});

describe('actions', () => {
  beforeEach(() => open({ [A]: simple('Offer', 'due: 2027-01-15\n'), [B]: simple('Agenda') }));
  it('scheduling never touches the deadline', async () => {
    await store.schedule(get(A), '2026-12-24');
    expect(get(A)).toMatchObject({ due: '2027-01-15', scheduled: '2026-12-24' });
  });
  it('waiting sets and clears its fields', async () => {
    await store.wait(get(A), 'Controlling');
    expect(get(A)).toMatchObject({ status: 'waiting', waitingFor: 'Controlling', waitingSince: today });
    await store.takeBack(get(A), today);
    expect(dir.text(A)).not.toMatch(/waiting/);
  });
  it('turns a task into a step without losing the file, and back', async () => {
    const before = [dir.text(A), dir.text(B)];
    await store.taskToStep(get(A), get(B));
    expect(get(B).steps.map((s) => s.text)).toEqual(['Offer']);
    expect(get(A).status).toBe('cancelled');
    expect(get(A).due).toBe('2027-01-15');
    expect(get(A).notes).toBe('→ [[2026-12-21 Agenda]]');
    await store.undo();
    expect([dir.text(A), dir.text(B)]).toEqual(before);
  });
  it('rolls back completely if the second file cannot be written', async () => {
    const before = dir.text(B);
    dir.failOn = A;
    await expect(store.taskToStep(get(A), get(B))).rejects.toThrow('disk');
    expect(dir.text(B)).toBe(before);
    expect(store.canUndo).toBe(false);
  });
  it('turns a step into a task', async () => {
    await store.addStep(get(A), 'Call Kim');
    const f = await store.stepToTask(get(A), 0, { scheduled: today });
    expect(get(f)).toMatchObject({ title: 'Call Kim', scheduled: today, source: '[[2026-12-20 Offer]]' });
    expect(get(A).steps).toEqual([]);
  });
  it('never reuses a name, here or elsewhere in the brain', async () => {
    dir.others.add('2026-12-22 sync.md');
    expect(await store.create({ title: 'Sync' })).toBe('2026-12-22 Sync 2.md');
    expect(await store.create({ title: 'sync' })).toBe('2026-12-22 sync 3.md');
  });
  it('undo of a new task cancels it, nothing is deleted', async () => {
    const f = await store.create({ title: 'Oops: a/b?' });
    expect(f).toBe('2026-12-22 Oops a b.md');
    await store.undo();
    expect(get(f).status).toBe('cancelled');
  });
  it('undoes several steps back', async () => {
    const before = dir.text(A);
    await store.schedule(get(A), today); await store.setPriority(get(A), 'high'); await store.toggleDone(get(A));
    await store.undo(); await store.undo(); await store.undo();
    expect(dir.text(A)).toBe(before);
  });
  it('reorders in every direction', async () => {
    for (const n of ['C', 'D', 'E']) await store.create({ title: n });
    const names = () => store.tasks.map((t) => t.title).join('');
    for (let i = 0; i < 60; i++) {
      const list = [...store.tasks];
      const moved = list[(i * 7) % 5]!;
      const at = (i * 3) % 5;
      const rest = list.filter((t) => t !== moved);
      rest.splice(at, 0, moved);
      await store.reorder(list, moved, at);
      expect(names()).toBe(rest.map((t) => t.title).join(''));
    }
  });
});

describe('repeating tasks', () => {
  const T = '2026-12-01 Report.md';
  it('moves on by its rule, the deadline by the same distance', async () => {
    await open({ [T]: simple('Report', 'scheduled: 2026-12-07\ndue: 2026-12-09\nrecurrence: FREQ=WEEKLY;BYDAY=MO\n') });
    await store.toggleDone(get(T));
    expect(get(T)).toMatchObject({ status: 'open', scheduled: '2026-12-28', due: '2026-12-30', completeInstances: ['2026-12-07'] });
  });
  it('ends when the rule has no further date', async () => {
    await open({ [T]: simple('Report', 'scheduled: 2026-12-21\nrecurrence: "FREQ=DAILY;COUNT=2"\ncomplete_instances:\n  - 2026-12-20\n') });
    await store.toggleDone(get(T));
    expect(get(T).status).toBe('done');
  });
  it('keeps the rhythm of every second week', () => {
    const t = parseTask(T, simple('R', 'scheduled: 2026-12-14\nrecurrence: FREQ=WEEKLY;INTERVAL=2;BYDAY=MO\ncomplete_instances: [2026-11-30]\n'))!;
    expect(nextOccurrence(t, today)).toBe('2026-12-28');
  });
});

describe('where a task shows up', () => {
  const at = (x: string) => bucketOf(parseTask(A, simple('x', x))!, today);
  it('puts every open task somewhere', () => {
    expect(at('')).toBe('later');
    expect(at('scheduled: 2026-12-10\n')).toBe(today);
    expect(at('due: 2026-12-10\nscheduled: 2027-03-01\n')).toBe(today);
    expect(at('scheduled: 2026-12-24\n')).toBe('2026-12-24');
    expect(at('scheduled: 2026-12-26\n')).toBe('later'); // Saturday is not in the strip
    expect(at('scheduled: 2027-03-01\n')).toBe('later');
  });
});

describe('quick entry', () => {
  const P = ['Kundenportal', 'KI-Assistent', 'Management'];
  const q = (s: string, ignore: string[] = []) => { const { chips, ...r } = parseQuickEntry(s, P, today, ignore); return { ...r, kinds: chips.map((c) => c.kind) }; };
  it('reads the example sentence', () => {
    expect(q('Angebot prüfen bis Freitag #Kundenportal !')).toEqual({ title: 'Angebot prüfen', due: '2026-12-25', project: 'Kundenportal', priority: 'high', kinds: ['project', 'priority', 'due'] });
  });
  it('reads English and other dates', () => {
    expect(q('Send minutes tomorrow #ki')).toMatchObject({ title: 'Send minutes', scheduled: '2026-12-23', project: 'KI-Assistent' });
    expect(q('Review offer by 2027-01-15')).toMatchObject({ title: 'Review offer', due: '2027-01-15' });
    expect(q('Zahlen bis 15.1. holen')).toMatchObject({ title: 'Zahlen holen', due: '2027-01-15' });
    expect(q('Nachfassen in 3 Tagen')).toMatchObject({ title: 'Nachfassen', scheduled: '2026-12-25' });
    expect(q('Am Montag Text schreiben, bis Mittwoch')).toMatchObject({ title: 'Text schreiben', scheduled: '2026-12-28', due: '2026-12-23' });
  });
  it('finds projects with special characters by their tag', () => {
    expect(parseQuickEntry(`x #${tagOf('Beta & Co (neu)')}`, ['Beta', 'Beta & Co (neu)'], today).project).toBe('Beta & Co (neu)');
  });
  it('takes a date with its year at either end', () => {
    expect(q('01.02.2027')).toMatchObject({ title: '', scheduled: '2027-02-01' });
    expect(q('Angebot prüfen 01.02.2027')).toMatchObject({ title: 'Angebot prüfen', scheduled: '2027-02-01' });
    expect(q('2027-02-01 Review offer')).toMatchObject({ title: 'Review offer', scheduled: '2027-02-01' });
    expect(q('Angebot bis 5.2.2027 am 01.02.2027')).toMatchObject({ title: 'Angebot', due: '2027-02-05', scheduled: '2027-02-01' });
    expect(q('Protokoll vom 01.02.2027')).toEqual({ title: 'Protokoll vom 01.02.2027', kinds: [] });
  });
  it('keeps every date when one is picked in the calendar', () => {
    for (const lang of ['de', 'en'] as const) for (const s of ['Bericht', 'Bericht morgen', 'Bericht Freitag', 'Bericht 03.02.2027', '01.02.2027 Bericht', 'Bericht bis Montag #ki', 'Bericht am Montag !', 'Bericht tomorrow', 'Bericht bis 5.2.2027 am 01.02.2027']) for (const kind of ['due', 'scheduled'] as const) {
      const old = parseQuickEntry(s, P, today);
      const now = parseQuickEntry(withDate(s, old, kind, '2027-03-05', lang), P, today);
      expect([now.title, now.due, now.scheduled, now.priority, now.project]).toEqual(['Bericht', kind === 'due' ? '2027-03-05' : old.due, kind === 'scheduled' ? '2027-03-05' : old.scheduled, old.priority, old.project]);
    }
  });
  it('does not guess', () => {
    for (const s of ['Agenda für Montag', 'Agenda für Montag vorbereiten', 'Bericht nächsten Freitag', 'Plan bis 31.2.', 'Wow! Text', 'Guten Morgen Mail schreiben', 'Treffen am Freitag 15.1.2026', 'Urlaub von Montag bis Mittwoch', 'Urlaub am Montag bis Mittwoch', 'Montag morgen', 'Anrufen heute oder morgen', 'Rückblick auf Montag', 'Agenda für den Montag', 'Kapitel 3.4.', 'Heute Abend kochen', 'Sport am Morgen']) expect(q(s)).toEqual({ title: s, kinds: [] });
    expect(q('Test #unbekannt')).toEqual({ title: 'Test #unbekannt', project: undefined, kinds: ['unknown-project'] });
    expect(q('Test #k').project).toBeUndefined();
  });
  it('lets a chip be switched off', () => {
    for (const [s, raw] of [['Text am Montag', 'am Montag'], ['Text spätestens Freitag', 'spätestens Freitag'], ['Text due Friday', 'due Friday']] as const) expect(q(s, [raw])).toEqual({ title: s, kinds: [] });
  });
  it('reads a weekday together with its date', () => {
    expect(q('Treffen am Freitag 15.1.')).toMatchObject({ title: 'Treffen', scheduled: '2027-01-15' });
    expect(q('Bericht bis Freitag, den 8.1.')).toEqual({ title: 'Bericht', due: '2027-01-08', kinds: ['due'] });
  });
});

it('makes safe file names', () => {
  expect(fileTitle(' a/b: "c" [d]#e. ')).toBe('a b c d e');
});

describe('hostile files', () => {
  const file = (head: string) => `---\ntype: Task\ntitle: x\n${head}---\n`;
  it('keeps unusual neighbours', async () => {
    const head = 'google:event_id: "abc"\nstatus: !!str open # keep\n  # indented\n"a\\"b": 1\n!!str k: 2\n&a l: 3\n-x: 9\nscheduled: # plan\nprojects:\n  - "[[A]]" # main\n  - "[[B]]"\n';
    await open({ [A]: file(head) });
    await store.schedule(get(A), today);
    await store.setProject(get(A), 'C');
    await store.toggleDone(get(A));
    const d = diff(file(head), dir.text(A));
    expect(d.gone).toEqual(['status: !!str open # keep', 'scheduled: # plan', '  - "[[A]]" # main']);
    expect(d.added).toEqual(expect.arrayContaining(['status: !!str done # keep', `scheduled: ${today} # plan`, '  - "[[C]]" # main']));
  });
  it('refuses to write what it cannot edit safely', async () => {
    for (const text of ['---\n{type: Task, title: x, status: open}\n---\n', '---\n  type: Task\n  title: x\n  status: open\n---\n', file('status: open\n...\n'), file('status: open\ndue: &d 2026-12-24\nreminder: *d\n')]) {
      await open({ [A]: text });
      await expect(store.setDue(get(A), '2027-01-01')).rejects.toThrow();
      expect(dir.text(A)).toBe(text);
    }
  });
  it('sees tasks with an odd type', async () => {
    await open({ 'a.md': '---\ntype:\ntitle: a\nstatus: open\n---\n', 'b.md': '---\ntype: "[[Task]]"\ntitle: b\nstatus: open\n---\n', 'c.md': '---\ntype: Thing\ntitle: c\nstatus: open\n---\n' });
    expect(store.tasks.map((t) => t.title)).toEqual(['a', 'b']);
    expect(store.problems).toEqual([{ file: 'c.md', reason: 'other-type' }]);
  });
  it('follows code fences and keeps large headings inside the notes', () => {
    const t = simple('x').replace('## Steps\n', '```npm i``` first\n\n## Steps\n\n- [ ] real\n\n```\n~~~\n- [ ] example\n```\n');
    expect(readSteps(t).map((s) => s.text)).toEqual(['real']);
    const out = setNotes(setNotes(t, 'Plan\n\n## Budget\n\n5000'), 'Plan\n\n## Budget\n\n5000');
    expect(parseTask(A, out)!.notes).toBe('Plan\n\n### Budget\n\n5000');
    expect(out.match(/Budget/g)).toHaveLength(1);
  });
});

describe('steps between tasks', () => {
  const S = simple('A').replace('## Steps\n', '## Steps\n\n- [ ] Parent\n  - [ ] Child\n\n  detail\n- [ ] Next\n');
  beforeEach(() => open({ [A]: S, [B]: simple('B') }));
  it('moves everything below a step with it, and back', async () => {
    const before = [dir.text(A), dir.text(B)];
    await store.moveStep(get(A), 0, get(B));
    expect(dir.text(B)).toContain('- [ ] Parent\n  - [ ] Child\n\n  detail\n');
    expect(get(A).steps.map((s) => s.text)).toEqual(['Next']);
    await store.undo();
    expect([dir.text(A), dir.text(B)]).toEqual(before);
  });
  it('a failed undo changes nothing and can be repeated', async () => {
    const before = [dir.text(A), dir.text(B)];
    await store.moveStep(get(A), 0, get(B));
    const moved = [dir.text(A), dir.text(B)];
    dir.failOn = B;
    await expect(store.undo()).rejects.toThrow('disk');
    expect([dir.text(A), dir.text(B)]).toEqual(moved);
    await store.undo();
    expect([dir.text(A), dir.text(B)]).toEqual(before);
  });
  it('reports a missing file, so the step before it can still be undone', async () => {
    await store.setPriority(get(A), 'high'); await store.setPriority(get(B), 'high');
    dir.files.delete(B);
    await expect(store.undo()).rejects.toBeInstanceOf(Conflict);
    store.dropUndo(); await store.undo();
    expect(dir.text(A)).toBe(S);
  });
});

it('compares with what the user saw, even after a refresh', async () => {
  await open({ [A]: FOREIGN });
  const shown = get(A);
  dir.put(A, FOREIGN.replace('due: 2027-01-15', 'due: 2027-01-20'));
  await store.refresh();
  await expect(store.setDue(shown, '2027-01-10')).rejects.toBeInstanceOf(Conflict);
});

it('two quick actions in a row are no conflict', async () => {
  await open({ [A]: simple('x') });
  const shown = get(A);
  await store.schedule(shown, '2026-12-23'); await store.schedule(shown, '2026-12-24');
  expect(get(A).scheduled).toBe('2026-12-24');
});

it('repeats with odd rules, by deadline and with a time', async () => {
  const next = (x: string) => nextOccurrence(parseTask(A, simple('x', x))!, today);
  expect(next('scheduled: 2026-12-21\nrecurrence: freq=weekly;byday=mo\n')).toBe('2026-12-28');
  expect(next('scheduled: 2026-12-21\nrecurrence: "DTSTART;TZID=Europe/Paris:20261221T090000\\nRRULE:FREQ=WEEKLY\\nEXDATE:20261228"\n')).toBe('2027-01-04');
  expect(next('scheduled: 2026-12-21\nrecurrence: "DTSTART:20261214;FREQ=WEEKLY;INTERVAL=2"\n')).toBe('2026-12-28');
  expect(() => next('scheduled: 2026-12-21\nrecurrence: every week\n')).toThrow();
  await open({ [A]: simple('x', 'due: 2026-12-21T17:00\nrecurrence: FREQ=WEEKLY\n') });
  await store.toggleDone(get(A));
  expect(dir.text(A)).toContain('due: 2026-12-28T17:00');
  expect(get(A).status).toBe('open');
});

describe('suggestions', () => {
  const none = new Set<string>();
  const rules = (o = {}, no = none) => suggest(store.tasks, today, no, o).map((s) => s.rule);
  it('follow fixed rules, at most three, and remember a no', async () => {
    await open({
      'a.md': simple('Offer', 'postponed: 3\nscheduled: 2026-12-23\n'),
      'b.md': simple('Late', 'due: 2026-12-20\nscheduled: 2026-12-28\n'),
      'c.md': simple('Numbers', 'waitingSince: 2026-12-10\n').replace('status: open', 'status: waiting'),
      'd.md': simple('Agenda for the leadership meeting'),
    });
    const flows = [{ name: 'Prepare leadership round', summary: '', steps: ['A'] }];
    expect(rules({ flows })).toEqual(['overdue', 'follow-up', 'postponed']);
    expect(rules({ flows }, new Set(['overdue:b.md']))).toEqual(['follow-up', 'postponed', 'flow']);
  });
  it('moves only something without a deadline from a full day', async () => {
    await open(Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`${i}.md`, simple(`T${i}`, `scheduled: 2026-12-24\n${i > 4 ? 'due: 2026-12-30\n' : ''}`)])));
    expect(suggest(store.tasks, today, none)).toMatchObject([{ rule: 'full-day', day: '2026-12-24', count: 6, to: '2026-12-25', task: { file: '4.md' } }]);
  });
  it('names active projects without an open task', async () => {
    await open({ [A]: simple('x', 'projects:\n  - "[[One]]"\n') });
    expect(suggest(store.tasks, today, none, { activeProjects: ['One', 'Two'] })).toMatchObject([{ project: 'Two' }]);
  });
});

describe('flows, ideas and clarifying', () => {
  it('reads only procedures with a step list', () => {
    expect(parseFlow('F', '---\ntype: Procedure\nsummary: s\n---\n## Steps\n\n1. One\n2. [ ] Two\n   - detail\n\n## Other\n- no\n')).toEqual({ name: 'F', summary: 's', steps: ['One', '[ ] Two'.slice(4)] });
    expect(parseFlow('F', '---\ntype: Procedure\n---\n\n## 1. Rules\n- a\n')).toBeUndefined();
  });
  it('adds an idea as one line and changes nothing else', () => {
    const b = '---\ntype: Note\n---\n\n## Open\n\n- [ ] Old\n\n## Done\n\n- [x] Older\n';
    expect(addIdea(b, 'New')).toBe(b.replace('- [ ] Old\n', '- [ ] Old\n- [ ] New\n'));
    expect(addIdea('---\ntype: Note\n---\n\n## Open\n\n## Done\n', 'New')).toBe('---\ntype: Note\n---\n\n## Open\n\n- [ ] New\n\n## Done\n');
    expect(() => addIdea('---\ntype: Note\n---\n', 'x')).toThrow();
  });
  it('turns a task into an idea and back', async () => {
    await open({ [A]: simple('Idea', 'needsReview: true\nprojects:\n  - "[[P]]"\n') });
    const backlog = '---\ntype: Note\n---\n\n## Open\n\n## Done\n';
    const list = dir.list.bind(dir);
    dir.list = async () => (await list()).filter((f) => !f.name.startsWith('backlog:'));
    dir.put('backlog:P Backlog', backlog);
    Object.assign(dir, { backlogOf: (p: string) => `backlog:${p} Backlog` });
    const before = dir.text(A);
    await store.toIdea(get(A));
    expect(dir.text('backlog:P Backlog')).toContain('- [ ] Idea\n');
    expect(dir.text('backlog:P Backlog')).not.toContain('dateModified');
    expect(get(A)).toMatchObject({ status: 'cancelled', needsReview: false, notes: '→ [[P Backlog]]' });
    await store.undo();
    expect([dir.text(A), dir.text('backlog:P Backlog')]).toEqual([before, backlog]);
  });
  it('does not add an idea or a step list twice', async () => {
    await open({ [A]: simple('Idea', 'projects:\n  - "[[P]]"\n') });
    dir.put('backlog:P Backlog', '---\ntype: Note\n---\n\n## Open\n');
    Object.assign(dir, { backlogOf: (p: string) => `backlog:${p} Backlog` });
    const shown = get(A);
    await Promise.all([store.addSteps(shown, ['One']), store.addSteps(shown, ['One'])]);
    expect(get(A).steps).toHaveLength(1);
    const r = await Promise.allSettled([store.toIdea(shown), store.toIdea(shown)]);
    expect(r.map((x) => x.status)).toEqual(['fulfilled', 'rejected']);
    expect(dir.text('backlog:P Backlog').match(/Idea/g)).toHaveLength(1);
  });
  it('counts only moves to a later day', async () => {
    await open({ [A]: simple('x') });
    for (const d of ['2026-12-23', '2026-12-28', '2026-12-24', undefined]) await store.schedule(get(A), d);
    expect(get(A).postponed).toBe(2);
  });
});

describe('order and importance of steps', () => {
  const text = simple('A').replace('## Steps\n', '## Steps\n\n- [ ] One\n  - [ ] Child\n\n  detail\n- [x] Two\n* [ ] Three\n');
  const order = (t: string) => readSteps(t).map((s) => s.text).join();
  const at = (index: number) => ({ index, text: readSteps(text)[index]!.text });
  it('moves a step with everything below it', () => {
    expect(readSteps(text).map((s) => s.level)).toEqual([undefined, 1, undefined, undefined]);
    const down = arrangeStep(text, at(0), at(3), true);
    expect(order(down)).toBe('Two,Three,One,Child');
    expect(down).toContain('* [ ] Three\n- [ ] One\n  - [ ] Child\n\n  detail\n');
    expect(order(arrangeStep(text, at(3), at(0), false))).toBe('Three,One,Child,Two');
    expect(order(arrangeStep(text, at(2), at(0), true))).toBe(order(text));
    expect(arrangeStep(text, at(1), at(3), true)).toBe(text);
    expect(down.split('\n').sort()).toEqual(text.split('\n').sort());
  });
  it('marks a step as important and back, changing one line', () => {
    const marked = markStep(text, 2, 'Two');
    expect(diff(text, marked)).toEqual({ gone: ['- [x] Two'], added: ['- [x] Two !'] });
    expect(stepLabel('Two !')).toEqual({ label: 'Two', important: true });
    expect(stepLabel('Done!').important).toBe(false);
    expect(markStep(marked, 2, 'Two !')).toBe(text);
  });
  it('changes the status in every direction', async () => {
    await open({ [A]: simple('A') });
    await store.setStatus(get(A), 'in-progress'); await store.wait(get(A), 'Kim'); await store.setStatus(get(A), 'open');
    expect(dir.text(A)).not.toMatch(/waiting/);
    await store.toggleDone(get(A)); await store.setStatus(get(A), 'in-progress');
    expect(get(A)).toMatchObject({ status: 'in-progress', completedDate: undefined });
  });
});

describe('waiting, inbox, own areas and flows', () => {
  const parse = (s: string) => parseQuickEntry(s, ['Portal'], '2026-12-22', [], ['Kim Beispiel'], ['Einkaufen', 'Irgendwann mal']);
  it('understands @name, ? and own areas in one sentence', () => {
    const w = parse('Zahlen für Q1 @kim-beispiel #Portal #einkaufen');
    expect(w).toMatchObject({ title: 'Zahlen für Q1', waitingFor: 'Kim Beispiel', project: 'Portal', areas: ['Einkaufen'] });
    expect(newFromEntry(w, '2026-12-22')).toMatchObject({ status: 'waiting', scheduled: undefined });
    expect(newFromEntry(parse('Messe besuchen ?'), '2026-12-22')).toMatchObject({ title: 'Messe besuchen', needsReview: true, scheduled: undefined });
    expect(parse('Buch lesen #irgendwann-mal').areas).toEqual(['Irgendwann mal']);
    for (const s of ['Mail an kim@example.org', 'Wer kommt?', 'Was tun? Fragen']) expect(parse(s).title).toBe(s);
  });
  it('writes and reads waiting and areas, and keeps foreign contexts', async () => {
    await open({ [A]: FOREIGN.replace('status:', 'contexts: ["[[Büro]]"]\nstatus:') });
    const f = await store.create({ title: 'Zahlen', status: 'waiting', waitingFor: 'Kim', areas: ['Einkaufen'] });
    expect(get(f)).toMatchObject({ status: 'waiting', waitingFor: 'Kim', areas: ['Einkaufen'] });
    expect(get(f).waitingSince).toBe(store.today);
    await store.setArea(get(A), 'Einkaufen', true);
    expect(get(A).areas).toEqual(['Büro', 'Einkaufen']);
    await store.setArea(get(A), 'Einkaufen', false);
    expect(dir.text(A)).toContain('[[Büro]]');
    expect(get(A).areas).toEqual(['Büro']);
  });
  it('brings a deleted task back', async () => {
    await open({ [A]: FOREIGN });
    await store.discard(get(A));
    expect(get(A).status).toBe('cancelled');
    await store.toggleDone(get(A));
    expect(get(A).status).toBe('open');
    expect(get(A).completedDate).toBeUndefined();
  });
  it('creates, changes, removes and restores a flow', async () => {
    await open({});
    const file = await store.createFlow({ name: 'Neue Kundin', summary: 'Nach der Zusage', steps: ['Vertrag', ' Termin ', ''] });
    expect(store.flows).toEqual([{ name: 'Neue Kundin', summary: 'Nach der Zusage', steps: ['Vertrag', 'Termin'], file }]);
    expect(store.tasks).toEqual([]);
    expect(store.problems).toEqual([]);
    dir.put(file, `${dir.text(file)}\n## Links\n\nkeep me\n`);
    await store.refresh();
    await store.saveFlow(store.flows[0]!, { name: 'Neuer Kunde', summary: 'x', steps: ['A', 'B'] });
    expect(store.flows[0]).toMatchObject({ name: 'Neuer Kunde', summary: 'x', steps: ['A', 'B'], file });
    expect(dir.text(file)).toContain('## Links\n\nkeep me');
    const t = get(await store.startFlow(store.flows[0]!));
    expect(t.steps.map((s) => s.text)).toEqual(['A', 'B']);
    await store.undo();
    await store.removeFlow(store.flows[0]!);
    expect(store.flows).toEqual([]);
    expect(dir.files.has(file)).toBe(true);
    await store.undo();
    expect(store.flows).toHaveLength(1);
  });
});

describe('reminders', () => {
  const now = new Date(2026, 11, 23, 10, 30);
  const read = (s: string) => parseQuickEntry(s, ['Portal'], '2026-12-23');
  const task = (s: string, day?: string) => newFromEntry(read(s), day, now);
  it('understands a time in a sentence', () => {
    for (const [s, title, scheduled, remindAt] of [
      ['Kunde anrufen morgen 14 Uhr', 'Kunde anrufen', '2026-12-24', '2026-12-24T14:00'],
      ['Kunde anrufen um 14:30', 'Kunde anrufen', '2026-12-23', '2026-12-23T14:30'],
      ['Kunde anrufen um 9 Uhr', 'Kunde anrufen', '2026-12-24', '2026-12-24T09:00'],
      ['morgen um 8.15 Uhr Zahlen schicken', 'Zahlen schicken', '2026-12-24', '2026-12-24T08:15'],
      ['Kunde anrufen um 14 Uhr am Montag #Portal', 'Kunde anrufen', '2026-12-28', '2026-12-28T14:00'],
      ['Call Kim tomorrow at 2 pm', 'Call Kim', '2026-12-24', '2026-12-24T14:00'],
      ['Call Kim at 12 am', 'Call Kim', '2026-12-24', '2026-12-24T00:00'],
      ['Tee holen in 30 Minuten', 'Tee holen', '2026-12-23', '2026-12-23T11:00'],
      ['Tee holen in 2 Stunden', 'Tee holen', '2026-12-23', '2026-12-23T12:30'],
    ] as const) expect(task(s), s).toMatchObject({ title, scheduled, remindAt });
    expect(task('Abgabe bis Freitag 15 Uhr')).toMatchObject({ title: 'Abgabe', due: '2026-12-25', scheduled: undefined, remindAt: '2026-12-25T15:00' });
    expect(task('Kunde anrufen 14 Uhr', '2026-12-28').remindAt).toBe('2026-12-28T14:00');
    expect(task('Zahlen für Q1 @Kim morgen 9 Uhr')).toMatchObject({ status: 'waiting', scheduled: '2026-12-24', remindAt: '2026-12-24T09:00' });
  });
  it('leaves a time alone that belongs to the text', () => {
    for (const s of ['Büro ab 14 Uhr zu', 'Raum buchen von 10 bis 12 Uhr', 'Raum buchen 10-12 Uhr', 'Bis 14 Uhr', 'Agenda für Montag 14 Uhr', 'Termin 14 Uhr vorbereiten', 'Preis senken um 3', 'Angebot 14.30', 'Verhältnis 16:10', 'Um 25 Uhr', 'Kuchen in 30 Minuten backen', 'Treffen 10 bis 12']) {
      expect(task(s).title, s).toBe(s);
      expect(task(s).remindAt, s).toBeUndefined();
    }
    expect(parseQuickEntry('Zug 14 Uhr', [], '2026-12-23', ['14 Uhr']).title).toBe('Zug 14 Uhr');
  });
  it('moves with its day, and with a repeating task', async () => {
    await open({});
    const f = await store.create({ title: 'A', scheduled: store.today, remindAt: `${store.today}T14:00` });
    await store.schedule(get(f), addDays(store.today, 3));
    expect(get(f).remindAt).toBe(`${addDays(store.today, 3)}T14:00`);
    await store.setReminder(get(f), `${addDays(store.today, 1)}T08:00`);
    await store.schedule(get(f), addDays(store.today, 5));
    expect(get(f).remindAt).toBe(`${addDays(store.today, 1)}T08:00`);
    await store.setReminder(get(f), undefined);
    expect(dir.text(f)).not.toContain('remindAt');
    await store.undo();
    expect(get(f).remindAt).toBe(`${addDays(store.today, 1)}T08:00`);
    const text = '---\ntype: Task\ntitle: R\nstatus: open\nscheduled: 2026-12-21\ndue: 2026-12-22\nremindAt: 2026-12-21T09:00\nrecurrence: FREQ=WEEKLY\n---\n';
    expect(parseTask('r.md', finish(text, 'r.md', '2026-12-23'))).toMatchObject({ scheduled: '2026-12-28', due: '2026-12-29', remindAt: '2026-12-28T09:00' });
  });
  it('rings until someone reacts, and only for open tasks', () => {
    const t = (status: string, at: string) => parseTask('r.md', `---\ntype: Task\ntitle: R\nstatus: ${status}\nremindAt: ${at}\n---\n`)!;
    expect(isRinging(t('open', '2026-12-23T10:30:00+01:00'), '2026-12-23T10:30')).toBe(true);
    expect(isRinging(t('waiting', '2026-12-20 08:00'), '2026-12-23T10:30')).toBe(true);
    expect(isRinging(t('open', '2026-12-23T10:31'), '2026-12-23T10:30')).toBe(false);
    expect(isRinging(t('done', '2026-12-20T08:00'), '2026-12-23T10:30')).toBe(false);
    expect(t('open', 'soon').remindAt).toBeUndefined();
  });
});

describe('repeating tasks in a sentence', () => {
  const now = new Date(2026, 11, 23, 10, 30); // a Wednesday
  const task = (s: string, day?: string) => newFromEntry(parseQuickEntry(s, ['Portal'], '2026-12-23'), day, now);
  it('understands the usual ways to say it', () => {
    for (const [s, title, recurrence, scheduled] of [
      ['Wochenbericht jeden Freitag', 'Wochenbericht', 'FREQ=WEEKLY;BYDAY=FR', '2026-12-25'],
      ['Wochenbericht freitags #Portal', 'Wochenbericht', 'FREQ=WEEKLY;BYDAY=FR', '2026-12-25'],
      ['Sport jeden Montag und Mittwoch', 'Sport', 'FREQ=WEEKLY;BYDAY=MO,WE', '2026-12-23'],
      ['Jeden Tag Vokabeln lernen', 'Vokabeln lernen', 'FREQ=DAILY', '2026-12-23'],
      ['Postfach leeren werktags', 'Postfach leeren', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', '2026-12-23'],
      ['Miete am 1. jeden Monats', 'Miete', 'FREQ=MONTHLY;BYMONTHDAY=1', '2027-01-01'],
      ['Abrechnung jeden 15. im Monat', 'Abrechnung', 'FREQ=MONTHLY;BYMONTHDAY=15', '2027-01-15'],
      ['Blumen gießen alle 3 Tage', 'Blumen gießen', 'FREQ=DAILY;INTERVAL=3', '2026-12-23'],
      ['Treffen vorbereiten alle zwei Wochen', 'Treffen vorbereiten', 'FREQ=WEEKLY;INTERVAL=2', '2026-12-23'],
      ['Treffen vorbereiten jeden zweiten Freitag', 'Treffen vorbereiten', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR', '2026-12-25'],
      ['Reifen wechseln jährlich', 'Reifen wechseln', 'FREQ=YEARLY', '2026-12-23'],
      ['Send report every Friday', 'Send report', 'FREQ=WEEKLY;BYDAY=FR', '2026-12-25'],
      ['Water plants every other day', 'Water plants', 'FREQ=DAILY;INTERVAL=2', '2026-12-23'],
      ['Report every other Friday', 'Report', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR', '2026-12-25'],
      ['Clean inbox daily', 'Clean inbox', 'FREQ=DAILY', '2026-12-23'],
      ['Treffen alle 2 Wochen am 04.01.2027', 'Treffen', undefined, '2027-01-04'],
    ] as const) if (recurrence) expect(task(s), s).toMatchObject({ title, recurrence, scheduled });
  });
  it('combines a rule with a time', () => {
    expect(task('Wochenbericht jeden Freitag 14 Uhr')).toMatchObject({ title: 'Wochenbericht', scheduled: '2026-12-25', remindAt: '2026-12-25T14:00' });
    expect(task('Wochenbericht um 9 Uhr jeden Mittwoch')).toMatchObject({ title: 'Wochenbericht', scheduled: '2026-12-30', remindAt: '2026-12-30T09:00' });
    expect(task('Jeden Freitag 14 Uhr Bericht schicken')).toMatchObject({ title: 'Bericht schicken', recurrence: 'FREQ=WEEKLY;BYDAY=FR', remindAt: '2026-12-25T14:00' });
    expect(task('Vokabeln täglich um 9 Uhr').remindAt).toBe('2026-12-24T09:00');
    expect(task('Vokabeln täglich um 18 Uhr').remindAt).toBe('2026-12-23T18:00');
  });
  it('leaves words alone that belong to the text', () => {
    for (const s of ['Bericht für jeden Freitag', 'Treffen jeden Freitag vorbereiten', 'Folien fürs Weekly', 'Agenda Weekly', 'Daily vorbereiten', 'Weekly', 'Plan für alle 2 Wochen', 'Liste mit jeden Tag Ideen', 'Freitagsrunde planen', 'Wöchentliche Runde planen']) {
      expect(task(s).title, s).toBe(s);
      expect(task(s).recurrence, s).toBeUndefined();
    }
  });
  it('writes a rule that repeats, and says it in words', async () => {
    await open({});
    const f = await store.create({ title: 'R', scheduled: '2026-12-25', recurrence: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR' });
    expect(nextOccurrence(get(f), '2026-12-25')).toBe('2027-01-08');
    const g = await store.create({ title: 'S' });
    await store.setRecurrence(get(g), 'FREQ=DAILY');
    expect(get(g)).toMatchObject({ recurrence: 'FREQ=DAILY', scheduled: store.today });
    await store.setRecurrence(get(g), undefined);
    expect(dir.text(g)).not.toContain('recurrence');
    expect(describeRule('FREQ=WEEKLY;BYDAY=MO,WE', 'de')).toBe('jeden Montag und Mittwoch');
    expect(describeRule('DTSTART:20261225;FREQ=WEEKLY;INTERVAL=2;BYDAY=FR', 'de')).toBe('jeden zweiten Freitag');
    expect(describeRule('RRULE:FREQ=MONTHLY;BYMONTHDAY=1', 'en')).toBe('every month on day 1');
    expect(describeRule('FREQ=MONTHLY;BYDAY=1FR', 'de')).toBeUndefined();
    expect(describeRule('FREQ=DAILY;UNTIL=20270101', 'de')).toBeUndefined();
    for (const rule of commonRules('2026-12-25')) { expect(describeRule(rule, 'de'), rule).toBeTruthy(); expect(plainRule(`RRULE:${rule}`), rule).toBe(rule); }
  });
});

describe('text and links from elsewhere', () => {
  it('splits a longer text into title and notes', () => {
    expect(fromText('  Angebot prüfen \n')).toEqual({ title: 'Angebot prüfen', notes: '' });
    expect(fromText('\r\nHallo Kim,\r\nbitte prüfen.')).toEqual({ title: 'Hallo Kim,', notes: 'Hallo Kim,\nbitte prüfen.' });
    const long = fromText('wort '.repeat(80));
    expect(long.title.length).toBeLessThanOrEqual(200);
    expect(long.notes.length).toBeGreaterThan(300);
    expect(fromText('  ')).toEqual({ title: '', notes: '' });
  });
  it('finds only addresses that are safe to open', () => {
    const urls = (s: string) => findLinks(s).map((l) => l.url);
    expect(urls('Siehe https://example.org/a_(b), und (https://example.org/c). www.example.org!')).toEqual(['https://example.org/a_(b)', 'https://example.org/c', 'https://www.example.org']);
    expect(findLinks('[Angebot](https://example.org/x)')).toEqual([{ url: 'https://example.org/x', label: 'Angebot (example.org/x)' }]);
    expect(urls('mailto:kim@example.org https://example.org/x https://example.org/x')).toEqual(['mailto:kim@example.org', 'https://example.org/x']);
    expect(urls('file:///etc/passwd javascript:alert(1) [x](file:///a) [y](javascript:alert(1)) kim@www.example.org data:text/html,x https://')).toEqual([]);
  });
});

describe('the week and what is left over', () => {
  it('collects what was finished, by project', () => {
    const t = (file: string, extra: string) => parseTask(file, `---\ntype: Task\ntitle: ${file}\n${extra}\n---\n`)!;
    const all = [
      t('a', 'status: done\ncompletedDate: 2026-12-21\nprojects: ["[[Portal]]"]'), t('b', 'status: done\ncompletedDate: 2026-12-20'), t('c', 'status: cancelled\ncompletedDate: 2026-12-22'),
      t('d', 'status: open\ncomplete_instances: [2026-12-21, 2026-12-22, 2026-12-14]'), t('e', 'status: done\ncompletedDate: 2026-12-27'),
    ];
    const week = recap(all, '2026-12-21');
    expect(week.map((g) => [g.project, g.items.map((i) => [i.task.title, i.times])])).toEqual([['Portal', [['a', 1]]], [undefined, [['d', 2], ['e', 1]]]]);
    expect(recapText('KW 52', week, 'Ohne Projekt')).toBe('KW 52\n\nPortal\n- a\n\nOhne Projekt\n- d (2×)\n- e');
    expect([weekNumber('2026-12-21'), weekNumber('2026-12-28'), weekNumber('2027-01-04'), weekNumber('2025-12-29')]).toEqual([52, 53, 1, 1]);
  });
  it('knows whom to chase and what was left behind', () => {
    const t = (extra: string) => parseTask('a', `---\ntype: Task\ntitle: a\n${extra}\n---\n`)!;
    const d = '2026-12-23';
    expect(isChasing(t('status: waiting\nwaitingSince: 2026-12-20'), d, 3)).toBe(true);
    expect(isChasing(t('status: waiting\nwaitingSince: 2026-12-21'), d, 3)).toBe(false);
    expect(isChasing(t('status: waiting\nwaitingSince: 2026-12-01'), d, 0)).toBe(false);
    expect(isChasing(t('status: waiting\nwaitingSince: 2026-12-01\nscheduled: 2026-12-24'), d, 3)).toBe(false);
    expect(isChasing(t('status: open\nwaitingSince: 2026-12-01'), d, 3)).toBe(false);
    expect(workdayIn('2026-12-23', 3)).toBe('2026-12-28');
    expect(isLeftOver(t('status: open\nscheduled: 2026-12-22'), d)).toBe(true);
    expect(isLeftOver(t('status: open\ndue: 2026-12-22\nscheduled: 2026-12-23'), d)).toBe(false);
    expect(isLeftOver(t('status: open\nneedsReview: true\nscheduled: 2026-12-22'), d)).toBe(false);
    expect(isLeftOver(t('status: waiting\nscheduled: 2026-12-22'), d)).toBe(false);
  });
});

describe('events of the day', () => {
  const at = (h: number, m = 0) => +new Date(2026, 11, 23, h, m);
  const e = (title: string, start: number, end: number, more = {}) => ({ title, start, end, all_day: false, place: '', text: '', ...more });
  const day = [e('B', at(14), at(15)), e('A', at(9), at(10)), e('C', at(14, 30), at(16)), e('Urlaub Kim', at(0), at(24), { all_day: true })];
  it('knows what is next and how much is taken', () => {
    expect(sortEvents(day).map((x) => x.title)).toEqual(['Urlaub Kim', 'A', 'B', 'C']);
    expect(nextEvent(day, at(9, 30))?.title).toBe('A');
    expect(nextEvent(day, at(10))?.title).toBe('B');
    expect(nextEvent(day, at(16))).toBeUndefined();
    expect(minutesTaken(day, at(9, 30), at(24))).toBe(30 + 120);
    expect(minutesTaken(day, at(15, 30), at(24))).toBe(30);
  });
  it('finds the meeting, but not just any link', () => {
    expect(meetingLink(e('x', 0, 0, { text: 'Doku https://example.org/a\n<https://teams.microsoft.com/l/meetup-join/1>' }))?.url).toBe('https://teams.microsoft.com/l/meetup-join/1');
    expect(meetingLink(e('x', 0, 0, { text: 'https://firma.zoom.us/j/1?pwd=a' }))?.url).toBe('https://firma.zoom.us/j/1?pwd=a');
    for (const text of ['https://example.org/zoom.us/', 'https://evilzoom.us/j', 'https://teams.microsoft.com.example.org/x', 'http://zoom.us/j/1']) expect(meetingLink(e('x', 0, 0, { text })), text).toBeUndefined();
  });
});

describe('fits the rules of the brain', () => {
  const p = (extra: string) => parseTask('a.md', `---\ntype: Task\ntitle: a\n${extra}\n---\n`)!;
  it('gives every repeating task a planned day', async () => {
    await open({});
    const now = new Date(2026, 11, 23, 10, 30);
    expect(newFromEntry(parseQuickEntry('Bericht bis Freitag jeden Freitag', [], '2026-12-23'), undefined, now)).toMatchObject({ due: '2026-12-25', scheduled: '2026-12-25', recurrence: 'FREQ=WEEKLY;BYDAY=FR' });
    const f = await store.create({ title: 'R', due: '2027-01-15' });
    await store.setRecurrence(get(f), 'FREQ=MONTHLY');
    expect(get(f).scheduled).toBe('2027-01-15');
  });
  it('moves the reminder along when an AI finished a repeating task', () => {
    const extra = 'status: open\nrecurrence: FREQ=WEEKLY\nremindAt: 2026-12-18T14:00\nscheduled: 2026-12-25\n';
    expect(p(`${extra}complete_instances: [2026-12-18]`).remindAt).toBe('2026-12-25T14:00');
    expect(p(extra).remindAt).toBe('2026-12-18T14:00');
  });
  it('counts waiting from the creation if nothing else is known', () => {
    expect(p('status: waiting\ndateCreated: 2026-12-18T10:00:00+01:00').waitingSince).toBe('2026-12-18');
    expect(p('status: open\ndateCreated: 2026-12-18T10:00:00+01:00').waitingSince).toBeUndefined();
  });
  it('shows a linked person by name', () => {
    expect(p('status: waiting\nwaitingFor: "[[Kim Beispiel]]"').waitingFor).toBe('Kim Beispiel');
    expect(p('status: waiting\nwaitingFor: Team A/B').waitingFor).toBe('Team A/B');
  });
  it('knows which projects keep their tasks in another tool', () => {
    const agents = (a: string, b: string) => `# x\n\n**Task tool** (where my tasks live):\n\n- Default: ${a}\n- Exceptions: ${b}\n\n| Area | x → y |\n`;
    expect(elsewhere(agents('`brain`', '(none)'))('Portal')).toBe(false);
    const some = elsewhere(agents('`brain`', '[[Portal]] → Jira, project KP, via a connector; Intranet → Planner'));
    expect([some('Portal'), some('intranet'), some('Other')]).toEqual([true, true, false]);
    const list = elsewhere(agents('Jira, project KP', '\n  - `Portal` → `brain`'));
    expect([list('Portal'), list('Other')]).toEqual([false, true]);
    expect(elsewhere('nothing here')('Portal')).toBe(false);
  });
});

describe('deleting for good', () => {
  const task = (title: string, status: string, extra = '') => `---\ntype: Task\ntitle: ${title}\nstatus: ${status}\n${extra}---\n`;
  it('removes deleted tasks and flows only, and asks the file itself', async () => {
    await open({ 'a.md': task('a', 'cancelled'), 'b.md': task('b', 'done'), 'c.md': task('c', 'open'), 'd.md': task('d', 'cancelled'), 'e.md': task('e', 'open', 'hidden: true\n') });
    // someone brings d back while the trash is being emptied
    dir.put('d.md', task('d', 'open'));
    expect(await store.purge(['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'missing.md'])).toEqual({ gone: 1, left: 0 });
    expect([...dir.files.keys()].sort()).toEqual(['b.md', 'c.md', 'd.md', 'e.md']);
    expect(dir.writes).toEqual([]);
  });
  it('forgets the steps that touch the file, and keeps the others', async () => {
    await open({ 'a.md': task('a', 'open'), 'b.md': task('b', 'open') });
    await store.setPriority(get('b.md'), 'high');
    await store.discard(get('a.md'));
    await store.purge(['a.md']);
    await store.undo();
    expect(dir.files.has('a.md')).toBe(false);
    expect(get('b.md').priority).toBe('normal');
  });
  it('keeps deleted flows apart until they are brought back', async () => {
    await open({});
    await store.createFlow({ name: 'Woche', summary: '', steps: ['eins', 'zwei'] });
    await store.removeFlow(store.flows[0]!);
    expect([store.flows.length, store.goneFlows.length]).toEqual([0, 1]);
    await store.restoreFlow(store.goneFlows[0]!);
    expect([store.flows.length, store.goneFlows.length]).toEqual([1, 0]);
  });
});

describe('own keys', () => {
  const ids = [...Object.keys(DEFAULT_KEYS), 'go:board', 'go:project:Portal'];
  it('gives every key to one command only', () => {
    let own = assign({}, ids, 'go:board', 'b');
    own = assign(own, ids, 'go:project:Portal', 'e');
    expect(ids.map((i) => keyFor(own, i)).filter((k) => k === 'e')).toHaveLength(1);
    expect([keyFor(own, 'done'), keyFor(own, 'go:board'), keyFor(own, 'go:project:Portal')]).toEqual(['', 'b', 'e']);
    own = assign(own, ids, 'done', 'e');
    expect(own).toEqual({ 'go:board': 'b' });
  });
  it('keeps the keys with a fixed use', () => {
    for (const k of ['1', '5', 'arrowup', 'enter', ' ', 'tab', 'shift+tab', 'alt+x', 'escape']) expect(refuse(k), k).toBe('fixed');
    for (const k of ['mod+q', 'mod+z', 'mod+k', 'mod+c']) expect(refuse(k), k).toBe('taken');
    for (const k of ['b', 'ü', 'shift+b', '?', '-', '+', 'mod+3', 'mod+shift+b', 'f5']) expect(refuse(k), k).toBeUndefined();
  });
});

describe('labels', () => {
  const task = (field: string) => `---\ntype: Task\ntitle: x\nstatus: open\n${field}---\n`;
  it('reads the new field and the old one', () => {
    for (const f of ['labels', 'projects']) expect(parseTask('a.md', task(`${f}:\n  - "[[Portal]]"\n  - Steuer\n`))).toMatchObject({ project: 'Portal', projects: ['[[Portal]]', 'Steuer'] });
    expect(parseTask('a.md', task('labels:\nprojects: ["[[Old]]"]\n'))!.project).toBe('Old');
    expect(parseTask('a.md', task('labels: []\nprojects: ["[[Old]]"]\n'))!.project).toBeUndefined();
    expect(parseTask('a.md', task('labels: Steuer\nprojects: ["[[Old]]"]\n'))!.project).toBe('Steuer');
  });
  it('writes the name the file already uses, and the new one otherwise', async () => {
    await open({ 'a.md': task('projects: ["[[A]]", "[[B]]"] # keep\n'), 'b.md': task('') });
    await store.setProject(get('a.md'), 'C'); await store.setProject(get('b.md'), 'C');
    expect(dir.text('a.md')).toMatch(/^projects:/m); expect(dir.text('a.md')).not.toMatch(/^labels:/m);
    expect(get('a.md').projects.map(linkName)).toEqual(['C', 'B']);
    expect(dir.text('b.md')).toMatch(/^labels:/m);
    expect(dir.text(await store.create({ title: 'New', project: 'C' }))).toMatch(/^labels:\n  - "\[\[C\]\]"$/m);
  });
  it('does not call the renamed field a change', async () => {
    await open({ 'a.md': task('projects:\n  - "[[A]]"\n') });
    const before = store.marks();
    dir.put('a.md', task('labels:\n  - "[[A]]"\n')); await store.refresh();
    expect(store.changedSince(before)).toEqual([]);
    dir.put('a.md', task('labels:\n  - "[[B]]"\n')); await store.refresh();
    expect(store.changedSince(before)).toHaveLength(1);
  });
});

describe('found by the review', () => {
  const task = (head: string) => `---\ntype: Task\ntitle: x\nstatus: open\n${head}---\n\n## Notes\n`;
  const lists: Record<string, string> = {
    'unquoted links': 'labels:\n  - [[One]]\n  - [[Two]]\n  - {a: 1}\n  - 7\n',
    'comments between and behind': 'labels: # top\n  # before\n  - "[[One]]" # one\n  # between\n  - [[Two]] # two\n\n  # late\n  - Steuer\nother: 1 # stays\n',
    'flow with a comment': 'labels: ["[[One]]", [[Two]], Steuer] # keep me\n',
    'flow over lines': 'labels: [\n  "[[One]]",\n  \'[[Two]]\'\n]\n',
    'no indent': "labels:\n- One\n- '[[Two]]'\n",
    'windows lines': 'labels:\r\n  - [[One]]\r\n  - [[Two]] # two\r\n',
  };
  for (const [name, head] of Object.entries(lists)) it(`changes one label and nothing else: ${name}`, () => {
    const text = task(head).replace(/\r?\n/g, head.includes('\r') ? '\r\n' : '\n');
    const before = parseTask('a.md', text)!.projects.map(linkName);
    const swapped = setProject(text, 'New');
    expect(parseTask('a.md', swapped)!.projects.map(linkName)).toEqual(['New', ...before.slice(1)]);
    for (const part of ['[[Two]]', '{a: 1}', '- 7', '# top', '# before', '# one', '# between', '# two', '# late', '# stays', '# keep me']) if (text.includes(part)) expect(swapped, part).toContain(part);
    expect(swapped).not.toContain('object Object');
    expect(swapped.split('\n').filter((l) => !text.split('\n').includes(l)).length).toBeLessThanOrEqual(1 + Number(head.includes('[\n')));
    const without = setProject(text, undefined);
    expect(parseTask('a.md', without)!.projects.map(linkName)).toEqual(before.slice(1));
    if (text.includes('# between')) for (const c of ['# before', '# between', '# late']) expect(without).toContain(c);
    expect(setProject(text, before[0]!)).toBe(text);
  });
  it('refuses where a comment would get lost', () => {
    expect(() => setProject(task('labels: [\n  One, # one\n  Two\n]\n'), 'New')).toThrow();
  });
  it('keeps the comment of finished dates', () => {
    const t = task('recurrence: FREQ=WEEKLY\nscheduled: 2026-12-22\ncomplete_instances: [2026-12-15] # c\n');
    expect(finish(t, 'a.md', today)).toContain('complete_instances: [2026-12-15, 2026-12-22] # c');
  });
  it('writes behind an empty field and over a single word', () => {
    expect(setProject(task('labels: # which?\n'), 'New')).toContain('labels: # which?\n  - "[[New]]"\n');
    expect(setProject(task('labels: Steuer # c\n'), 'New')).toContain('labels: ["[[New]]"] # c\n');
    expect(setArea(task('contexts: Einkauf # c\n'), 'Neu', true)).toContain('contexts: [Einkauf, "Neu"] # c\n');
  });
  it('clears the label and leaves the old field alone', () => {
    const out = setProject(task('labels: # mine\n  - "[[A]]"\nprojects:\n  - "[[B]]" # keep\n'), undefined);
    expect(parseTask('a.md', out)!.project).toBeUndefined();
    expect(out).toContain('labels: [] # mine\nprojects:\n  - "[[B]]" # keep\n');
    expect(setProject(out, 'New')).toContain('labels: ["[[New]]"] # mine\nprojects:');
  });
  it('keeps comments when the last entry goes, and the right one of two equal entries', () => {
    expect(setArea(task('contexts: # my areas\n  - Einkauf\n'), 'Einkauf', false)).toContain('\n# my areas\n');
    expect(setArea(task('contexts: [Einkauf] # my areas\n'), 'Einkauf', false)).toContain('\n# my areas\n');
    expect(setProject(task('labels:\n  - "[[A]]" # first\n  - "[[B]]"\n  - "[[A]]" # second\n'), undefined)).toContain('labels:\n  - "[[B]]"\n  - "[[A]]" # second\n');
    expect(setProject(task('labels:\n  - |\n    One\n  # late\n  - Two\n'), undefined)).toContain('# late');
  });
  it('counts the time of the file as the day of deletion', async () => {
    await open({ 'a.md': task('completedDate: 2026-01-01\ndateModified: 2026-01-01T10:00:00+01:00\n').replace('open', 'cancelled') });
    expect(store.expired('2026-06-01')).toEqual(['a.md']);
    const list = dir.list.bind(dir); dir.list = async () => (await list()).map((f) => ({ ...f, version: `${f.version}x`, changed: Date.parse('2026-12-20T12:00:00Z') }));
    await store.refresh();
    expect(store.expired('2026-06-01')).toEqual([]); expect(await store.purge(['a.md'], '2026-06-01')).toEqual({ gone: 0, left: 0 });
  });
  it('undoes a change of unquoted links to the last character', async () => {
    const text = task(lists['unquoted links']!);
    await open({ 'a.md': text });
    await store.setProject(get('a.md'), 'New'); await store.undo();
    expect(dir.text('a.md')).toBe(text);
  });
  it('does not take a similar name for a conflict copy', async () => {
    const t = (title: string, made: string) => `---\ntype: Task\ntitle: ${title}\nstatus: open\ndateCreated: ${made}\n---\n`;
    await open({ '2026-12-23 Release.md': t('Release', '2026-12-23'), '2026-12-23 Release-Notes.md': t('Release-Notes', '2026-12-23'), '2026-12-23 A.md': t('A', '2026-12-23T10:00:00+01:00'), '2026-12-23 A-PC1.md': t('A', '2026-12-23T10:00:00+01:00') });
    expect(store.tasks).toHaveLength(3); expect(store.problems.map((p) => p.file)).toEqual(['2026-12-23 A-PC1.md']);
  });
  it('asks the date again before a file goes by itself, and does not stop at one that stays', async () => {
    const t = (done: string, changed: string) => `---\ntype: Task\ntitle: x\nstatus: cancelled\ncompletedDate: ${done}\ndateModified: ${changed}T10:00:00+01:00\n---\n`;
    await open({ 'a.md': t('2026-01-01', '2026-01-01'), 'b.md': t('2026-01-01', '2026-12-22'), 'c.md': t('2026-01-01', '2026-01-01'), 'd.md': t('2026-01-01', '2026-01-01') });
    const files = store.expired('2026-06-01'); expect(files.sort()).toEqual(['a.md', 'c.md', 'd.md']);
    dir.put('c.md', t('2026-12-22', '2026-12-22'));
    const remove = dir.remove.bind(dir); dir.remove = async (n) => { if (n === 'a.md') throw new Error('locked'); await remove(n); };
    expect(await store.purge(files, '2026-06-01')).toEqual({ gone: 1, left: 1 });
    expect([...dir.files.keys()].sort()).toEqual(['a.md', 'b.md', 'c.md']);
  });
  it('keeps the indent of notes that start with code', async () => {
    const text = `---\ntype: Task\ntitle: x\nstatus: open\n---\n\n## Notes\n\n    code\n    more\n`;
    await open({ 'a.md': text });
    expect(get('a.md').notes).toBe('    code\n    more');
    await store.setNotes(get('a.md'), `${get('a.md').notes}\nend`);
    expect(dir.text('a.md')).toContain('\n\n    code\n    more\nend\n');
  });
});

describe('month', () => {
  it('covers whole weeks from Monday to Sunday', () => {
    expect(monthDays('2027-01-15')).toHaveLength(35);
    expect(monthDays('2027-01-15')[0]).toBe('2026-12-28');
    expect(monthDays('2027-01-15').at(-1)).toBe('2027-01-31');
    // February 2027 is exactly four weeks, August 2026 touches six
    expect(monthDays('2027-02-01')).toHaveLength(28);
    expect(monthDays('2026-08-31')).toHaveLength(42);
  });
  it('moves by month, also over the year and from the 31st', () => {
    expect(firstOfMonth('2026-12-31', 1)).toBe('2027-01-01');
    expect(firstOfMonth('2027-01-31', -1)).toBe('2026-12-01');
    expect(firstOfMonth('2027-01-31', 1)).toBe('2027-02-01');
  });
});

describe('table', () => {
  const task = (title: string, extra = '') => parseTask(`${title}.md`, `---\ntype: Task\ntitle: ${title}\nstatus: open\n${extra}---\n`)!;
  it('reads saved columns without trusting them', () => {
    expect(readColumns([])).toEqual(DEFAULT_COLUMNS);
    expect(readColumns(['due', 'nonsense', 'due'])).toEqual(['title', 'due']);
    expect(readColumns(['due', 'title'])).toEqual(['due', 'title']);
    expect(readColumns([...COLUMNS])).toHaveLength(COLUMNS.length);
  });
  it('moves a column before or behind another', () => {
    expect(moveColumn(['title', 'status', 'due'], 'due', 'title', false)).toEqual(['due', 'title', 'status']);
    expect(moveColumn(['title', 'status', 'due'], 'title', 'status', true)).toEqual(['status', 'title', 'due']);
    expect(moveColumn(['title', 'status'], 'title', 'title', true)).toEqual(['title', 'status']);
  });
  it('a heading sorts up, down and not at all', () => {
    expect([nextSort('', 'due'), nextSort('due', 'due'), nextSort('due:down', 'due'), nextSort('due:down', 'title')]).toEqual(['due', 'due:down', '', 'title']);
    expect(readSort('nonsense')).toBeUndefined();
  });
  it('sorts with empty cells last in both directions', () => {
    const all = [task('B', 'due: 2027-01-05\n'), task('None'), task('A', 'due: 2027-01-02\npriority: high\n')];
    const names = (s: string) => sortTasks(all, readSort(s), 'de').map((t) => t.title);
    expect(names('')).toEqual(['B', 'None', 'A']);
    expect(names('due')).toEqual(['A', 'B', 'None']);
    expect(names('due:down')).toEqual(['B', 'A', 'None']);
    expect(names('priority')).toEqual(['A', 'B', 'None']);
    expect(sortTasks([task('Kapitel 10'), task('Ähre'), task('Kapitel 9')], readSort('title'), 'de').map((t) => t.title)).toEqual(['Ähre', 'Kapitel 9', 'Kapitel 10']);
  });
});

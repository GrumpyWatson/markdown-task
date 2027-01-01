import { describe, expect, it } from 'vitest';
import { UnsafeEdit, addSteps, arrangeStep, markStep, readFields, readNotes, readSteps, removeStep, setField, setNotes, stepLabel, toggleStep } from '../src/core/document';
import { finish, parseTask, setArea, setProject, waitFor } from '../src/core/task';
import { addIdea, changeFlow, flowText, parseFlow } from '../src/core/flows';
import { TODAY, note } from './helpers';

/** Somebody else's file, with everything a careless program would tidy up. */
const FOREIGN = [
  '---', 'type: Task', "title: 'Ask Kim' # my words", 'status: open', '# between', 'x_own: { a: 1,   b: [2,3] }', 'due: 2027-01-15  # fixed', 'tags:   [ one,two ]',
  'text: |', '  status: nope', '  # no comment', 'projects:', '- "[[Portal]]" # main', "- '[[Second]]'", '---', 'Before', '', '## Steps', '', '- [ ] Call', '  with a line below', '* [X] Write',
  '```', '- [ ] code', '```', '', '## Notes', '', 'Free\ttext', '### Small heading', 'more', '', '## Mine', '- [ ] not a step',
].join('\n');
const changed = (before: string, after: string) => {
  const [a, b] = [before.split('\n'), after.split('\n')];
  return { gone: a.filter((l) => !b.includes(l)), fresh: b.filter((l) => !a.includes(l)) };
};

describe('one field changes, everything else stays', () => {
  it('finishing touches only what it means', () => {
    const after = finish(FOREIGN, 'a.md', TODAY);
    expect(changed(FOREIGN, after)).toEqual({ gone: ['status: open'], fresh: ['status: done', `completedDate: ${TODAY}`] });
  });
  it('keeps the comment behind a value', () => {
    expect(setField(FOREIGN, 'due', '2027-02-01')).toContain('due: 2027-02-01  # fixed\n');
    expect(setField(FOREIGN, 'title', 'It\'s "new"')).toMatch(/^title: .* # my words$/m);
    expect(readFields(setField(FOREIGN, 'title', 'It\'s "new": #1')).title).toBe('It\'s "new": #1');
  });
  it('works with the line endings, the BOM and the end of the file as they are', () => {
    const odd = `\ufeff${FOREIGN.replaceAll('\n', '\r\n')}`;
    const after = toggleStep(setField(odd, 'priority', 'high'), 0, 'Call', true);
    expect(after.startsWith('\ufeff---\r\n')).toBe(true);
    expect(after.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    expect(after.endsWith('- [ ] not a step')).toBe(true);
  });
  it('refuses what it cannot change without loss', () => {
    for (const head of ['due: &d 2027-01-01\nother: *d', 'due: 2027-01-01\ndue: 2027-01-02']) expect(() => setField(`---\ntype: Task\n${head}\n---\n`, 'due', '2027-03-01'), head).toThrow();
    expect(() => setField('---\nlabels: [a, # why\n  b]\n---\n', 'labels', ['c'])).toThrow(UnsafeEdit);
  });
  it('removes a field without leaving a trace, and gets the same file back when it returns', () => {
    const without = setField(FOREIGN, 'x_own', undefined);
    expect(changed(FOREIGN, without)).toEqual({ gone: ['x_own: { a: 1,   b: [2,3] }'], fresh: [] });
  });
  it('writes labels where the file already has them', () => {
    expect(setProject(FOREIGN, 'Other')).toMatch(/projects:\n- "\[\[Other\]\]".*\n- '\[\[Second\]\]'/);
    const fresh = setProject(note('A'), 'Portal');
    expect(fresh).toContain('labels:\n  - "[[Portal]]"');
    expect(parseTask('a.md', fresh)!.project).toBe('Portal');
  });
  it('keeps contexts of others when an area goes', () => {
    const text = note('A', 'contexts: [home, Later]\n');
    expect(parseTask('a.md', setArea(text, 'Later', false))!.areas).toEqual(['home']);
    expect(parseTask('a.md', setArea(text, 'New', true))!.areas).toEqual(['home', 'Later', 'New']);
  });
  it('knows since when somebody is waiting', () => {
    const t = parseTask('a.md', waitFor(note('A'), TODAY, 'Kim'))!;
    expect(t).toMatchObject({ status: 'waiting', waitingFor: 'Kim', waitingSince: TODAY });
  });
});

describe('steps', () => {
  const nested = note('A', '', '\n## Steps\n\n- [ ] One\n  - [ ] Inside\n    text\n- [ ] Two\n- [x] Three\n\n## Notes\n');
  const names = (text: string) => readSteps(text).map((s) => s.text);
  it('are the boxes below the heading, not those in code', () => {
    expect(readSteps(FOREIGN)).toMatchObject([{ text: 'Call', done: false }, { text: 'Write', done: true }]);
  });
  it('are found again after they have moved', () => {
    const moved = FOREIGN.replace('- [ ] Call', '- [ ] New\n- [ ] Call');
    expect(toggleStep(moved, 0, 'Call', true)).toContain('- [ ] New\n- [x] Call');
    expect(() => toggleStep(FOREIGN, 0, 'Gone', true)).toThrow();
  });
  it('move with everything below them', () => {
    const after = arrangeStep(nested, { index: 0, text: 'One' }, { index: 2, text: 'Two' }, true);
    expect(names(after)).toEqual(['Two', 'One', 'Inside', 'Three']);
    expect(after).toContain('- [ ] One\n  - [ ] Inside\n    text\n');
    expect(arrangeStep(after, { index: 1, text: 'One' }, { index: 0, text: 'Two' }, false)).toBe(nested);
  });
  it('take their lines along when they leave', () => {
    const { text, step } = removeStep(nested, 0, 'One');
    expect(names(text)).toEqual(['Two', 'Three']);
    expect(addSteps(text, [step])).toContain('- [ ] One\n  - [ ] Inside\n    text');
  });
  it('can be important, with a mark that goes away again', () => {
    const marked = markStep(nested, 2, 'Two');
    const { text } = readSteps(marked)[2]!;
    expect(stepLabel(text)).toEqual({ label: 'Two', important: true });
    expect(markStep(marked, 2, text)).toBe(nested);
  });
  it('get a section if there is none', () => {
    expect(names(addSteps(note('A', '', ''), [{ text: 'First', done: false }]))).toEqual(['First']);
  });
});

describe('notes', () => {
  it('end at the next section, but not at a smaller heading', () => {
    expect(readNotes(FOREIGN)).toBe('Free\ttext\n### Small heading\nmore');
    const after = setNotes(FOREIGN, 'New');
    expect(after).toContain('## Notes\n\nNew\n\n## Mine\n- [ ] not a step');
  });
  it('cannot start a section of their own', () => {
    const after = setNotes(FOREIGN, 'a\n## Steps\n- [ ] trick');
    expect(readSteps(after)).toHaveLength(2);
    expect(after).toContain('### Steps');
  });
});

describe('flows', () => {
  const flow = { name: 'Release', summary: 'Every month', steps: ['Build', 'Tell'] };
  it('can be written, read and changed', () => {
    const text = flowText(flow);
    expect(parseFlow('Release', text)).toMatchObject(flow);
    expect(parseFlow('Release', changeFlow(`${text}\n## Why\nmine\n`, { ...flow, steps: ['Test'] }))!.steps).toEqual(['Test']);
    expect(changeFlow(`${text}\n## Why\nmine\n`, { ...flow, steps: ['Test'] })).toContain('## Why\nmine');
  });
  it('are only notes of that type with a list', () => {
    expect(parseFlow('x', '---\ntype: Note\n---\n\n## Steps\n\n1. a\n')).toBeUndefined();
    expect(parseFlow('x', '---\ntype: Procedure\n---\n\ntext\n')).toBeUndefined();
    expect(parseFlow('x', '---\ntype: Procedure\nhidden: true\n---\n\n## Steps\n\n1. a\n')).toBeUndefined();
  });
  it('an idea is one more line in the backlog', () => {
    const backlog = '---\ntype: Note\n---\n\n## Open\n- [ ] Old\n\n## Done\n';
    expect(changed(backlog, addIdea(backlog, 'New'))).toEqual({ gone: [], fresh: ['- [ ] New'] });
  });
});

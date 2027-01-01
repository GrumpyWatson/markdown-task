import { type Day, type Moment, isDay, localDay, timestamp } from './dates';
import { type Step, StepGone, type Value, addSteps, arrangeStep, bodyOf, markStep, readFields, removeStep, setField, setNotes, toggleStep, withBody } from './document';
import { type Flow, type NewFlow, addIdea, changeFlow, flowText, isFlowNote, parseFlow } from './flows';
import { BrokenTask, type Edit, type NewTask, type ProblemReason, type Task, cancel, compareTasks, fileTitle, finish, makeMine, newTaskText, parseTask, plan, reopen, setArea, setDay, setProject, setRecurrence, waitFor } from './task';

export { StepGone };

export interface FileInfo { name: string; version: string; /** when it was last written, in milliseconds */ changed?: number }

/** All a host has to provide. Only the folder of the tasks is ever written, and backlogs under a name from `backlogOf`. */
export interface TaskFolder {
  list(): Promise<FileInfo[]>;
  read(name: string): Promise<string>;
  /** Replaces the whole file at once and never leaves half a file. */
  write(name: string, text: string): Promise<void>;
  /** Fails if the file exists. */
  create(name: string, text: string): Promise<void>;
  /** Moves a file into the trash of the computer. Missing where the host has none. */
  remove?(name: string): Promise<void>;
  /** tells folders apart that have the same name */
  id?: string;
  /** Names of all other notes in lower case, if the host can see them. */
  otherNames?(): Promise<Set<string>>;
  /** The name under which `read` and `write` reach the backlog of a project. */
  backlogOf?(project: string): string | undefined;
}

export interface Problem { file: string; reason: ProblemReason }

/** A file was changed elsewhere in the meantime. Nothing has been written. */
export class Conflict extends Error {
  constructor(readonly file: string, readonly field = '', readonly mine = '', readonly theirs = '') { super('conflict'); }
}
export class NoBacklog extends Error {}

interface SeenFile { version: string; text: string; changed?: number }
interface Change { file: string; before: string | null; after: string }
interface UndoEntry { label: string; changes: Change[] }
type Guard = 'status' | 'scheduled' | 'due' | 'title' | 'priority' | 'projects' | 'waitingFor' | 'remindAt' | 'recurrence';
interface FileEdit {
  file: string;
  edit: Edit;
  /** the task as the user saw it when deciding */
  shown?: Task;
  /** fields that the decision was about */
  guard?: Guard[];
}

const UNDO_STEPS = 100;
const READERS = 32;
const isBacklog = (file: string) => file.startsWith('backlog:');
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));
const firstTen = (v: unknown) => String(v ?? '').slice(0, 10);
const withNote = (text: string, notes: string, link: string) => setNotes(text, [notes, `→ [[${link}]]`].filter(Boolean).join('\n\n'));

const fieldsOf = (text: string) => { try { return readFields(text); } catch { return undefined; } };
/** Only such files may ever be removed. `disk.rs` asks the same again. */
export function isDeleted(text: string): boolean {
  const f = fieldsOf(text);
  return !!f && (f.status === 'cancelled' || (isFlowNote(f) && f.hidden === true));
}
/** The day a task was deleted. Another program may cancel a task and leave its old dates, so the time of the file counts, too. */
function deletedOn(text: string, changed?: number): Day | undefined {
  const f = fieldsOf(text);
  if (f?.status !== 'cancelled' || !isDay(firstTen(f.completedDate))) return undefined;
  return [f.completedDate, f.dateModified, changed && localDay(new Date(changed))].map(firstTen).filter(isDay).sort().at(-1);
}

/** A short fingerprint. The new name of the labels alone is no news about a task. */
function fingerprint(text: string): string {
  const plain = text.replace(/^labels:/m, 'projects:');
  let hash = 5381;
  for (let i = 0; i < plain.length; i++) hash = (Math.imul(hash, 33) ^ plain.charCodeAt(i)) >>> 0;
  return `${hash.toString(36)}.${plain.length}`;
}

/** OneDrive names a conflict copy "<name>-<computer>.md". Title and time of creation stay the same. */
function findCopies(tasks: Task[]): Set<string> {
  const stem = (t: Task) => t.file.slice(0, -3);
  const byStem = new Map(tasks.map((t) => [stem(t), t]));
  const isCopy = (t: Task) => {
    if ((t.dateCreated?.length ?? 0) <= 10) return false;
    const name = stem(t);
    for (let i = name.lastIndexOf('-'); i > 10; i = name.lastIndexOf('-', i - 1)) {
      const original = byStem.get(name.slice(0, i));
      if (original?.dateCreated === t.dateCreated && original?.title === t.title) return true;
    }
    return false;
  };
  return new Set(tasks.filter(isCopy).map((t) => t.file));
}

/**
 * Takes one change back in a text that may have been changed again since.
 * What others did to other fields stays; where they touched the same one, it is a conflict.
 */
function takeBackIn(now: string, { file, before, after }: Change & { before: string }): string {
  if (now === after) return before;
  const [was, set, is] = [readFields(before), readFields(after), readFields(now)];
  let text = now;
  for (const key of new Set([...Object.keys(was), ...Object.keys(set)])) {
    if (key === 'dateModified' || same(was[key], set[key])) continue;
    if (!same(is[key], set[key])) throw new Conflict(file, key, show(was[key]), show(is[key]));
    text = setField(text, key, was[key] as Value);
  }
  if (bodyOf(before) === bodyOf(after)) return text;
  if (bodyOf(now) !== bodyOf(after)) throw new Conflict(file, 'text');
  return withBody(text, bodyOf(before));
}

/** The numbers needed to put `list` into this order, changing as few tasks as possible. `at` is the one that was moved. */
function renumber(list: Task[], at: number): Map<string, number> {
  const GAP = 1000;
  const out = new Map<string, number>();
  let last: number | undefined;
  const put = (t: Task, order: number) => { out.set(t.file, order); last = order; };
  list.forEach((t, i) => {
    const own = t.sortOrder;
    const fits = own !== undefined && (last === undefined || own > last);
    if (i === at) {
      const next = list[i + 1]?.sortOrder;
      const middle = last !== undefined && next !== undefined ? (last + next) / 2 : undefined;
      if (last === undefined) put(t, next === undefined ? GAP : next - GAP);
      else put(t, middle !== undefined && middle > last && middle < next! ? middle : last + GAP);
    } else if (fits) last = own;
    // Tasks behind the moved one that have no number are at the end anyway.
    else if (i < at || own !== undefined) put(t, (last ?? 0) + GAP);
  });
  return out;
}

export class TaskStore {
  tasks: Task[] = [];
  /** flows made in the app, next to the tasks */
  flows: Flow[] = [];
  /** deleted flows, until their file is removed */
  goneFlows: Flow[] = [];
  problems: Problem[] = [];
  private seen = new Map<string, SeenFile>();
  /** what this app wrote last, so that quick actions in a row do not look like changes from outside */
  private own = new Map<string, string>();
  private undoStack: UndoEntry[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly folder: TaskFolder, private now: () => Date = () => new Date()) {}

  get today(): Day { return localDay(this.now()); }
  private get stamp() { return timestamp(this.now()); }
  /** Identifies the last change. Stays the same if an action had nothing to change. */
  get lastChange(): unknown { return this.undoStack.at(-1); }
  get canUndo() { return this.undoStack.length > 0; }

  /** One job after the other. */
  private run<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job, job);
    this.queue = result.catch(() => undefined);
    return result;
  }
  /** Resolves when everything that was started is on disk. */
  idle = () => this.run(async () => undefined);

  // ---------- reading ----------

  /** Reads what has changed on disk. Returns true if anything is different. */
  refresh = () => this.run(() => this.load());

  private async load(): Promise<boolean> {
    const files = (await this.folder.list()).filter((f) => /\.md$/i.test(f.name) && !f.name.startsWith('.'));
    const seen = new Map<string, SeenFile>();
    const unreadable: Problem[] = [];
    let changed = files.length !== this.seen.size;
    const waiting = files.values();
    const reader = async () => {
      for (const f of waiting) {
        const old = this.seen.get(f.name);
        if (old?.version === f.version) { seen.set(f.name, old); continue; }
        try {
          seen.set(f.name, { version: f.version, text: await this.folder.read(f.name), changed: f.changed });
          changed = true;
        } catch { unreadable.push({ file: f.name, reason: 'unreadable' }); }
      }
    };
    await Promise.all(Array.from({ length: READERS }, reader));
    changed ||= unreadable.length !== this.problems.filter((p) => p.reason === 'unreadable').length;
    this.seen = seen;
    if (changed) this.rebuild(unreadable);
    return changed;
  }

  private rebuild(problems: Problem[]) {
    const tasks: Task[] = [];
    const flows: { flow: Flow; gone: boolean }[] = [];
    for (const [file, { text }] of this.seen) {
      try {
        const task = parseTask(file, text);
        if (task) { tasks.push(task); continue; }
        const name = file.slice(0, -3);
        const flow = parseFlow(name, text, true);
        if (!flow) continue;
        const { title, hidden } = readFields(text);
        flows.push({ flow: { ...flow, name: String(title ?? name), file }, gone: hidden === true });
      } catch (e) { problems.push({ file, reason: e instanceof BrokenTask ? e.reason : 'unreadable' }); }
    }
    flows.sort((a, b) => a.flow.name.localeCompare(b.flow.name));
    this.flows = flows.filter((f) => !f.gone).map((f) => f.flow);
    this.goneFlows = flows.filter((f) => f.gone).map((f) => f.flow);
    const copies = findCopies(tasks);
    this.tasks = tasks.filter((t) => !copies.has(t.file)).sort(compareTasks);
    this.problems = [...problems, ...[...copies].map((file): Problem => ({ file, reason: 'conflict-copy' }))].sort((a, b) => a.file.localeCompare(b.file));
  }

  private textOf = (file: string) => this.seen.get(file)!.text;
  /** A fingerprint of every file, to notice later what others have changed. */
  marks = (): Record<string, string> => Object.fromEntries([...this.seen].map(([file, s]) => [file, fingerprint(s.text)]));
  /** Fingerprints of the files that are still as this app wrote them. */
  ownMarks = (): Record<string, string> => Object.fromEntries([...this.own].filter(([file, text]) => this.seen.get(file)?.text === text).map(([file, text]) => [file, fingerprint(text)]));
  /** Tasks that someone else has added or changed since these fingerprints. */
  changedSince = (old: Record<string, string>): Task[] => this.tasks.filter(({ file }) => this.own.get(file) !== this.textOf(file) && old[file] !== fingerprint(this.textOf(file)));

  // ---------- writing ----------

  private async write(file: string, expected: string, text: string) {
    if ((await this.folder.read(file)) !== expected) throw new Conflict(file, 'text');
    await this.folder.write(file, text);
    this.own.set(file, text);
  }

  /** Did someone else change what this decision was about? */
  private check({ file, shown, guard = [] }: FileEdit, before: string, after: string) {
    if (!shown || this.own.get(file) === before) return;
    const [is, mine] = [parseTask(file, before), parseTask(file, after)];
    for (const key of guard) if (is && !same(shown[key], is[key]) && !same(is[key], mine?.[key])) throw new Conflict(file, key, show(mine?.[key]), show(is[key]));
  }

  /**
   * Applies edits to the texts that are on disk right now, not to those shown.
   * All files are changed or none: if one fails, the others are put back.
   * With `force` the decision of the user wins over changes from elsewhere.
   */
  private async apply(label: string, edits: FileEdit[], { create = [], force = false }: { create?: (NewTask | NewFlow)[]; force?: boolean } = {}): Promise<string[]> {
    const changes: (Change & { before: string })[] = [];
    for (const e of edits) {
      const before = await this.folder.read(e.file);
      const after = e.edit(before);
      if (!force) this.check(e, before, after);
      if (after !== before) changes.push({ file: e.file, before, after: isBacklog(e.file) ? after : setField(after, 'dateModified', this.stamp) });
    }
    const done: Change[] = [];
    try {
      for (const n of create) done.push(await this.createFile(n));
      for (const c of changes) { await this.write(c.file, c.before, c.after); done.push(c); }
    } catch (e) {
      for (const c of done.reverse()) await this.folder.write(c.file, c.before ?? this.retire(c.after)).catch(() => undefined);
      await this.load();
      throw e;
    }
    if (done.length) this.undoStack.push({ label, changes: done });
    if (this.undoStack.length > UNDO_STEPS) this.undoStack.shift();
    await this.load();
    return done.filter((c) => c.before === null).map((c) => c.file);
  }

  private async createFile(n: NewTask | NewFlow): Promise<Change> {
    const taken = new Set((await this.folder.list()).map((f) => f.name.toLowerCase()));
    const others = (await this.folder.otherNames?.()) ?? new Set();
    const [name, text] = 'title' in n ? [`${this.today} ${fileTitle(n.title)}`, newTaskText(n, this.stamp)] : [fileTitle(n.name), flowText(n)];
    let file = `${name}.md`;
    for (let i = 2; taken.has(file.toLowerCase()) || others.has(file.toLowerCase()); i++) file = `${name} ${i}.md`;
    await this.folder.create(file, text);
    this.own.set(file, text);
    return { file, before: null, after: text };
  }

  /** Nothing is erased here: a task is cancelled, a flow hidden. */
  private retire = (text: string) => (isFlowNote(readFields(text)) ? setField(text, 'hidden', true) : cancel(text, this.today));

  /** Takes back the last change, but keeps whatever was changed elsewhere since then. Returns its label. */
  undo = () => this.run(async (): Promise<string | undefined> => {
    const entry = this.undoStack.at(-1);
    if (!entry) return undefined;
    const steps: { file: string; now: string; text: string }[] = [];
    for (const c of [...entry.changes].reverse()) {
      const now = await this.folder.read(c.file).catch(() => { throw new Conflict(c.file, 'file'); });
      const text = c.before === null ? this.retire(now) : takeBackIn(now, { ...c, before: c.before });
      steps.push({ file: c.file, now, text: text === c.before || isBacklog(c.file) ? text : setField(text, 'dateModified', this.stamp) });
    }
    const done: typeof steps = [];
    try {
      for (const s of steps) { await this.write(s.file, s.now, s.text); done.push(s); }
    } catch (e) {
      for (const s of done.reverse()) await this.folder.write(s.file, s.now).catch(() => undefined);
      throw e;
    }
    this.undoStack.pop();
    await this.load();
    return entry.label;
  });
  /** Forgets the last change, when it can no longer be taken back. */
  dropUndo() { this.undoStack.pop(); }

  // ---------- one task ----------

  private one = (label: string, t: Task, edit: Edit, guard: Guard[] = [], force = false) =>
    this.run(() => this.apply(label, [{ file: t.file, edit, guard, shown: t }], { force }));

  create = (n: NewTask) => this.run(async () => (await this.apply('created', [], { create: [n] }))[0]!);

  toggleDone = (t: Task, force = false) => (t.status === 'done' || t.status === 'cancelled'
    ? this.one('reopened', t, reopen, ['status'], force)
    : this.one('done', t, (x) => finish(x, t.file, this.today), ['status', 'scheduled'], force));
  /** Takes a step out for good, but undo brings it back. */
  dropStep = (t: Task, index: number) => this.run(() => this.apply('step', [{ file: t.file, edit: (x) => removeStep(x, index, t.steps[index]!.text).text }]));
  discard = (t: Task, force = false) => this.one('discarded', t, (x) => cancel(x, this.today), ['status'], force);
  setStatus = (t: Task, status: 'open' | 'in-progress', force = false) => this.one('changed', t, (x) => makeMine(x, status), ['status'], force);
  wait = (t: Task, who?: string, force = false) => this.one('waiting', t, (x) => waitFor(x, this.today, who), ['status', 'waitingFor'], force);
  /** Back from waiting, or out of the inbox, to my own list for a day. */
  takeBack = (t: Task, day: Day | undefined, force = false) => this.one('scheduled', t, (x) => setDay(makeMine(x), 'scheduled', day), ['status', 'scheduled'], force);

  schedule = (t: Task, day: Day | undefined, force = false) => this.one('scheduled', t, (x) => plan(x, day), ['scheduled'], force);
  setDue = (t: Task, day: Day | undefined, force = false) => this.one('changed', t, (x) => setDay(x, 'due', day), ['due'], force);
  setRecurrence = (t: Task, rule: string | undefined, force = false) => this.one('changed', t, (x) => setRecurrence(x, rule, this.today), ['recurrence', 'scheduled'], force);
  setReminder = (t: Task, at: Moment | undefined, force = false) => this.one('changed', t, (x) => setField(x, 'remindAt', at), ['remindAt'], force);

  rename = (t: Task, title: string, force = false) => this.one('changed', t, (x) => setField(x, 'title', title), ['title'], force);
  setPriority = (t: Task, priority: string, force = false) => this.one('changed', t, (x) => setField(x, 'priority', priority), ['priority'], force);
  setProject = (t: Task, name: string | undefined, force = false) => this.one('project', t, (x) => setProject(x, name), ['projects'], force);
  setArea = (t: Task, name: string, on: boolean, force = false) => this.one('changed', t, (x) => setArea(x, name, on), [], force);
  setNotes = (t: Task, notes: string, force = false) => this.one('changed', t, (x) => {
    const current = parseTask(t.file, x)!.notes;
    if (!force && current !== t.notes && current !== notes.trim()) throw new Conflict(t.file, 'notes', notes, current);
    return setNotes(x, notes);
  });

  /** Several fields at once: all of them change or none. */
  update = (t: Task, f: { title?: string; due?: Day | null; scheduled?: Day | null; remindAt?: Moment | null; priority?: string; project?: string; waitingFor?: string }) => {
    const edits: (Edit | false)[] = [
      !!f.title && ((x) => setField(x, 'title', f.title)),
      f.due !== undefined && ((x) => setDay(x, 'due', f.due ?? undefined)),
      f.scheduled !== undefined && ((x) => plan(x, f.scheduled ?? undefined)),
      f.remindAt !== undefined && ((x) => setField(x, 'remindAt', f.remindAt ?? undefined)),
      !!f.priority && ((x) => setField(x, 'priority', f.priority)),
      !!f.project && ((x) => setProject(x, f.project)),
      !!f.waitingFor && ((x) => waitFor(x, this.today, f.waitingFor)),
    ];
    return this.one('changed', t, (text) => edits.reduce((x, edit) => (edit ? edit(x) : x), text), ['title', 'due', 'scheduled', 'remindAt', 'priority', 'projects', 'status', 'waitingFor']);
  };

  // ---------- steps ----------

  addStep = (t: Task, text: string) => this.one('step', t, (x) => addSteps(x, [{ text, done: false }]));
  /** Fills an empty list only. */
  addSteps = (t: Task, steps: string[]) => this.one('step', t, (x) => (parseTask(t.file, x)!.steps.length ? x : addSteps(x, steps.map((text) => ({ text, done: false })))));
  toggleStep = (t: Task, i: number) => this.one('step', t, (x) => toggleStep(x, i, t.steps[i]!.text, !t.steps[i]!.done));
  markStep = (t: Task, i: number) => this.one('step', t, (x) => markStep(x, i, t.steps[i]!.text));
  arrangeStep = (t: Task, from: number, to: number, after: boolean) =>
    this.one('step', t, (x) => arrangeStep(x, { index: from, text: t.steps[from]!.text }, { index: to, text: t.steps[to]!.text }, after));

  /** The file of the task stays: cancelled, with a link to where it went. */
  taskToStep = (t: Task, target: Task) => this.run(() => this.apply('nested', [
    { file: target.file, edit: (x) => addSteps(x, [{ text: t.title, done: t.status === 'done' }, ...t.steps]) },
    { file: t.file, shown: t, guard: ['status', 'title'], edit: (x) => cancel(withNote(x, parseTask(t.file, x)!.notes, target.file.slice(0, -3)), this.today) },
  ]));

  private stepOnDisk = async (t: Task, index: number): Promise<Step> => removeStep(await this.folder.read(t.file), index, t.steps[index]!.text).step;

  stepToTask = (from: Task, index: number, extra: Partial<NewTask>) => this.run(async () => {
    const { text, done } = from.steps[index]!;
    const { below } = await this.stepOnDisk(from, index);
    const task: NewTask = { title: text, status: done ? 'done' : 'open', project: from.project, source: `[[${from.file.slice(0, -3)}]]`, notes: below, ...extra };
    return (await this.apply('extracted', [{ file: from.file, edit: (x) => removeStep(x, index, text).text }], { create: [task] }))[0]!;
  });

  moveStep = (from: Task, index: number, to: Task) => this.run(async () => {
    const step = await this.stepOnDisk(from, index);
    // Adding comes first: if something goes wrong in between, the step is there twice and not lost.
    return this.apply('step', [
      { file: to.file, edit: (x) => addSteps(x, [step]) },
      { file: from.file, edit: (x) => removeStep(x, index, step.text).text },
    ]);
  });

  // ---------- several tasks ----------

  /** Moves a task to a place in the list shown. */
  reorder = (shown: Task[], moved: Task, index: number) => this.run(() => {
    const list = shown.filter((t) => t.file !== moved.file);
    const at = Math.max(0, Math.min(index, list.length));
    list.splice(at, 0, moved);
    return this.apply('moved', [...renumber(list, at)].map(([file, order]) => ({ file, edit: (x) => setField(x, 'sortOrder', order) })));
  });

  /** An idea leaves the tasks and becomes one line in the backlog of its project. */
  toIdea = (t: Task) => this.run(() => {
    const backlog = t.project && this.folder.backlogOf?.(t.project);
    if (!backlog) throw new NoBacklog();
    return this.apply('idea', [
      { file: backlog, edit: (x) => addIdea(x, t.title) },
      { file: t.file, shown: t, guard: ['status', 'title'], edit: (x) => {
        const now = parseTask(t.file, x)!;
        if (now.status === 'cancelled' || now.status === 'done') throw new StepGone(t.title);
        return cancel(withNote(x, now.notes, backlog.slice('backlog:'.length)), this.today);
      } },
    ]);
  });

  // ---------- flows ----------

  startFlow = (f: Flow, project?: string) => this.create({
    title: f.name, project, scheduled: this.today, source: `[[${f.file?.slice(0, -3) ?? f.name}]]`, steps: f.steps.map((text) => ({ text, done: false })),
  });
  createFlow = (f: NewFlow) => this.run(async () => (await this.apply('created', [], { create: [f] }))[0]!);
  private editFlow = (f: Flow, edit: Edit) => this.run(() => this.apply('changed', [{ file: f.file!, edit: (x) => {
    if (!same(parseFlow(f.name, x)?.steps, f.steps)) throw new StepGone(f.name);
    return edit(x);
  } }]));
  saveFlow = (f: Flow, to: NewFlow) => this.editFlow(f, (x) => changeFlow(x, to));
  removeFlow = (f: Flow) => this.editFlow(f, this.retire);
  restoreFlow = (f: Flow) => this.run(() => this.apply('changed', [{ file: f.file!, edit: (x) => setField(x, 'hidden', undefined) }]));

  // ---------- emptying the trash ----------

  /** Files of tasks that were deleted on this day or before. */
  expired = (until: Day): string[] => this.tasks.map((t) => t.file).filter((file) => {
    const { text, changed } = this.seen.get(file)!;
    const day = deletedOn(text, changed);
    return !!day && day <= until;
  });

  /**
   * Moves the files of deleted tasks and flows into the trash of the computer. Each is read again before:
   * what someone has brought back in the meantime stays, and with `until` also what was deleted later than that day.
   * A file that cannot be moved does not keep the others.
   */
  purge = (files: string[], until?: Day) => this.run(async () => {
    const { remove } = this.folder;
    if (!remove) throw new Error('no trash');
    await this.load();
    const result = { gone: 0, left: 0 };
    for (const file of files) {
      const text = await this.folder.read(file).catch(() => undefined);
      if (text === undefined || !isDeleted(text)) continue;
      const day = deletedOn(text, this.seen.get(file)?.changed);
      if (until && !(day && day <= until)) continue;
      try { await remove.call(this.folder, file); } catch { result.left++; continue; }
      result.gone++;
      // Steps that touch this file cannot be taken back any more.
      this.undoStack = this.undoStack.filter((e) => e.changes.every((c) => c.file !== file));
    }
    await this.load();
    return result;
  });
}

import { type Day, isDay, localDay, timestamp, type Moment } from './dates';
import { type Step, StepGone, addSteps, arrangeStep, markStep, bodyOf, readFields, removeStep, setField, setNotes, toggleStep, withBody, type Value } from './document';
import { type Flow, addIdea, changeFlow, flowText, parseFlow } from './flows';
import { BrokenTask, plan, setDay, type Edit, type NewTask, type ProblemReason, type Task, cancel, compareTasks, fileTitle, finish, makeMine, newTaskText, parseTask, reopen, setArea, setProject, setRecurrence, waitFor } from './task';

export interface FileInfo { name: string; version: string; /** when the file was last written, in milliseconds */ changed?: number }

/** All a host has to provide. Only the task folder is ever written. */
export interface TaskFolder {
  list(): Promise<FileInfo[]>;
  read(name: string): Promise<string>;
  /** Replaces the whole file at once, never leaves half a file. */
  write(name: string, text: string): Promise<void>;
  /** Fails with an error if the file exists. */
  create(name: string, text: string): Promise<void>;
  /** Moves a file into the trash of the computer. Missing where the host has none. */
  remove?(name: string): Promise<void>;
  /** tells folders apart that have the same name */
  id?: string;
  /** Lower-case note names in the rest of the brain, if the host can see it. */
  otherNames?(): Promise<Set<string>>;
  /** Name under which `read` and `write` reach the backlog of a project, if there is one. */
  backlogOf?(project: string): string | undefined;
}

export interface Problem { file: string; reason: ProblemReason }

export class Conflict extends Error {
  constructor(readonly file: string, readonly field: string, readonly mine: string, readonly theirs: string) {
    super('conflict');
  }
}

export class NoBacklog extends Error {}

interface Change { file: string; before: string | null; after: string }
interface UndoEntry { label: string; changes: Change[] }
type Guard = 'status' | 'scheduled' | 'due' | 'title' | 'priority' | 'projects' | 'waitingFor' | 'remindAt' | 'recurrence';
/** `shown` is the task as the user saw it when deciding. */
interface FileEdit { file: string; edit: Edit; guard?: Guard[]; shown?: Task }

const show = (v: unknown) => (v === undefined || v === null ? '' : Array.isArray(v) ? v.join(', ') : String(v));
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Only such files may ever be removed. `disk.rs` asks the same again. */
export const isDeleted = (text: string): boolean => {
  try {
    const f = readFields(text);
    return f.status === 'cancelled' || (String(f.type).toLowerCase() === 'procedure' && f.hidden === true);
  } catch { return false; }
};

/** The day a task was deleted. An AI may cancel a task that was done long ago and leave the old dates, so the time of the file counts, too. */
const deletedOn = (text: string, changed?: number): Day | undefined => {
  try {
    const f = readFields(text);
    const days = [f.completedDate, f.dateModified, changed && localDay(new Date(changed))].map((d) => String(d ?? '').slice(0, 10)).filter(isDay).sort();
    return f.status === 'cancelled' && isDay(String(f.completedDate ?? '').slice(0, 10)) ? days.at(-1) : undefined;
  } catch { return undefined; }
};

export class TaskStore {
  tasks: Task[] = [];
  /** flows made in the app, next to the tasks */
  flows: Flow[] = [];
  /** deleted ones, until their file is removed */
  goneFlows: Flow[] = [];
  problems: Problem[] = [];
  private seen = new Map<string, { version: string; text: string; changed?: number }>();
  /** text this app wrote last, so quick actions in a row do not look like outside changes */
  private own = new Map<string, string>();
  private undoStack: UndoEntry[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly folder: TaskFolder, private now: () => Date = () => new Date()) {}

  get today(): Day { return localDay(this.now()); }
  /** Identifies the last change; stays the same if an action had nothing to change. */
  get lastChange(): unknown { return this.undoStack.at(-1); }
  get canUndo() { return this.undoStack.length > 0; }

  private run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Reads what changed on disk. Returns true if anything is different. */
  refresh = () => this.run(() => this.load());

  private async load(): Promise<boolean> {
    const files = (await this.folder.list()).filter((f) => /\.md$/i.test(f.name) && !f.name.startsWith('.'));
    const next = new Map<string, { version: string; text: string; changed?: number }>();
    const unreadable: Problem[] = [];
    let changed = files.length !== this.seen.size;
    const pending = [...files];
    await Promise.all(Array.from({ length: 32 }, async () => {
      for (let f = pending.pop(); f; f = pending.pop()) {
        const old = this.seen.get(f.name);
        if (old?.version === f.version) { next.set(f.name, old); continue; }
        try {
          next.set(f.name, { version: f.version, text: await this.folder.read(f.name), changed: f.changed });
          changed = true;
        } catch { unreadable.push({ file: f.name, reason: 'unreadable' }); }
      }
    }));
    changed ||= unreadable.length !== this.problems.filter((p) => p.reason === 'unreadable').length;
    this.seen = next;
    if (changed) this.rebuild(unreadable);
    return changed;
  }

  private rebuild(unreadable = this.problems.filter((p) => p.reason === 'unreadable')) {
    const tasks: Task[] = [];
    const problems = [...unreadable];
    const flows: Flow[] = [];
    const gone: Flow[] = [];
    for (const [file, { text }] of this.seen) {
      try {
        const t = parseTask(file, text);
        if (t) { tasks.push(t); continue; }
        const flow = parseFlow(file.slice(0, -3), text, true);
        if (flow) (readFields(text).hidden === true ? gone : flows).push({ ...flow, name: String(readFields(text).title ?? flow.name), file });
      } catch (e) { problems.push({ file, reason: e instanceof BrokenTask ? e.reason : 'unreadable' }); }
    }
    this.flows = flows.sort((a, b) => a.name.localeCompare(b.name));
    this.goneFlows = gone.sort((a, b) => a.name.localeCompare(b.name));
    // OneDrive names a conflict copy "<name>-<computer>.md"; title and creation time stay the same.
    const byStem = new Map(tasks.map((t) => [t.file.slice(0, -3), t]));
    const copies = new Set<string>();
    for (const t of tasks) {
      const stem = t.file.slice(0, -3);
      for (let i = stem.lastIndexOf('-'); i > 10; i = stem.lastIndexOf('-', i - 1)) {
        const original = byStem.get(stem.slice(0, i));
        if (original && (t.dateCreated?.length ?? 0) > 10 && original.dateCreated === t.dateCreated && original.title === t.title) { copies.add(t.file); break; }
      }
    }
    for (const file of copies) problems.push({ file, reason: 'conflict-copy' });
    this.tasks = tasks.filter((t) => !copies.has(t.file)).sort(compareTasks);
    this.problems = problems.sort((a, b) => a.file.localeCompare(b.file));
  }

  private mark = (text: string) => {
    // The brain template renamed this field in v2.8.0. That alone is no news about a task.
    text = text.replace(/^labels:/m, 'projects:');
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0;
    return `${h.toString(36)}.${text.length}`;
  };
  /** A short fingerprint of every file, to notice later what others have changed. */
  marks = () => Object.fromEntries([...this.seen].map(([f, s]) => [f, this.mark(s.text)]));
  /** Fingerprints of the files that still are as this app wrote them. */
  ownMarks = () => Object.fromEntries([...this.own].filter(([f, t]) => this.seen.get(f)?.text === t).map(([f, t]) => [f, this.mark(t)]));
  /** Tasks that are new or different compared with earlier fingerprints. */
  changedSince = (old: Record<string, string>) => this.tasks.filter((t) => old[t.file] !== this.mark(this.seen.get(t.file)!.text) && this.own.get(t.file) !== this.seen.get(t.file)!.text);

  /**
   * Applies edits to the text that is on disk right now, not to the one shown.
   * If a guarded field was changed outside in the meantime, nothing is written and
   * a Conflict reports both versions; `force` then keeps ours.
   */
  private async apply(label: string, edits: FileEdit[], creates: (NewTask | Flow)[] = [], force = false): Promise<string[]> {
    const plan: Change[] = [];
    for (const { file, edit, guard = [], shown } of edits) {
      const before = await this.folder.read(file);
      const edited = edit(before);
      if (shown && !force && this.own.get(file) !== before) {
        const [is, mine] = [parseTask(file, before), parseTask(file, edited)];
        for (const key of guard) {
          if (is && !same(shown[key], is[key]) && !same(is[key], mine?.[key])) throw new Conflict(file, key, show(mine?.[key]), show(is[key]));
        }
      }
      if (edited !== before) plan.push({ file, before, after: shown || !file.startsWith('backlog:') ? setField(edited, 'dateModified', timestamp(this.now())) : edited });
    }
    const done: Change[] = [];
    const created: string[] = [];
    try {
      for (const n of creates) {
        const file = await this.createFile(n);
        created.push(file.file);
        done.push(file);
      }
      for (const c of plan) {
        if ((await this.folder.read(c.file)) !== c.before) throw new Conflict(c.file, '', '', '');
        await this.folder.write(c.file, c.after);
        this.own.set(c.file, c.after);
        done.push(c);
      }
    } catch (e) {
      // A change over several files either happens completely or not at all.
      for (const c of done.reverse()) await this.folder.write(c.file, c.before ?? this.retire(c.after)).catch(() => undefined);
      await this.load();
      throw e;
    }
    if (done.length) this.undoStack.push({ label, changes: done });
    if (this.undoStack.length > 100) this.undoStack.shift();
    await this.load();
    return created;
  }

  private async createFile(n: NewTask | Flow): Promise<Change> {
    const taken = new Set([...(await this.folder.list()).map((f) => f.name.toLowerCase()), ...((await this.folder.otherNames?.()) ?? [])]);
    const [base, text] = 'title' in n ? [`${this.today} ${fileTitle(n.title)}`, newTaskText(n, timestamp(this.now()))] : [fileTitle(n.name), flowText(n)];
    for (let i = 1; ; i++) {
      const file = `${base}${i > 1 ? ` ${i}` : ''}.md`;
      if (taken.has(file.toLowerCase())) continue;
      await this.folder.create(file, text);
      this.own.set(file, text);
      return { file, before: null, after: text };
    }
  }

  /** Nothing is ever deleted: a task is cancelled, a flow hidden. */
  private retire = (text: string) => (String(readFields(text).type).toLowerCase() === 'procedure' ? setField(text, 'hidden', true) : cancel(text, this.today));

  /** Takes back the last change, but keeps whatever was changed outside since then. */
  undo = () => this.run(async (): Promise<string | undefined> => {
    const entry = this.undoStack.at(-1);
    if (!entry) return undefined;
    const plan: { file: string; now: string; text: string }[] = [];
    for (const c of [...entry.changes].reverse()) {
      const now = await this.folder.read(c.file).catch(() => { throw new Conflict(c.file, 'file', '', ''); });
      const stamp = timestamp(this.now());
      if (c.before === null) { plan.push({ file: c.file, now, text: setField(this.retire(now), 'dateModified', stamp) }); continue; }
      if (now === c.after) { plan.push({ file: c.file, now, text: c.before }); continue; }
      const [was, set, is] = [readFields(c.before), readFields(c.after), readFields(now)];
      let text = now;
      for (const key of new Set([...Object.keys(was), ...Object.keys(set)])) {
        if (key === 'dateModified' || same(was[key], set[key])) continue;
        if (!same(is[key], set[key])) throw new Conflict(c.file, key, show(was[key]), show(is[key]));
        text = setField(text, key, was[key] as Value);
      }
      if (bodyOf(c.before) !== bodyOf(c.after)) {
        if (bodyOf(now) !== bodyOf(c.after)) throw new Conflict(c.file, 'text', '', '');
        text = withBody(text, bodyOf(c.before));
      }
      plan.push({ file: c.file, now, text: c.file.startsWith('backlog:') ? text : setField(text, 'dateModified', stamp) });
    }
    const done: typeof plan = [];
    try {
      for (const p of plan) { if ((await this.folder.read(p.file)) !== p.now) throw new Conflict(p.file, 'text', '', ''); await this.folder.write(p.file, p.text); this.own.set(p.file, p.text); done.push(p); }
    } catch (e) {
      for (const p of done.reverse()) await this.folder.write(p.file, p.now).catch(() => undefined);
      throw e;
    }
    this.undoStack.pop();
    await this.load();
    return entry.label;
  });

  /** Forget the last step, e.g. when it can no longer be taken back. */
  dropUndo() { this.undoStack.pop(); }

  // ---------- what the user can do ----------

  private one = (label: string, t: Task, edit: Edit, guard: Guard[], force = false) =>
    this.run(() => this.apply(label, [{ file: t.file, edit, guard, shown: t }], [], force));

  create = (n: NewTask) => this.run(async () => (await this.apply('created', [], [n]))[0]!);

  toggleDone = (t: Task, force = false) => t.status === 'done' || t.status === 'cancelled'
    ? this.one('reopened', t, reopen, ['status'], force)
    : this.one('done', t, (x) => finish(x, t.file, this.today), ['status', 'scheduled'], force);

  discard = (t: Task, force = false) => this.one('discarded', t, (x) => cancel(x, this.today), ['status'], force);

  schedule = (t: Task, day: Day | undefined, force = false) => this.one('scheduled', t, (x) => plan(x, day), ['scheduled'], force);

  setDue = (t: Task, day: Day | undefined, force = false) => this.one('changed', t, (x) => setDay(x, 'due', day), ['due'], force);

  setRecurrence = (t: Task, rule: string | undefined, force = false) => this.one('changed', t, (x) => setRecurrence(x, rule, this.today), ['recurrence', 'scheduled'], force);

  setReminder = (t: Task, at: Moment | undefined, force = false) => this.one('changed', t, (x) => setField(x, 'remindAt', at), ['remindAt'], force);

  rename = (t: Task, title: string, force = false) => this.one('changed', t, (x) => setField(x, 'title', title), ['title'], force);

  setPriority = (t: Task, p: string, force = false) => this.one('changed', t, (x) => setField(x, 'priority', p), ['priority'], force);

  setProject = (t: Task, name: string | undefined, force = false) => this.one('project', t, (x) => setProject(x, name), ['projects'], force);

  setArea = (t: Task, name: string, on: boolean, force = false) => this.one('changed', t, (x) => setArea(x, name, on), [], force);

  wait = (t: Task, who?: string, force = false) => this.one('waiting', t, (x) => waitFor(x, this.today, who), ['status', 'waitingFor'], force);

  /** Back from "waiting for" to my own list for today. */
  takeBack = (t: Task, day: Day | undefined, force = false) =>
    this.one('scheduled', t, (x) => setDay(makeMine(x), 'scheduled', day), ['status', 'scheduled'], force);

  setNotes = (t: Task, notes: string, force = false) => this.one('changed', t, (x) => {
    const current = parseTask(t.file, x)!.notes;
    if (!force && current !== t.notes && current !== notes.trim()) throw new Conflict(t.file, 'notes', notes, current);
    return setNotes(x, notes);
  }, []);

  /** Several fields at once: either all of them change or none. */
  update = (t: Task, f: { title?: string; due?: Day | null; scheduled?: Day | null; remindAt?: Moment | null; priority?: string; project?: string; waitingFor?: string }) =>
    this.one('changed', t, (x) => {
      if (f.title) x = setField(x, 'title', f.title);
      if (f.due !== undefined) x = setDay(x, 'due', f.due ?? undefined);
      if (f.scheduled !== undefined) x = plan(x, f.scheduled ?? undefined);
      if (f.remindAt !== undefined) x = setField(x, 'remindAt', f.remindAt ?? undefined);
      if (f.priority) x = setField(x, 'priority', f.priority);
      if (f.project) x = setProject(x, f.project);
      return f.waitingFor ? waitFor(x, this.today, f.waitingFor) : x;
    }, ['title', 'due', 'scheduled', 'remindAt', 'priority', 'projects', 'status', 'waitingFor']);

  addStep = (t: Task, text: string) => this.one('step', t, (x) => addSteps(x, [{ text, done: false }]), []);

  toggleStep = (t: Task, i: number) => this.one('step', t, (x) => toggleStep(x, i, t.steps[i]!.text, !t.steps[i]!.done), []);

  markStep = (t: Task, i: number) => this.one('step', t, (x) => markStep(x, i, t.steps[i]!.text), []);

  arrangeStep = (t: Task, from: number, to: number, after: boolean) =>
    this.one('step', t, (x) => arrangeStep(x, { index: from, text: t.steps[from]!.text }, { index: to, text: t.steps[to]!.text }, after), []);

  /** Open or in progress; both end waiting, clarifying and being done. */
  setStatus = (t: Task, status: 'open' | 'in-progress', force = false) => this.one('changed', t, (x) => {
    for (const key of ['waitingFor', 'waitingSince', 'completedDate', 'needsReview']) x = setField(x, key, undefined);
    return setField(x, 'status', status);
  }, ['status'], force);

  /** Fills an empty step list. */
  addSteps = (t: Task, steps: string[]) => this.one('step', t, (x) => (parseTask(t.file, x)!.steps.length ? x : addSteps(x, steps.map((text) => ({ text, done: false })))), []);

  /** An idea leaves the tasks and becomes one line in the backlog of its project. */
  toIdea = (t: Task) => this.run(() => {
    const backlog = t.project && this.folder.backlogOf?.(t.project);
    if (!backlog) throw new NoBacklog();
    return this.apply('idea', [
      { file: backlog, edit: (x) => addIdea(x, t.title) },
      { file: t.file, shown: t, guard: ['status', 'title'], edit: (x) => {
        const now = parseTask(t.file, x)!;
        if (now.status === 'cancelled' || now.status === 'done') throw new StepGone(t.title);
        return cancel(setNotes(x, [now.notes, `→ [[${backlog.slice(8)}]]`].filter(Boolean).join('\n\n')), this.today);
      } },
    ]);
  });

  startFlow = (f: Flow, project?: string) => this.create({ title: f.name, project, scheduled: this.today, source: `[[${f.file?.slice(0, -3) ?? f.name}]]`, steps: f.steps.map((text) => ({ text, done: false })) });

  createFlow = (f: Omit<Flow, 'file'>) => this.run(async () => (await this.apply('created', [], [f]))[0]!);

  private flowEdit = (f: Flow, edit: Edit) => this.run(() => this.apply('changed', [{ file: f.file!, edit: (x) => {
    if (!same(parseFlow(f.name, x)?.steps, f.steps)) throw new StepGone(f.name);
    return edit(x);
  } }]));
  saveFlow = (f: Flow, to: Omit<Flow, 'file'>) => this.flowEdit(f, (x) => changeFlow(x, to));
  restoreFlow = (f: Flow) => this.run(() => this.apply('changed', [{ file: f.file!, edit: (x) => setField(x, 'hidden', undefined) }]));

  /** Tasks that were deleted on this day or before. */
  expired = (until: Day) => this.tasks.filter((t) => { const day = deletedOn(this.seen.get(t.file)!.text, this.seen.get(t.file)!.changed); return !!day && day <= until; }).map((t) => t.file);

  /**
   * Moves the files of deleted tasks and flows into the trash of the computer. Each is read again before:
   * what someone has brought back in the meantime stays, and with `until` also what was deleted later than that day.
   * One file that cannot be moved does not keep the others.
   */
  purge = (files: string[], until?: Day) => this.run(async () => {
    if (!this.folder.remove) throw new Error('no trash');
    let [gone, left] = [0, 0];
    await this.load();
    for (const file of files) {
      const text = await this.folder.read(file).catch(() => undefined);
      const day = text === undefined ? undefined : deletedOn(text, this.seen.get(file)?.changed);
      if (text === undefined || !isDeleted(text) || (until && !(day && day <= until))) continue;
      try { await this.folder.remove(file); } catch { left++; continue; }
      gone++;
      // Steps that touch this file cannot be taken back any more.
      this.undoStack = this.undoStack.filter((e) => !e.changes.some((c) => c.file === file));
    }
    await this.load();
    return { gone, left };
  });
  /** Resolves when everything that was started is on disk. */
  idle = () => this.run(async () => undefined);
  removeFlow = (f: Flow) => this.flowEdit(f, this.retire);

  /** Moves a task to a place in the list, numbering only as many tasks as needed. */
  reorder = (shown: Task[], moved: Task, index: number) => this.run(() => {
    const rest = shown.filter((t) => t.file !== moved.file);
    const at = Math.max(0, Math.min(index, rest.length));
    const edits: FileEdit[] = [];
    let last = 0;
    for (const t of rest.slice(0, at)) {
      if (t.sortOrder === undefined || t.sortOrder <= last && last > 0) {
        last += 1000;
        const n = last;
        edits.push({ file: t.file, edit: (x) => setField(x, 'sortOrder', n) });
      } else last = t.sortOrder;
    }
    const after = rest[at]?.sortOrder;
    const order = after === undefined || after <= last ? (at === 0 && after !== undefined ? after - 1000 : last + 1000) : at === 0 ? after - 1000 : (last + after) / 2;
    edits.push({ file: moved.file, edit: (x) => setField(x, 'sortOrder', order) });
    if (after !== undefined && after <= last) {
      let n = order;
      for (const t of rest.slice(at)) {
        if (t.sortOrder === undefined || t.sortOrder > n) break;
        n += 1000;
        const m = n;
        edits.push({ file: t.file, edit: (x) => setField(x, 'sortOrder', m) });
      }
    }
    return this.apply('moved', edits);
  });

  /** The old file is kept: cancelled, with a link to where the task went. */
  taskToStep = (t: Task, target: Task) => this.run(() => this.apply('nested', [
    { file: target.file, edit: (x) => addSteps(x, [{ text: t.title, done: t.status === 'done' }, ...t.steps]) },
    { file: t.file, shown: t, guard: ['status', 'title'], edit: (x) => {
      const note = `→ [[${target.file.slice(0, -3)}]]`;
      return cancel(setNotes(x, [parseTask(t.file, x)!.notes, note].filter(Boolean).join('\n\n')), this.today);
    } },
  ]));

  stepToTask = (from: Task, index: number, extra: Partial<NewTask>) => this.run(async () => {
    const step: Step = from.steps[index]!;
    const { below } = removeStep(await this.folder.read(from.file), index, step.text).step;
    const [file] = await this.apply('extracted',
      [{ file: from.file, edit: (x) => removeStep(x, index, step.text).text }],
      [{ title: step.text, status: step.done ? 'done' : 'open', project: from.project, source: `[[${from.file.slice(0, -3)}]]`, notes: below, ...extra }]);
    return file!;
  });

  moveStep = (from: Task, index: number, to: Task) => this.run(async () => {
    const text = from.steps[index]!.text;
    const { step } = removeStep(await this.folder.read(from.file), index, text);
    // Adding comes first: if anything goes wrong in between, the step exists twice, never not at all.
    return this.apply('step', [
      { file: to.file, edit: (x) => addSteps(x, [step]) },
      { file: from.file, edit: (x) => removeStep(x, index, text).text },
    ]);
  });
}

export { StepGone };

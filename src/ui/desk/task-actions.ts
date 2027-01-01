import { type Day, type Moment, addDays } from '../../core/dates';
import { stepLabel } from '../../core/document';
import type { Flow, NewFlow } from '../../core/flows';
import type { TaskStore } from '../../core/store';
import { type Suggestion, workdayIn } from '../../core/suggest';
import { type Bucket, type Priority, type Task, bucketOf, isOpen } from '../../core/task';
import { copyText, focusSoon } from '../dom';
import { formatMoment } from '../format';
import type { Lang, Texts } from '../i18n';
import { bump, burst, flyTo } from '../motion';
import type { LeftChoice } from '../parts/rounds';
import type { Settings } from '../settings';
import type { Dialog } from './dialogs';
import type { Act, Toast } from './use-actions';
import type { Held } from './use-drag';
import { type BoardStatus, type Listing, type View, homeOf, looksBack } from './views';

export interface ActionEnv {
  store: TaskStore; x: Texts; lang: Lang; today: Day; settings: Settings;
  change: (patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) => void;
  act: Act; undo: () => Promise<void>; say: (text: string, extra?: Omit<Toast, 'text'>) => void; dismiss: () => void;
  once: (id: string, job: () => Promise<unknown>) => void;
  fmt: (d: Day) => string; bucketName: (b: Bucket) => string;
  view: View; go: (v: View) => void; select: (file: string) => void; openSteps: (file: string | undefined) => void;
  listing: Listing;
  setDialog: (d: Dialog | undefined) => void;
  /** the field for the person someone waits for */
  who: { current: HTMLInputElement | null };
  showPanel: () => void;
  /** the entry field */
  input: { current: HTMLInputElement | null };
}

const PRIORITIES: Priority[] = ['normal', 'high', 'low'];
export const dayTile = (b: Bucket) => `[data-day="${b}"]`;
const rowOf = (file: string) => document.querySelector(`[data-file="${CSS.escape(file)}"]`);
/** The field for a new step of an opened task. */
export const stepField = (file: string) => document.getElementById(`t-${file}`)?.querySelector<HTMLElement>('.steps input');
const dayOf = (b: Bucket): Day | undefined => (b === 'later' ? undefined : b);

/** Everything that can be done with a task or a flow, and what the user is told about it. */
export function taskActions(env: ActionEnv) {
  const { store, x, lang, today, settings, change, act, say, once, fmt, view, go, select, openSteps, listing, setDialog, who, showPanel } = env;
  const { list, searching, rows } = listing;

  /** The task as it is now, after a change or a refresh. */
  const now = (t: Task) => store.tasks.find((other) => other.file === t.file);
  /** Says where a task has ended up, which is not always where the user wanted it. */
  const placed = (t: Task, wanted: Bucket) => () => {
    const n = now(t);
    if (!n || n.status === 'waiting') return x.scheduled;
    if (n.due && n.scheduled && n.scheduled > n.due) return x.afterDue + fmt(n.due);
    const b = bucketOf(n, today);
    const heldByDue = n.due && b !== 'later' && (wanted === 'later' || (n.due <= today && wanted > today));
    if (heldByDue) return x.stillDue + fmt(n.due!);
    return x.movedTo + (b === 'later' && n.scheduled ? fmt(n.scheduled) : env.bucketName(b));
  };
  /** Finishing a repeating task plans its next time. */
  const finished = (t: Task) => () => {
    const n = now(t);
    return n && isOpen(n) && n.scheduled ? x.repeats + fmt(n.scheduled) : x.done;
  };

  // ---------- one task ----------
  const schedule = (t: Task, day: Day | undefined) => act((f) => store.schedule(t, day, f), placed(t, day ?? 'later'));
  const takeBack = (t: Task, day: Day | undefined) => act((f) => store.takeBack(t, day, f), placed(t, day ?? 'later'));
  const discard = (t: Task) => act((f) => store.discard(t, f), x.discarded);
  const toDay = (t: Task, b: Bucket) => {
    flyTo(t.file, dayTile(b));
    return isOpen(t) ? act((f) => store.schedule(t, dayOf(b), f), placed(t, b), 'day') : takeBack(t, dayOf(b));
  };
  const toggle = (t: Task) => {
    const open = isOpen(t);
    if (open) burst(rowOf(t.file)?.querySelector('.check'));
    once(t.file, () => act((f) => store.toggleDone(t, f), open ? finished(t) : x.reopened, 'done'));
  };
  const wait = async (t: Task) => {
    // The inbox is worked through one by one, so it stays open.
    const stay = view.kind === 'review';
    if (stay) flyTo(t.file, '[data-nav=waiting]');
    const worked = await act(async (f) => { await store.wait(t, undefined, f); return true; }, x.waitingDone, 'wait');
    if (!worked || stay) return;
    go({ kind: 'waiting' });
    select(t.file);
    showPanel();
    focusSoon(() => who.current, 60);
  };
  const cyclePriority = (t: Task) => {
    const next = PRIORITIES[(PRIORITIES.indexOf(t.priority) + 1) % PRIORITIES.length]!;
    once(t.file, () => act((f) => store.setPriority(t, next, f), x.prioSet + x[next], 'prio'));
  };
  const toStatus = (t: Task, status: BoardStatus) => {
    if (t.status === status) return;
    once(t.file, async () => {
      if (status === 'waiting') await act((f) => store.wait(t, undefined, f), x.waitingDone);
      else if (status === 'done') await act((f) => store.toggleDone(t, f), finished(t));
      else await act((f) => store.setStatus(t, status, f), x.columns[status]);
    });
  };
  const remind = (t: Task, at: Moment | undefined) => void act((f) => store.setReminder(t, at, f), at ? `${x.reminded}: ${formatMoment(at, lang)}` : x.reminderGone);
  const setArea = (t: Task, name: string, on: boolean) => void act((f) => store.setArea(t, name, on, f), (on ? x.inArea : x.outOfArea) + name);
  const show = (t: Task) => { go(homeOf(t, today)); select(t.file); };
  /** From the table the details open beside it, from everywhere else the list the task is in. */
  const open = (t: Task) => {
    if (listing.layout === 'table') select(t.file); else show(t);
    showPanel();
  };

  // ---------- people who owe something ----------
  const followUpText = (t: Task) => copyText(x.followUpText(t.waitingFor, t.title));
  const chaseAgain = workdayIn(today, settings.followUp || 3);
  const chase = {
    copy: async (t: Task) => { await followUpText(t); await act((f) => store.schedule(t, chaseAgain, f), x.chased + fmt(chaseAgain)); },
    done: toggle,
    wait: (t: Task) => void act((f) => store.schedule(t, chaseAgain, f), x.waitOn + fmt(chaseAgain)),
    mine: (t: Task) => void takeBack(t, today),
  };
  const copyFollowUp = async (t: Task) => { await followUpText(t); say(x.copied); };

  // ---------- rounds ----------
  /** The four answers in the inbox. */
  const decide = (t: Task, answer: number) => {
    if (answer === 0) flyTo(t.file, '[data-nav=today]');
    const answers = [() => takeBack(t, t.scheduled ?? today), () => wait(t), () => act(() => store.toIdea(t), x.idea), () => discard(t)];
    once(t.file, answers[answer]!);
  };
  const decideLeft = async (shown: Task, what: LeftChoice): Promise<boolean> => {
    const t = now(shown);
    // Changed or finished elsewhere in the meantime: nothing left to decide.
    if (!t || !isOpen(t)) return true;
    const answers: Record<LeftChoice, () => Promise<unknown>> = {
      today: () => schedule(t, today), tomorrow: () => schedule(t, addDays(today, 1)), later: () => schedule(t, undefined),
      discard: () => discard(t), done: () => act((f) => store.toggleDone(t, f), x.done),
    };
    return (await answers[what]()) !== undefined;
  };

  // ---------- steps and order ----------
  const nest = async (t: Task, target: Task, sure = false) => {
    if (t.file === target.file) return;
    if (!isOpen(target)) { say(x.targetDone); return; }
    const loses = t.notes || t.due || t.source || t.recurrence || t.status === 'waiting';
    if (loses && !sure) { setDialog({ kind: 'nest', task: t, target }); return; }
    setDialog(undefined);
    await act(() => store.taskToStep(t, target), x.nested, 'nest');
    select(target.file);
    openSteps(target.file);
  };
  const extract = async (h: Held, extra: Parameters<TaskStore['stepToTask']>[2]) => {
    const file = await act(() => store.stepToTask(h.task, h.step!, extra), x.extracted);
    if (file) select(file);
  };
  const reorder = (t: Task, index: number) => act(() => store.reorder(list, t, index), x.moved, 'move');
  const moveBy = (t: Task, by: number) => {
    if (searching || !rows || looksBack(view)) return;
    const index = list.indexOf(t) + by;
    if (index < 0 || index >= list.length) return;
    select(t.file);
    void reorder(t, index);
  };

  // ---------- dropping ----------
  /** What a step that is dropped into the current list becomes. */
  const placeHere = (): Parameters<TaskStore['stepToTask']>[2] => {
    switch (view.kind) {
      case 'day': return { scheduled: dayOf(view.day) };
      case 'waiting': return { status: 'waiting' };
      case 'project': return { project: view.name };
      case 'area': return { areas: [view.name] };
      default: return {};
    }
  };
  const drop = {
    onDay: (b: Bucket) => (h: Held) => {
      bump(document.querySelector(dayTile(b)));
      if (h.step !== undefined) void extract(h, { scheduled: dayOf(b) });
      else if (h.task.status === 'waiting' || h.task.needsReview) void takeBack(h.task, dayOf(b));
      else void toDay(h.task, b);
    },
    onWaiting: (h: Held) => {
      if (h.step !== undefined) void extract(h, { status: 'waiting' });
      else if (h.task.status !== 'waiting') void wait(h.task);
    },
    onLabel: (name: string | undefined) => (h: Held) => {
      if (h.step !== undefined) void extract(h, { project: name });
      else if (h.task.project !== name) void act((f) => store.setProject(h.task, name, f), x.project);
    },
    onArea: (name: string) => (h: Held) => {
      if (h.step !== undefined) void extract(h, { areas: [name] });
      else if (!h.task.areas.includes(name)) setArea(h.task, name, true);
    },
    onStatus: (status: BoardStatus) => (h: Held) => {
      if (h.step !== undefined) void extract(h, { status });
      else toStatus(h.task, status);
    },
    onTrash: (h: Held) => {
      if (h.step !== undefined) void act(() => store.dropStep(h.task, h.step!), x.stepGone);
      else if (h.task.status !== 'cancelled') void discard(h.task);
    },
    /** Between two rows, in front of the one with this index. */
    at: (index: number) => (h: Held) => {
      if (h.step !== undefined) { void extract(h, placeHere()); return; }
      if (searching || looksBack(view)) return;
      const from = list.indexOf(h.task);
      const to = from >= 0 && from < index ? index - 1 : index;
      if (to !== from) void reorder(h.task, to);
    },
    /** Into the steps of another task. */
    onSteps: (target: Task) => (h: Held) => {
      if (h.step === undefined) void nest(h.task, target);
      else if (!isOpen(target)) say(x.targetDone);
      else if (h.task.file !== target.file) void act(() => store.moveStep(h.task, h.step!, target), x.step);
    },
  };

  // ---------- flows ----------
  /** Flows from elsewhere in the folder are never written. They are only taken out of the list. */
  const hideFlow = (f: Flow, hide = true) => change((s) => ({ hiddenFlows: [...s.hiddenFlows.filter((n) => n !== f.name), ...(hide ? [f.name] : [])] }));
  const removeFlow = (f: Flow) => {
    if (f.file) { void act(() => store.removeFlow(f), x.flowGone); return; }
    hideFlow(f);
    say(x.flowHidden, { undo: () => { hideFlow(f, false); env.dismiss(); } });
  };
  const saveFlow = async (to: NewFlow, old?: Flow) => {
    const saved = await act<unknown>(() => (old?.file ? store.saveFlow(old, to) : store.createFlow(to)), x.flowSaved);
    if (saved === undefined || !old || old.file) return;
    // The changed flow takes the place of the one it came from.
    hideFlow(old);
    say(x.flowSaved, { undo: () => { hideFlow(old, false); void env.undo(); } });
  };
  const startFlow = (f: Flow) => once(`flow:${f.name}`, async () => {
    const file = await act(() => store.startFlow(f), x.flowStarted);
    if (!file) return;
    go({ kind: 'day', day: today });
    select(file);
    openSteps(file);
  });
  const editFlow = (start: NewFlow = { name: '', summary: '', steps: [] }, flow?: Flow) => setDialog({ kind: 'flow', start, flow });
  const asFlow = (t: Task) => editFlow({ name: t.title, summary: '', steps: t.steps.map((s) => stepLabel(s.text).label) });

  // ---------- suggestions ----------
  const decline = (s: Suggestion) => change((o) => ({ declined: [...o.declined.slice(-400), s.id] }));
  const accept = (s: Suggestion) => {
    switch (s.rule) {
      case 'overdue': void toDay(s.task, today); break;
      case 'full-day': void toDay(s.task, s.to); break;
      case 'postponed': show(s.task); openSteps(s.task.file); focusSoon(() => stepField(s.task.file), 60); break;
      case 'flow': show(s.task); openSteps(s.task.file); once(s.task.file, () => act(() => store.addSteps(s.task, s.flow.steps), x.step)); break;
      case 'no-next-step': go({ kind: 'project', name: s.project }); focusSoon(() => env.input.current, 0); break;
    }
  };

  return {
    schedule, takeBack, discard, toDay, toggle, wait, cyclePriority, toStatus, remind, setArea, show, open, chase, copyFollowUp,
    decide, decideLeft, nest, moveBy, drop, removeFlow, saveFlow, startFlow, editFlow, asFlow, decline, accept,
  };
}
export type TaskActions = ReturnType<typeof taskActions>;

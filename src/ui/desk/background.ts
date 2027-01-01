import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type Day, addDays, isWeekend, moment } from '../../core/dates';
import type { TaskStore } from '../../core/store';
import { isChasing } from '../../core/suggest';
import { type Task, bucketOf, isLate, isRinging } from '../../core/task';
import { DemoFolder } from '../folders';
import { formatDay } from '../format';
import { useEvery, useRedraw, useShell, useWindow } from '../hooks';
import type { Lang, Texts } from '../i18n';
import { type UpdateState, checkForUpdate, native, shell } from '../native';
import { type Marks, type Settings, loadMarks, saveMarks } from '../settings';
import { recall, recallJson, remember } from '../storage';
import { isActive } from './views';

/** What happens without a click: reading the folder, speaking up, tidying, looking for updates. */
interface Env { store: TaskStore; x: Texts; lang: Lang; settings: Settings; redraw: () => void }
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MORNING = '09:00';

const isDemo = (store: TaskStore) => store.folder instanceof DemoFolder;
const timeNow = () => moment(new Date()).slice(11);
const quietly = (job: Promise<unknown>) => job.catch(() => undefined);

/** Reads the folder every few seconds. Answers whether it can currently not be reached. */
export function useRefresh({ store, x, redraw }: Env, say: (text: string) => void): boolean {
  const [offline, setOffline] = useState(false);
  const busy = useRef(false);
  const check = async () => {
    if (busy.current || document.hidden) return;
    busy.current = true;
    const before = new Map(store.tasks.map((t) => [t.file, JSON.stringify(t)]));
    try {
      if (await store.refresh()) {
        const changed = store.tasks.filter((t) => before.get(t.file) !== JSON.stringify(t)).length;
        if (changed) say(x.outside(changed));
        redraw();
      }
      setOffline(false);
    } catch { setOffline(true); }
    busy.current = false;
  };
  useEvery(2500, check);
  useWindow('focus', check);
  return offline;
}

/** Tasks that others have changed since the user last looked. */
export function useOutside(store: TaskStore, folder: string | undefined): [Task[], markSeen: () => void] {
  const seen = useRef(0);
  const redraw = useRedraw();
  const outside = useMemo(() => {
    if (!folder) return [];
    const known = loadMarks(folder);
    if (!known) { saveMarks(folder, store.marks()); return []; }
    // What the app wrote itself is known, also after the next start.
    const own: Marks = store.ownMarks();
    if (Object.entries(own).some(([file, mark]) => known[file] !== mark)) saveMarks(folder, { ...known, ...own });
    return store.changedSince(known);
  }, [store.tasks, seen.current]);
  const markSeen = () => {
    if (!folder) return;
    saveMarks(folder, store.marks());
    seen.current++;
    redraw();
  };
  return [outside, markSeen];
}

// ---------- notifications ----------

/** Remembers for which files something was already said, and returns those that are new. */
function newsOf(key: string, state: Record<string, string>): (t: Task) => boolean {
  const old = recallJson<Record<string, string>>(key) ?? {};
  if (JSON.stringify(old) !== JSON.stringify(state)) remember(key, JSON.stringify(state));
  return (t) => old[t.file] !== state[t.file];
}
/** One notification for each task, or one for all if they are many. */
async function notifyEach(tasks: Task[], limit: number, one: (t: Task) => [title: string, text: string], title: (n: number) => string, line: (t: Task) => string) {
  if (tasks.length > limit) await quietly(shell.notify(title(tasks.length), tasks.slice(0, 4).map(line).join('\n')));
  else for (const t of tasks) await quietly(shell.notify(...one(t)));
}
const stateOf = (tasks: Task[], value: (t: Task) => string | undefined) => Object.fromEntries(tasks.map((t) => [t.file, value(t) ?? '']));

/** Speaks up once for every reminder and every overdue promise, also for those that came while the computer slept. */
export function useNotifications({ store, x, lang, settings, redraw }: Env): void {
  const last = useRef<string | undefined>(undefined);
  const person = (t: Task) => t.waitingFor ?? x.personOpen;

  const chase = async () => {
    if (isWeekend(store.today) || timeNow() < (settings.remindAt || MORNING)) return;
    const due = store.tasks.filter((t) => isChasing(t, store.today, settings.followUp));
    const isNew = newsOf('markdown-task-chased', stateOf(due, (t) => t.scheduled ?? t.waitingSince));
    await notifyEach(due.filter(isNew), 2, (t) => [x.chaseTitle(person(t)), t.title], x.chaseMany, (t) => `${person(t)}: ${t.title}`);
  };
  const ring = async () => {
    const now = store.tasks.filter((t) => isRinging(t, moment(new Date())));
    const state = stateOf(now, (t) => t.remindAt);
    if (JSON.stringify(state) === last.current) return;
    last.current = JSON.stringify(state);
    redraw();
    if (!native || isDemo(store)) return;
    void quietly(shell.badge(now.length));
    const about = (t: Task) => [t.status === 'waiting' ? `${x.waiting}: ${person(t)}` : t.project, t.due && x.dueOn + formatDay(t.due, lang)].filter(Boolean).join(', ') || x.ringNow;
    await notifyEach(now.filter(newsOf('markdown-task-rung', state)), 3, (t) => [t.title, about(t)], x.ringMany, (t) => t.title);
  };
  useEvery(10_000, async () => {
    // While the window is hidden nothing else reads the folder.
    if (native && document.hidden) await quietly(store.refresh());
    if (native && !isDemo(store)) await chase();
    await ring();
  }, 1500);

  /** Once a day at the chosen time: what is on today. */
  useEvery(30_000, async () => {
    const day = store.today;
    if (!native || !settings.remindAt || isDemo(store) || timeNow() < settings.remindAt || recall('markdown-task-reminded') === day) return;
    remember('markdown-task-reminded', day);
    await quietly(store.refresh());
    const due = store.tasks.filter((t) => isActive(t) && !t.needsReview && bucketOf(t, day) === day);
    const late = due.filter((t) => isLate(t, day)).length;
    if (due.length) await quietly(shell.notify(x.remindTitle(due.length), [...(late ? [x.remindLate(late)] : []), ...due.slice(0, 3).map((t) => t.title)].join('\n')));
    redraw();
  });
}

// ---------- tidying ----------

/** Moves deleted files into the trash of the computer after the chosen number of days. */
export function useAutoPurge({ store }: Env, days: number, purge: (files: string[], until: Day) => unknown): void {
  useEvery(HOUR, () => {
    if (!native || !days || !store.folder.remove || isDemo(store)) return;
    const until = addDays(store.today, -days);
    const files = store.expired(until);
    if (files.length) purge(files, until);
  }, 6000);
}

/** Runs `open` on the first look at the app each day. `ready` is asked before the day counts as opened. */
export function useMorning(today: Day, ready: () => boolean, open: () => void): void {
  const look = () => {
    if (document.hidden || !document.hasFocus() || !ready()) return;
    const last = recall('markdown-task-morning');
    if (last === today) return;
    remember('markdown-task-morning', today);
    // Not on the very first day: whoever just chose a folder wants to look around.
    if (last) open();
  };
  const latest = useRef(look);
  latest.current = look;
  useEffect(() => { const timer = setTimeout(() => latest.current(), 1200); return () => clearTimeout(timer); }, []);
  useWindow('focus', () => setTimeout(() => latest.current(), 400));
}

/** Looks for a new version once a day, if the user wants that. */
export function useUpdates(daily: boolean): [UpdateState, check: () => Promise<void>] {
  const [update, setUpdate] = useState<UpdateState>({ kind: 'idle' });
  useEvery(HOUR, async () => {
    if (!native || !daily || Date.now() - Number(recall('markdown-task-update-check') ?? 0) < DAY) return;
    remember('markdown-task-update-check', String(Date.now()));
    const found = await checkForUpdate();
    if (found.kind === 'newer') setUpdate(found);
  }, 8000);
  return [update, async () => { setUpdate({ kind: 'busy' }); setUpdate(await checkForUpdate()); }];
}

/** Before the app ends, the field that is still open gets saved. If that fails the app stays, or the text would be gone. */
export function useSafeQuit(store: TaskStore, failures: { current: number }): void {
  useShell('quitting', async () => {
    const before = failures.current;
    await shell.quitHold(false);
    (document.activeElement as HTMLElement | null)?.blur();
    for (let i = 0; i < 3; i++) {
      await new Promise((ok) => setTimeout(ok, 40));
      await store.idle();
    }
    await (failures.current === before ? shell.quitNow() : shell.quitHold(true));
  });
}

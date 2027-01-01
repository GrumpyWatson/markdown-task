import { type JSX, type TargetedKeyboardEvent, render } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { type Day, addDays, daysBetween, firstOfMonth, localDay, monday, monthDays, stripDays, toUtc, weekday, type Moment, moment } from '../core/dates';
import { UnsafeEdit, stepLabel } from '../core/document';
import { parseQuickEntry } from '../core/quick-entry';
import { newFromEntry, withDate } from '../core/quick-entry';
import { readColumns, readSort, sortTasks } from '../core/table';
import { Entry, type EntryResult } from './entry';
import { findLinks } from '../core/links';
import { commonRules, describeRule, plainRule } from '../core/recurrence';
import { Chasing, LeftOvers, Recap, copyText } from './rounds';
import { Bell, ReminderField, Ringing, remindText } from './reminders';
import { Agenda, useEvents } from './calendar';
import { OFFERS, type Offer, useOffer } from './offers';
import { keyFor, keyText, pressed } from './keys';
import { AreaForm, type FlowDraft, FlowForm } from './flow-form';
import type { Surroundings } from '../core/brain-folder';
import { type Flow } from '../core/flows';
import { FULL_DAY, type Suggestion, isChasing, isLeftOver, suggest, workdayIn } from '../core/suggest';
import { Conflict, NoBacklog, StepGone, TaskStore } from '../core/store';
import { BadRule, type Bucket, type Task, bucketOf, compareTasks, isLate, isOpen, isRinging, hasLabel, linkName } from '../core/task';
import { DemoFolder, type Dir, DiskFolder, lastFolder, rememberFolder, sampleBrain, sampleFiles } from './folders';
import { type Lang, texts, type Texts } from './i18n';
import { Coach, type Cmd, type Command, Commands, KEYS, LESSON, cmdKey, mac } from './learn';
import { Icon } from './icons';
import { bump, burst, flyTo, unfold, useGlide } from './motion';
import { openLink, app, native, on, type FolderInfo, type UpdateState } from './native';
import { Program } from './program';
import { Setup } from './setup';
import { Quick } from './quick';
import { AREAS, PURGE, restoreSettings, type Settings, hasSettings, loadMarks, loadSettings, saveMarks, saveSettings, shows } from './settings';
import { ColumnPicker, TaskTable } from './table';
import { applyLook, defaultAccent, projectColor, rawProjectColor } from './theme';

type View = { kind: 'day'; day: Bucket } | { kind: 'waiting' } | { kind: 'review' } | { kind: 'week' } | { kind: 'month' } | { kind: 'table' } | { kind: 'flows' } | { kind: 'outside' } | { kind: 'board' } | { kind: 'trash'; done: boolean } | { kind: 'area'; name: string } | { kind: 'project'; name: string | undefined };
type Held = { task: Task; step?: number };
type Dialog =
  | { kind: 'conflict'; error: Conflict; force: () => void }
  | { kind: 'nest'; task: Task; target: Task }
  | { kind: 'settings'; open?: 'look' | 'areas' | 'remind' | 'program' | 'others' | 'care' } | { kind: 'commands' } | { kind: 'purge'; files: string[]; days?: number } | { kind: 'left' } | { kind: 'recap' } | { kind: 'area' } | { kind: 'flow'; flow?: Flow; start: { name: string; summary: string; steps: string[] } } | { kind: 'problems' };

const Tick = () => <svg width="12" height="10" viewBox="0 0 12 10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 5l3 3L10.5 1.5" /></svg>;
const isField = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input:not([type=checkbox]),textarea,select');

function Modal({ children, onClose, label }: { children: JSX.Element | JSX.Element[]; onClose: () => void; label: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => { setTimeout(() => { if (before?.isConnected && document.activeElement === document.body) before.focus(); }, 0); };
  }, []);
  return <dialog ref={ref} aria-label={label} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>{children}</dialog>;
}

function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [store, setStore] = useState<TaskStore>();
  const [previous, setPrevious] = useState<{ name: string; open: () => void }>();
  const [openError, setOpenError] = useState(false);
  const [asked, setAsked] = useState(!native);
  const round = useRef(0);
  /** the real folder, waiting while someone practises */
  const real = useRef<TaskStore | undefined>(undefined);
  const [sysDark, setSysDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches);
  const [calm, setCalm] = useState(matchMedia('(prefers-reduced-motion: reduce)').matches);
  const x = texts[settings.lang];
  const dark = settings.look === 'dark' || (settings.look === 'system' && sysDark);

  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const f = () => setSysDark(m.matches);
    m.addEventListener('change', f);
    const r = matchMedia('(prefers-reduced-motion: reduce)');
    r.addEventListener('change', () => setCalm(r.matches));
    if (native) void app.folder().then((f) => { if (f) { remember(f); if (!settings.setup) setSettings((s) => ({ ...s, setup: true })); void openNative(f); } setAsked(true); }, () => setAsked(true));
    else lastFolder().then((d) => d && setPrevious({ name: d.name, open: () => void openDir(d) }), () => undefined);
    return () => m.removeEventListener('change', f);
  }, []);
  useEffect(() => {
    applyLook(settings, dark);
    saveSettings(settings);
  }, [settings, dark, calm]);

  useEffect(() => { if (native) void app.setLanguage(settings.lang).catch(() => undefined); }, [settings.lang]);

  const use = async (folder: Surroundings) => {
    const s = new TaskStore(folder);
    try { await s.refresh(); round.current++; setStore(s); setOpenError(false); } catch { setOpenError(true); }
  };
  const openDir = async (dir: Dir) => {
    try {
      if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') return;
      await use(await DiskFolder.open(dir));
      await rememberFolder(dir).catch(() => undefined);
      setPrevious({ name: dir.name, open: () => void openDir(dir) });
    } catch { setOpenError(true); }
  };
  const remember = (f: FolderInfo) => setPrevious({ name: f.label, open: () => void openNative(f) });
  const openNative = async (f: FolderInfo, waiting = false) => { try { const folder = await app.open(f); if (waiting) { const s = new TaskStore(folder); await s.refresh(); real.current = s; } else await use(folder); } catch { setOpenError(true); } };
  const openSamples = async () => { try { const f = await app.samples(sampleBrain(localDay(new Date()), settings.lang)); if (f) { real.current = undefined; remember(f); await openNative(f); } } catch { setOpenError(true); } };
  const pick = async () => {
    if (native) {
      const f = await app.pick().catch(() => null);
      if (f) { remember(f); await openNative(f); }
      return;
    }
    const dir = await window.showDirectoryPicker!({ id: 'tasks', mode: 'readwrite' }).catch(() => undefined);
    if (dir) await openDir(dir);
  };

  if (store) return <Main key={round.current} store={store} settings={settings} setSettings={setSettings} dark={dark} leave={() => { real.current = undefined; setStore(undefined); }} back={real.current && (() => { round.current++; setStore(real.current); real.current = undefined; })} samples={() => void openSamples()} restart={() => { real.current = undefined; setSettings((s) => ({ ...s, setup: false })); setStore(undefined); }} practise={() => { if (!(store.folder instanceof DemoFolder)) real.current = store; setSettings((s) => ({ ...s, practised: false })); void use(new DemoFolder(localDay(new Date()), settings.lang)); }} />;
  if (!asked) return null;
  if (native && !settings.setup) {
    return <Setup x={x} settings={settings} setSettings={setSettings} done={async (folder, practise) => {
      // The guide has just shown these. Raycast may be installed later.
      setSettings((s) => ({ ...s, setup: true, practised: !practise, offered: OFFERS.filter((o) => o !== 'raycast') }));
      if (folder) { remember(folder); await openNative(folder, practise); }
      if (practise) await use(new DemoFolder(localDay(new Date()), settings.lang));
    }} />;
  }
  const can = native || !!window.showDirectoryPicker;
  return (
    <div class="app"><div class="welcome">
      <h1>{x.welcome}</h1><p class="muted">{x.welcomeText}</p>
      <button class="btn main" onClick={() => use(new DemoFolder(localDay(new Date()), settings.lang))}>{x.tryDemo}</button>
      <p class="small">{x.demoNote}</p>
      {native && <><button class="btn" onClick={() => void openSamples()}>{x.openSamples}</button><p class="small">{x.sampleNote}</p></>}
      {previous && can && <button class="btn" onClick={previous.open}>{x.resume}{previous.name}</button>}
      <button class="btn" disabled={!can} onClick={pick}>{x.pick}</button>
      <p class="small">{native ? x.appPickNote : can ? x.pickNote : x.unsupported}</p>
      {openError && <p class="late" role="alert">{x.readFail}</p>}
    </div></div>
  );
}

function Main({ store, settings, setSettings, dark, leave, practise, back, restart, samples }: { store: TaskStore; settings: Settings; setSettings: (s: Settings | ((s: Settings) => Settings)) => void; dark: boolean; leave: () => void; practise: () => void; back?: () => void; restart: () => void; samples: () => void }) {
  const base = texts[settings.lang];
  // Own names for areas count everywhere.
  const x = useMemo((): Texts => {
    const names = Object.fromEntries(Object.entries(settings.names).filter(([, v]) => v?.trim())) as Partial<Texts>;
    const waiting = names.waiting ?? base.waiting;
    return { ...base, ...names, waitingDone: base.movedTo + waiting, columns: { ...base.columns, waiting } };
  }, [base, settings.names]);
  const [, redraw] = useState(0);
  const [view, setView] = useState<View>({ kind: 'day', day: store.today });
  const [selected, setSelected] = useState<string>();
  const [opened, setOpened] = useState<string>();
  const [draft, setDraft] = useState('');
  const [notes, setNotes] = useState('');
  const [weekStart, setWeekStart] = useState(() => monday(weekday(store.today) % 6 === 0 ? addDays(store.today, 2) : store.today));
  const [monthStart, setMonthStart] = useState(() => firstOfMonth(store.today));
  /** the day of the month view that shows all of its tasks */
  const [fullDay, setFullDay] = useState<Day>();
  const [lesson, setLesson] = useState<number | undefined>(store.folder instanceof DemoFolder && !settings.practised ? 0 : undefined);
  const [dragged, setDragged] = useState<string>();
  const byKey = useRef(false);
  const [over, setOver] = useState<string>();
  const [toast, setToast] = useState<{ text: string; undo: boolean; key?: string; back?: () => void }>();
  const [dialog, setDialog] = useState<Dialog>();
  const [offline, setOffline] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const who = useRef<HTMLInputElement>(null);
  const panelBusy = useRef(false);
  const held = useRef<Held | undefined>(undefined);
  const hover = useRef<number | undefined>(undefined);
  const today = store.today;
  const { tasks } = store;
  const around = store.folder as Surroundings;
  const has = Object.fromEntries(AREAS.map((a) => [a, shows(settings, a)])) as Record<(typeof AREAS)[number], boolean>;
  const locale = settings.lang === 'de' ? 'de-DE' : 'en-GB';

  const projects = useMemo(() => [...new Set([...(around.projects), ...tasks.flatMap((t) => t.projects.map(linkName))])].sort((a, b) => a.localeCompare(b)), [tasks]);
  const shownProjects = useMemo(() => projects.filter((p) => tasks.some((t) => hasLabel(t, p) && isOpen(t))), [projects, tasks]);
  const color = (p?: string) => projectColor(p, settings.colors, projects, dark);
  const fmt = (d: Day, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => toUtc(d).toLocaleDateString(locale, { ...o, timeZone: 'UTC' });
  const bucketName = (b: Bucket) => (b === today ? x.today : b === 'later' ? x.later : fmt(b, { weekday: 'long' }));

  const flows = [...store.flows, ...around.flows.filter((f) => !settings.hiddenFlows.includes(f.name))];
  const hiddenFlows = around.flows.filter((f) => settings.hiddenFlows.includes(f.name)).length;
  const people = [...new Set(tasks.flatMap((t) => (t.waitingFor ? [t.waitingFor] : [])))].sort((a, b) => a.localeCompare(b));
  const calm = (t: Task) => !(has.review && t.needsReview);
  const plannedDay = (t: Task): Day | undefined => { const b = bucketOf(t, today); return b === today ? today : t.scheduled ?? t.due; };

  // ---------- changed by others ----------
  const label = around.label;
  const outside = useMemo(() => {
    if (!label) return [];
    const known = loadMarks(label);
    if (!known) { saveMarks(label, store.marks()); return []; }
    const mine = store.ownMarks();
    if (Object.entries(mine).some(([f, m]) => known[f] !== m)) saveMarks(label, { ...known, ...mine });
    return store.changedSince(known);
  }, [tasks]);
  const [, seenAt] = useState(0);
  const markSeen = () => { if (label) { saveMarks(label, store.marks()); outside.length = 0; seenAt((v) => v + 1); } };

  // ---------- learning ----------
  /** Notes that a command was used, moves the practice on and returns the key worth showing. */
  const used = (c: Cmd): string | undefined => {
    const key = byKey.current;
    if (lesson !== undefined && LESSON[lesson] === c) setLesson(lesson + 1);
    const n = settings.known[c] ?? 0;
    if (n < 3) setSettings((s) => ({ ...s, known: { ...s.known, [c]: key ? 3 : n + 1 } }));
    return !key && n < 3 && settings.keyTips && !settings.clean && lesson === undefined ? cmdKey(settings.keys, c) || undefined : undefined;
  };

  // ---------- reading ----------
  useEffect(() => {
    let busy = false;
    const check = async () => {
      if (busy || document.hidden) return;
      busy = true;
      const before = new Map(store.tasks.map((t) => [t.file, t]));
      try {
        if (await store.refresh()) {
          const n = store.tasks.filter((t) => JSON.stringify(before.get(t.file)) !== JSON.stringify(t)).length;
          if (n) setToast({ text: x.outside(n), undo: false });
          redraw((v) => v + 1);
        }
        setOffline(false);
      } catch { setOffline(true); }
      busy = false;
    };
    const timer = setInterval(check, 2500);
    addEventListener('focus', check);
    return () => { clearInterval(timer); removeEventListener('focus', check); };
  }, [store, x]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(undefined), 9000); return () => clearTimeout(t); }, [toast]);
  const [update, setUpdate] = useState<UpdateState>({ kind: 'idle' });
  const checkUpdate = async () => { setUpdate({ kind: 'busy' }); setUpdate(await app.checkUpdate()); };
  const autoUpdate = useRef(settings.autoUpdate);
  autoUpdate.current = settings.autoUpdate;
  useEffect(() => {
    if (!native) return;
    const daily = async () => {
      const last = Number(localStorage.getItem('markdown-task-update-check') ?? 0);
      if (!autoUpdate.current || Date.now() - last < 864e5) return;
      localStorage.setItem('markdown-task-update-check', String(Date.now()));
      const found = await app.checkUpdate();
      if (found.kind === 'newer') setUpdate(found);
    };
    const first = setTimeout(() => void daily(), 8000);
    const timer = setInterval(() => void daily(), 36e5);
    const stops = [on('quitting', () => void quitting.current()), on('open-settings', () => setDialog({ kind: 'settings' })), on('check-update', () => { setDialog({ kind: 'settings', open: 'care' }); void checkUpdate(); })];
    return () => { clearTimeout(first); clearInterval(timer); stops.forEach((f) => f()); };
  }, []);
  /** Saves the field that is still open. If that fails, the app stays, or the text would be gone. */
  const failed = useRef(0);
  const quitting = useRef(async () => {
    const before = failed.current;
    await app.quitHold(false);
    (document.activeElement as HTMLElement | null)?.blur();
    for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 40)); await store.idle(); }
    await (failed.current === before ? app.quitNow() : app.quitHold(true));
  });
  // The Mac menu owns ⌘Z: in a field it undoes typing, elsewhere the last change.
  const menuUndo = useRef(() => undefined as unknown);
  menuUndo.current = () => (isField(document.activeElement) ? document.execCommand('undo') : dialog ? undefined : undo());
  useEffect(() => (native ? on('undo', () => { if (document.hasFocus()) menuUndo.current(); }) : undefined), []);
  const remind = useRef(() => undefined as unknown);
  remind.current = async () => {
    const now = new Date();
    if (!settings.remindAt || store.folder instanceof DemoFolder || `${now.getHours()}`.padStart(2, '0') + ':' + `${now.getMinutes()}`.padStart(2, '0') < settings.remindAt) return;
    // The window may have been closed for days, so nothing drawn earlier counts here.
    const day = store.today;
    if (localStorage.getItem('markdown-task-reminded') === day) return;
    localStorage.setItem('markdown-task-reminded', day);
    await store.refresh().catch(() => undefined);
    const due = store.tasks.filter((t) => (t.status === 'open' || t.status === 'in-progress') && !t.needsReview && bucketOf(t, day) === day);
    const late = due.filter((t) => isLate(t, day)).length;
    if (due.length) await app.notify(x.remindTitle(due.length), [late ? x.remindLate(late) : '', ...due.slice(0, 3).map((t) => t.title)].filter(Boolean).join('\n')).catch(() => undefined);
    redraw((v) => v + 1);
  };
  const ringing = tasks.filter((t) => isRinging(t, moment(new Date()))).sort((a, b) => a.remindAt!.localeCompare(b.remindAt!));
  const setReminder = (t: Task, at: Moment | undefined) => act((f) => store.setReminder(t, at, f), at ? `${x.reminded}: ${remindText(at, settings.lang)}` : x.reminderGone);
  const agendaDay = view.kind === 'day' && view.day !== 'later' ? view.day : today;
  const events = useEvents(settings.calendar && view.kind === 'day' && view.day !== 'later', agendaDay, settings.calendarsOff);
  const [offer, closeOffer] = useOffer(settings.tips && !settings.clean && settings.setup && lesson === undefined && view.kind === 'day' && !(store.folder instanceof DemoFolder), today, settings);
  const answered = (o: Offer) => { setSettings((s) => ({ ...s, offered: [...new Set([...s.offered, o])] })); closeOffer(); };
  const takeOffer = async (o: Offer) => {
    try {
      if (o === 'calendar') { await app.calendarAsk(); setSettings((s) => ({ ...s, calendar: true })); }
      else if (o === 'raycast') await app.installRaycast();
      else if (o === 'daily') setSettings((s) => ({ ...s, remindAt: '09:00' }));
      else await app.setAutostart(true);
      setToast({ text: x.offerOn, undo: false });
    } catch { setToast({ text: x.offerFail, undo: false }); }
    answered(o);
  };
  const chasing = tasks.filter((t) => isChasing(t, today, settings.followUp)).sort((a, b) => (a.waitingSince ?? '').localeCompare(b.waitingSince ?? ''));
  const purge = async (files: string[], quiet = false, until?: Day) => {
    const { gone, left } = await store.purge(files, until).catch(() => ({ gone: 0, left: 1 }));
    redraw((v) => v + 1);
    if (left && !quiet) setToast({ text: x.purgeFail, undo: false });
    else if (gone || !quiet) setToast({ text: x.purged(gone), undo: false });
  };
  const canPurge = !!store.folder.remove;
  const folderId = store.folder.id ?? '';
  const purgeDays = settings.purgeFor === folderId ? settings.purgeDays : 0;
  const autoPurge = useRef(() => undefined as unknown);
  autoPurge.current = () => { if (!native || !purgeDays || !canPurge || store.folder instanceof DemoFolder) return; const until = addDays(today, -purgeDays); const files = store.expired(until); if (files.length) void purge(files, true, until); };
  useEffect(() => { const first = setTimeout(() => autoPurge.current(), 6000); const again = setInterval(() => autoPurge.current(), 36e5); return () => { clearTimeout(first); clearInterval(again); }; }, []);
  const deleted = [...tasks.filter((t) => t.status === 'cancelled').map((t) => t.file), ...store.goneFlows.map((f) => f.file!)];
  const chaseAgain = workdayIn(today, settings.followUp || 3);
  const keepWaiting = (t: Task) => act((f) => store.schedule(t, chaseAgain, f), x.waitOn + fmt(chaseAgain));
  const chase = async (t: Task) => { await copyText(x.followUpText(t.waitingFor, t.title)); await act((f) => store.schedule(t, chaseAgain, f), x.chased + fmt(chaseAgain)); };
  const left = tasks.filter((t) => isLeftOver(t, today)).sort(compareTasks);
  const decideLeft = async (t: Task, what: number): Promise<boolean> => {
    const now = fresh(t);
    // Changed or finished elsewhere in the meantime: nothing left to decide.
    if (!now || !isOpen(now)) return true;
    const done = what === 4 ? await act((f) => store.toggleDone(now, f), x.done)
      : what === 3 ? await act((f) => store.discard(now, f), x.discarded)
        : await act((f) => store.schedule(now, what === 2 ? undefined : addDays(today, what), f), placed(now, what === 2 ? 'later' : addDays(today, what)));
    return done !== undefined;
  };
  const morning = useRef(() => undefined as unknown);
  morning.current = () => {
    if (document.hidden || !document.hasFocus() || dialog || lesson !== undefined || store.folder instanceof DemoFolder) return;
    const last = localStorage.getItem('markdown-task-morning');
    if (last === today) return;
    localStorage.setItem('markdown-task-morning', today);
    // Not on the very first day: whoever just chose a folder wants to look around.
    if (last && settings.morning && left.length) setDialog({ kind: 'left' });
  };
  useEffect(() => {
    const look = () => setTimeout(() => morning.current(), 400);
    const first = setTimeout(() => morning.current(), 1200);
    addEventListener('focus', look);
    return () => { clearTimeout(first); removeEventListener('focus', look); };
  }, []);
  const rung = useRef<string | undefined>(undefined);
  /** Speaks up once for every reminder that has come, also for those that came while the computer slept. */
  const ring = useRef(() => undefined as unknown);
  const chaseUp = async () => {
    const now = new Date();
    if (!native || store.folder instanceof DemoFolder || now.getDay() % 6 === 0 || moment(now).slice(11) < (settings.remindAt || '09:00')) return;
    const due = store.tasks.filter((t) => isChasing(t, store.today, settings.followUp));
    const state = Object.fromEntries(due.map((t) => [t.file, t.scheduled ?? t.waitingSince ?? '']));
    let old: Record<string, string> = {};
    try { old = JSON.parse(localStorage.getItem('markdown-task-chased') ?? '{}'); } catch { /* then each one speaks up again */ }
    const fresh = due.filter((t) => old[t.file] !== state[t.file]);
    if (JSON.stringify(old) !== JSON.stringify(state)) localStorage.setItem('markdown-task-chased', JSON.stringify(state));
    if (fresh.length > 2) await app.notify(x.chaseMany(fresh.length), fresh.slice(0, 4).map((t) => `${t.waitingFor ?? x.personOpen}: ${t.title}`).join('\n')).catch(() => undefined);
    else for (const t of fresh) await app.notify(x.chaseTitle(t.waitingFor ?? x.personOpen), t.title).catch(() => undefined);
  };
  ring.current = async () => {
    if (native && document.hidden) await store.refresh().catch(() => undefined);
    const now = store.tasks.filter((t) => isRinging(t, moment(new Date())));
    const state = Object.fromEntries(now.map((t) => [t.file, t.remindAt!]));
    const key = JSON.stringify(state);
    await chaseUp();
    if (key === rung.current) return;
    rung.current = key;
    redraw((v) => v + 1);
    if (!native || store.folder instanceof DemoFolder) return;
    void app.badge(now.length);
    let old: Record<string, string> = {};
    try { old = JSON.parse(localStorage.getItem('markdown-task-rung') ?? '{}'); } catch { /* then each one speaks up again */ }
    localStorage.setItem('markdown-task-rung', key);
    const fresh = now.filter((t) => old[t.file] !== t.remindAt);
    const line = (t: Task) => [t.status === 'waiting' ? `${x.waiting}: ${t.waitingFor ?? x.personOpen}` : t.project, t.due && x.dueOn + fmt(t.due)].filter(Boolean).join(', ') || x.ringNow;
    if (fresh.length > 3) await app.notify(x.ringMany(fresh.length), fresh.slice(0, 4).map((t) => t.title).join('\n')).catch(() => undefined);
    else for (const t of fresh) await app.notify(t.title, line(t)).catch(() => undefined);
  };
  useEffect(() => {
    const first = setTimeout(() => ring.current(), 1500);
    const soon = setInterval(() => ring.current(), 10000);
    const daily = native ? setInterval(() => remind.current(), 30000) : undefined;
    return () => { clearTimeout(first); clearInterval(soon); clearInterval(daily); };
  }, []);
  // After midnight the view moves on with the day.
  const lastToday = useRef(today);
  useEffect(() => { if (lastToday.current !== today) { lastToday.current = today; setView({ kind: 'day', day: today }); } });

  const wanted = view.kind === 'day' && draft.trim() ? parseQuickEntry(draft.replace(/\s\/$/, ''), projects, today, [], people, settings.own).title.toLowerCase() : draft.trim().toLowerCase();
  const inView = (t: Task) => {
    if (view.kind === 'week' || view.kind === 'month' || view.kind === 'flows' || view.kind === 'board') return false;
    if (view.kind === 'outside') return outside.includes(t);
    if (view.kind === 'trash') return t.status === (view.done ? 'done' : 'cancelled');
    const finishedToday = t.status === 'done' && t.completedDate === today;
    if (view.kind === 'table') return settings.tableShow === 'done' ? t.status === 'done' : t.status !== 'cancelled' && (settings.tableShow === 'all' || isOpen(t) || finishedToday);
    if (view.kind === 'review') return t.needsReview && isOpen(t);
    if (view.kind === 'waiting') return t.status === 'waiting' && calm(t);
    if (view.kind === 'area') return t.areas.includes(view.name) && (isOpen(t) || finishedToday);
    if (view.kind === 'project') return hasLabel(t, view.name) && (isOpen(t) || finishedToday);
    if (finishedToday) return view.kind === 'day' && bucketOf(t, today) === view.day;
    return view.kind === 'day' && (t.status === 'open' || t.status === 'in-progress') && calm(t) && bucketOf(t, today) === view.day;
  };
  const hits = wanted.length > 1 ? tasks.filter((t) => isOpen(t) && t.title.toLowerCase().includes(wanted)) : [];
  const searching = hits.length > 0;
  const weekCols = view.kind !== 'week' ? [] : Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((day) => ({ day, items: tasks.filter((t) => (t.status === 'open' || t.status === 'in-progress') && calm(t) && plannedDay(t) === day) })).filter((c, i) => i < 5 || c.items.length || c.day === today);
  const boardCols = view.kind !== 'board' ? [] : (['open', 'in-progress', 'waiting', 'done'] as const).map((status) => ({ status, items: tasks.filter((t) => t.status === status && calm(t) && (status !== 'done' || (!!t.completedDate && daysBetween(t.completedDate, today) < 7))) }));
  // Finished tasks stand on the day they were ticked off, so the past of a month is not empty.
  const monthCells = view.kind !== 'month' ? [] : monthDays(monthStart).map((day) => {
    const items = [...tasks.filter((t) => (t.status === 'open' || t.status === 'in-progress') && calm(t) && plannedDay(t) === day), ...tasks.filter((t) => t.status === 'done' && t.completedDate === day)];
    const all = items.length <= 3 || fullDay === day;
    return { day, items: all ? items : items.slice(0, 2), more: all ? 0 : items.length - 2, folds: all && items.length > 3 };
  });
  const columns = view.kind === 'week' || view.kind === 'month' || view.kind === 'board';
  const tableColumns = readColumns(settings.table);
  const list = searching ? hits : view.kind === 'board' ? boardCols.flatMap((c) => c.items) : view.kind === 'week' ? weekCols.flatMap((c) => c.items) : view.kind === 'month' ? monthCells.flatMap((c) => c.items) : view.kind === 'table' ? sortTasks(tasks.filter(inView), readSort(settings.tableSort), settings.lang) : view.kind === 'trash' ? tasks.filter(inView).sort((a, b) => (b.completedDate ?? '').localeCompare(a.completedDate ?? '') || b.file.localeCompare(a.file)).slice(0, 300) : tasks.filter(inView);
  // While someone is typing in the panel it must not switch to another task.
  const sel = (panelBusy.current ? tasks.find((t) => t.file === selected) : undefined) ?? list.find((t) => t.file === selected) ?? list[0];
  useEffect(() => { if (sel && sel.file !== selected) setSelected(sel.file); }, [sel?.file]);

  /** Rows with steps and an order of their own; the calendar views and the table have neither. */
  const rows = searching || (!columns && view.kind !== 'table');

  // ---------- writing ----------
  const act = useCallback(async <T,>(job: (force: boolean) => Promise<T>, message: string | (() => string), forced = false, key?: string): Promise<T | undefined> => {
    try {
      const last = store.lastChange;
      const r = await job(forced);
      const wrote = store.lastChange !== last;
      setToast({ text: !wrote ? x.nothing : typeof message === 'string' ? message : message(), undo: wrote, key: wrote ? key : undefined });
      return r;
    } catch (e) {
      failed.current++;
      await store.refresh().catch(() => undefined);
      if (e instanceof Conflict && e.field) setDialog({ kind: 'conflict', error: e, force: () => { void act(job, message, true, key); } });
      else setToast({ text: e instanceof NoBacklog || (e instanceof UnsafeEdit && e.message === 'Open') ? x.noBacklog : e instanceof UnsafeEdit ? x.unsafe : e instanceof BadRule ? x.badRule : e instanceof Conflict || e instanceof StepGone ? x.gone : x.writeFail, undo: false });
      return undefined;
    } finally { redraw((v) => v + 1); }
  }, [store, x]);

  const fresh = (t: Task) => store.tasks.find((y) => y.file === t.file);
  const placed = (t: Task, wantedBucket: Bucket) => () => {
    const n = fresh(t);
    if (!n) return x.scheduled;
    const b = bucketOf(n, today);
    if (n.due && n.scheduled && n.scheduled > n.due) return x.afterDue + fmt(n.due);
    const pulledByDue = n.due && b !== 'later' && (wantedBucket === 'later' || (n.due <= today && wantedBucket > today));
    if (pulledByDue) return x.stillDue + fmt(n.due!);
    return n.status === 'waiting' ? x.scheduled : x.movedTo + (b === 'later' && n.scheduled ? fmt(n.scheduled) : bucketName(b));
  };
  // The same thing must not run twice, neither by a double click nor by a fast key.
  const running = useRef(new Set<string>());
  const once = (id: string, job: () => Promise<unknown>) => {
    if (running.current.has(id)) return;
    running.current.add(id);
    void job().finally(() => setTimeout(() => running.current.delete(id), 120));
  };
  const single = (f: () => void) => (e: MouseEvent) => { if (e.detail < 2) f(); };
  const tile = (b: Bucket) => `[data-day="${b}"]`;
  const toDay = (t: Task, b: Bucket) => {
    flyTo(t.file, tile(b));
    if (!isOpen(t)) return act((f) => store.takeBack(t, dayOf(b), f), placed(t, b));
    return act((f) => store.schedule(t, b === 'later' ? undefined : b, f), placed(t, b), false, used('day'));
  };
  const toggle = (t: Task) => { if (isOpen(t)) burst(document.querySelector(`[data-file="${CSS.escape(t.file)}"] .check`)); once(t.file, () => act((f) => store.toggleDone(t, f), () => {
    if (!isOpen(t)) return x.reopened;
    const n = fresh(t);
    return n && isOpen(n) && n.scheduled ? x.repeats + fmt(n.scheduled) : x.done;
  }, false, used('done'))); };
  const wait = async (t: Task) => {
    const stay = view.kind === 'review';
    if (stay) flyTo(t.file, '[data-nav=waiting]');
    if (!(await act(async (f) => { await store.wait(t, undefined, f); return true; }, x.waitingDone, false, used('wait'))) || stay) return;
    setView({ kind: 'waiting' }); setDraft(''); setSelected(t.file);
    setTimeout(() => who.current?.focus(), 60);
  };
  const PRIOS = ['normal', 'high', 'low'] as const;
  const cyclePrio = (t: Task) => { const next = PRIOS[(PRIOS.indexOf(t.priority) + 1) % 3]!; return once(t.file, () => act((f) => store.setPriority(t, next, f), x.prioSet + x[next], false, used('prio'))); };
  const toColumn = (t: Task, status: 'open' | 'in-progress' | 'waiting' | 'done') => once(t.file, async () => {
    if (t.status === status) return;
    if (status === 'waiting') await act((f) => store.wait(t, undefined, f), x.waitingDone);
    else if (status !== 'done') await act((f) => store.setStatus(t, status, f), x.columns[status]);
    else await act((f) => store.toggleDone(t, f), () => { const n = fresh(t); return n && isOpen(n) && n.scheduled ? x.repeats + fmt(n.scheduled) : x.done; });
  });
  const nest = (task: Task, target: Task, sure = false) => {
    if (task.file === target.file) return;
    if (!isOpen(target)) { setToast({ text: x.targetDone, undo: false }); return; }
    if (!sure && (task.notes || task.due || task.source || task.recurrence || task.status === 'waiting')) { setDialog({ kind: 'nest', task, target }); return; }
    setDialog(undefined);
    void act(() => store.taskToStep(task, target), x.nested, false, used('nest')).then(() => { setSelected(target.file); setOpened(target.file); });
  };
  const decide = (t: Task, i: number) => once(t.file, async () => {
    if (i === 0) { flyTo(t.file, '[data-nav=today]'); await act((f) => store.takeBack(t, t.scheduled ?? today, f), placed(t, t.scheduled ?? today)); }
    else if (i === 1) await wait(t);
    else if (i === 2) await act(() => store.toIdea(t), x.idea);
    else await act((f) => store.discard(t, f), x.discarded);
  });
  // The app never writes to flows kept elsewhere in the folder: it only takes them out of the list.
  const hideFlow = (f: Flow, on = true) => setSettings((s) => ({ ...s, hiddenFlows: [...s.hiddenFlows.filter((n) => n !== f.name), ...(on ? [f.name] : [])] }));
  const removeFlow = (f: Flow) => {
    if (f.file) { void act(() => store.removeFlow(f), x.flowGone); return; }
    hideFlow(f);
    setToast({ text: x.flowHidden, undo: true, back: () => { hideFlow(f, false); setToast(undefined); } });
  };
  const saveFlow = async (to: FlowDraft, old?: Flow) => {
    const saved = await act<unknown>(() => (old?.file ? store.saveFlow(old, to) : store.createFlow(to)), x.flowSaved);
    // A changed flow takes the place of the one it came from.
    if (saved !== undefined && old && !old.file) { hideFlow(old); setToast({ text: x.flowSaved, undo: true, back: () => { hideFlow(old, false); void undo(); } }); }
  };
  const startFlow = (f: Flow) => once(`flow:${f.name}`, async () => {
    const file = await act(() => store.startFlow(f), x.flowStarted);
    if (file) { setView({ kind: 'day', day: today }); setSelected(file); setOpened(file); }
  });
  const copyFollowUp = async (t: Task) => {
    await copyText(x.followUpText(t.waitingFor, t.title));
    setToast({ text: x.copied, undo: false });
  };
  const undo = async () => {
    const key = used('undo');
    if (!store.canUndo) { setToast({ text: x.nothingToUndo, undo: false }); return; }
    try { await store.undo(); setToast({ text: x.undone, undo: store.canUndo, key }); }
    catch (e) {
      if (e instanceof Conflict) store.dropUndo();
      await store.refresh().catch(() => undefined);
      setToast({ text: e instanceof Conflict ? x.undoConflict : x.writeFail, undo: false });
    }
    redraw((v) => v + 1);
  };

  const add = async (r: EntryResult) => {
    const inProject = view.kind === 'project' ? view.name : undefined;
    // A new task belongs to the list on screen, unless the sentence says otherwise.
    const task = newFromEntry({ ...r, project: r.project ?? inProject, needsReview: r.needsReview || view.kind === 'review' }, view.kind === 'day' && view.day !== 'later' ? view.day : undefined);
    if (view.kind === 'waiting' && !task.needsReview) task.status = 'waiting';
    if (view.kind === 'area' && !task.areas?.includes(view.name)) task.areas = [...(task.areas ?? []), view.name];
    // Cleared at once: a second Enter must not add it twice, and what is typed next stays.
    const typed = draft;
    const typedNotes = notes;
    setDraft('');
    const file = await act(() => store.create(task), x.created, false, used('new'));
    if (!file) { setDraft((d) => d || typed); setNotes(typedNotes); return; }
    if (!panelBusy.current) setSelected(file);
    const t = store.tasks.find((y) => y.file === file);
    if (!t) return;
    if (t.needsReview && has.review) setView({ kind: 'review' });
    else if (t.status === 'waiting') { setView({ kind: 'waiting' }); if (!t.waitingFor) setTimeout(() => who.current?.focus(), 60); }
    else if (view.kind === 'day' || view.kind === 'review' || view.kind === 'trash') setView({ kind: 'day', day: bucketOf(t, today) });
  };

  // ---------- dragging ----------
  const accept = (e: DragEvent) => { if (!held.current) return false; e.preventDefault(); e.stopPropagation(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; return true; };
  const zone = (key: string, drop: (h: Held) => void) => ({
    // WebKit decides already on entering whether something may be dropped here.
    onDragEnter: (e: DragEvent) => accept(e),
    onDragOver: (e: DragEvent) => { if (accept(e) && over !== key) setOver(key); },
    onDrop: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(undefined); clearTimeout(hover.current); const h = held.current; held.current = undefined; if (h) drop(h); },
  });
  const drag = (h: Held) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => { e.stopPropagation(); held.current = h; setTimeout(() => setDragged(h.step === undefined ? h.task.file : undefined), 0); if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', h.step === undefined ? h.task.title : h.task.steps[h.step]!.text); } },
    onDragEnd: () => { held.current = undefined; setOver(undefined); setDragged(undefined); clearTimeout(hover.current); },
  });
  const extract = (h: Held, extra: Parameters<TaskStore['stepToTask']>[2]) => act(() => store.stepToTask(h.task, h.step!, extra), x.extracted).then((f) => { if (f) setSelected(f); });
  const dayOf = (b: Bucket): Day | undefined => (b === 'later' ? undefined : b);
  const dropDay = (b: Bucket) => (h: Held) => {
    setDragged(undefined); bump(document.querySelector(tile(b)));
    if (h.step !== undefined) void extract(h, { scheduled: dayOf(b) });
    else if (h.task.status === 'waiting' || h.task.needsReview || !isOpen(h.task)) void act((f) => store.takeBack(h.task, dayOf(b), f), placed(h.task, b));
    else void toDay(h.task, b);
  };
  const dropWaiting = (h: Held) => { if (h.step !== undefined) void extract(h, { status: 'waiting' }); else if (h.task.status !== 'waiting') void wait(h.task); };
  const dropProject = (name: string | undefined) => (h: Held) => { if (h.step !== undefined) void extract(h, { project: name }); else if (h.task.project !== name) void act((f) => store.setProject(h.task, name, f), x.project); };
  const setArea = (t: Task, name: string, on: boolean) => act((f) => store.setArea(t, name, on, f), on ? x.inArea + name : x.outOfArea + name);
  const dropArea = (name: string) => (h: Held) => { if (h.step !== undefined) void extract(h, { areas: [name] }); else if (!h.task.areas.includes(name)) void setArea(h.task, name, true); };
  const dropAt = (index: number) => (h: Held) => {
    if (h.step !== undefined) { void extract(h, view.kind === 'day' ? { scheduled: dayOf(view.day) } : view.kind === 'waiting' ? { status: 'waiting' } : view.kind === 'project' ? { project: view.name } : view.kind === 'area' ? { areas: [view.name] } : {}); return; }
    if (searching || view.kind === 'trash') return;
    const from = list.indexOf(h.task);
    const at = from >= 0 && from < index ? index - 1 : index;
    if (at !== from) void act(() => store.reorder(list, h.task, at), x.moved, false, used('move'));
  };
  const moveBy = (d: number) => {
    if (!sel || searching || !rows || view.kind === 'trash') return;
    const at = list.indexOf(sel) + d;
    if (at >= 0 && at < list.length) { setSelected(sel.file); void act(() => store.reorder(list, sel, at), x.moved, false, used('move')); }
  };

  // ---------- keys ----------
  const days: Bucket[] = [...stripDays(today), 'later'];
  const go = (v: View) => { setView(v); setDraft(''); };
  const showCommands = () => { used('commands'); setDialog({ kind: 'commands' }); };
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (dialog) return;
    byKey.current = true;
    setTimeout(() => { byKey.current = false; }, 0);
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); showCommands(); return; }
    const k = e.key.toLowerCase();
    const chord = pressed(e);
    const command = chord ? commands.find((c) => c.id && !c.off && keyFor(settings.keys, c.id) === chord) : undefined;
    const stop = () => e.preventDefault();
    if (isField(e.target)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      // A combination works while writing, a plain key is text.
      else if (command && /^(mod|ctrl)\+/.test(chord!)) { stop(); if (!e.repeat) command.run(); }
      return;
    }
    if (mod && k === 'z' && !e.shiftKey) { stop(); void undo(); return; }
    if (command) { stop(); if (!e.repeat) { if (sel) setSelected(sel.file); command.run(); } return; }
    if (e.metaKey || e.ctrlKey) return;
    if (e.altKey) { if (k === 'arrowup' || k === 'arrowdown') { stop(); moveBy(k === 'arrowup' ? -1 : 1); } return; }
    const i = sel ? list.indexOf(sel) : -1;
    if (k === 'escape') setToast(undefined);
    else if (view.kind === 'month' && !searching && (k === 'pageup' || k === 'pagedown')) { stop(); setMonthStart(firstOfMonth(monthStart, k === 'pageup' ? -1 : 1)); }
    else if (k === 'arrowdown' || k === 'arrowup') {
      stop();
      const t = list[Math.max(0, Math.min(list.length - 1, i + (k === 'arrowdown' ? 1 : -1)))];
      if (t) { setSelected(t.file); document.getElementById(`t-${t.file}`)?.scrollIntoView({ block: 'nearest' }); (document.activeElement as HTMLElement | null)?.blur(); }
    } else if (!sel || e.repeat) return;
    else if (view.kind === 'review' && /^[1-4]$/.test(k)) { stop(); decide(sel, Number(k) - 1); }
    else if (k === 'enter' && !rows && !(e.target instanceof HTMLElement && e.target.closest('button:not([data-file]),summary'))) { stop(); openTask(sel); }
    else if (k === 'arrowright' && rows) { stop(); used('steps'); setSelected(sel.file); setOpened(sel.file); setTimeout(() => (document.getElementById(`t-${sel.file}`)?.querySelector('.steps input') as HTMLElement | null)?.focus(), 30); }
    else if (k === 'arrowleft') { stop(); setOpened(undefined); }
    else if (/^[1-7]$/.test(k) && view.kind !== 'review' && view.kind !== 'month') { stop(); if (view.kind === 'board') { const c = boardCols[Number(k) - 1]; if (c) toColumn(sel, c.status); return; } const d = view.kind === 'week' ? weekCols[Number(k) - 1]?.day : days[Number(k) - 1]; if (d) void toDay(sel, d); }
  };
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);

  // ---------- drawing ----------
  const open = tasks.filter((t) => (t.status === 'open' || t.status === 'in-progress') && calm(t));
  const waiting = tasks.filter((t) => t.status === 'waiting' && calm(t));
  const review = tasks.filter((t) => t.needsReview && isOpen(t));
  const declined = useMemo(() => new Set(settings.declined), [settings.declined]);
  const tips = settings.scope !== 'simple' && settings.tips ? suggest(tasks, today, declined, { flows: has.flows ? flows : [], activeProjects: around.activeProjects }).filter((s) => s.rule !== 'follow-up') : [];
  const viewKey = searching ? 'search' : JSON.stringify(view) + (view.kind === 'week' ? weekStart : view.kind === 'month' ? monthStart : '');
  const glide = useGlide(viewKey);
  const tipText = (s: Suggestion): string[] => s.rule === 'overdue' ? x.tip.overdue(s.task.title, fmt(s.task.due!)) : s.rule === 'follow-up' ? x.tip['follow-up'](s.task.title, s.days) : s.rule === 'postponed' ? x.tip.postponed(s.task.title, s.times)
    : s.rule === 'flow' ? x.tip.flow(s.task.title, s.flow.name) : s.rule === 'full-day' ? x.tip['full-day'](bucketName(s.day), s.count, s.task.title, fmt(s.to, { weekday: 'long' })) : x.tip['no-next-step'](s.project);
  const show = (t: Task) => { setView(t.status === 'done' && t.completedDate !== today ? { kind: 'trash', done: true } : t.status === 'waiting' ? { kind: 'waiting' } : { kind: 'day', day: bucketOf(t, today) }); setDraft(''); setSelected(t.file); };
  /** The table has the details beside it, the other views go to the list of the task. */
  const openTask = (t: Task) => { if (view.kind === 'table') { setSelected(t.file); setSettings((o) => ({ ...o, tableDetails: true })); } else show(t); };
  const addOn = (d: Day) => { setDraft(`${withDate('', parseQuickEntry('', projects, today), 'scheduled', d, settings.lang)} `); setTimeout(() => input.current?.focus(), 0); };
  const runTip = (s: Suggestion) => {
    if (s.rule === 'overdue') void toDay(s.task, today);
    else if (s.rule === 'follow-up') { void copyFollowUp(s.task); decline(s); }
    else if (s.rule === 'postponed') { show(s.task); setOpened(s.task.file); setTimeout(() => (document.getElementById(`t-${s.task.file}`)?.querySelector('.steps input') as HTMLElement | null)?.focus(), 60); }
    else if (s.rule === 'flow') { show(s.task); setOpened(s.task.file); once(s.task.file, () => act(() => store.addSteps(s.task, s.flow.steps), x.step)); }
    else if (s.rule === 'full-day') void toDay(s.task, s.to);
    else { go({ kind: 'project', name: s.project }); setTimeout(() => input.current?.focus(), 0); }
  };
  const decline = (s: Suggestion) => setSettings((o) => ({ ...o, declined: [...o.declined.slice(-400), s.id] }));
  const toReminder = (t: Task) => { setSelected(t.file); setTimeout(() => document.querySelector<HTMLElement>('#remind input, #remind button')?.focus(), 30); };
  const newFlow = (start = { name: '', summary: '', steps: [] as string[] }, flow?: Flow) => setDialog({ kind: 'flow', flow, start });
  const above = sel && list.indexOf(sel) > 0 && rows && view.kind !== 'review' ? list[list.indexOf(sel) - 1] : undefined;
  const commands: Command[] = [
    { id: 'new', name: x.cmd.new, run: () => { if (view.kind === 'flows') { go({ kind: 'day', day: today }); setTimeout(() => input.current?.focus(), 30); } else input.current?.focus(); } },
    { id: 'done', name: x.cmd.done, off: !sel, run: () => sel && void toggle(sel) }, { name: x.cmd.steps, key: '→', off: !sel || !rows, run: () => sel && setOpened(sel.file) },
    ...days.map((d, i) => ({ name: x.cmd.to + bucketName(d), key: String(i + 1), off: !sel || view.kind === 'review' || columns, run: () => { if (sel) void toDay(sel, d); } })),
    { id: 'wait', name: x.cmd.wait, off: !sel, run: () => { if (sel && sel.status !== 'waiting') void wait(sel); else who.current?.focus(); } }, { id: 'nest', name: x.cmd.nest, off: !above, run: () => sel && above && nest(sel, above) },
    { name: x.cmd.up, key: mac ? '⌥↑' : 'Alt ↑', off: !sel || !rows, run: () => moveBy(-1) }, { name: x.cmd.down, key: mac ? '⌥↓' : 'Alt ↓', off: !sel || !rows, run: () => moveBy(1) },
    { id: 'prio', name: x.cmd.prio, off: !sel, run: () => sel && void cyclePrio(sel) }, { id: 'progress', name: x.cmd.progress, off: !sel, run: () => sel && toColumn(sel, sel.status === 'in-progress' ? 'open' : 'in-progress') },
    { id: 'remind', name: x.cmd.remind, off: !sel || !isOpen(sel), run: () => sel && toReminder(sel) },
    { id: 'discard', name: x.cmd.discard, off: !sel || !isOpen(sel), run: () => { if (sel) void act((f) => store.discard(sel, f), x.discarded); } },
    { name: x.cmd.undo, key: KEYS.undo, run: () => void undo() },
    { id: 'go:day', name: x.cmd.go + x.today, run: () => go({ kind: 'day', day: today }) },
    ...([['review', x.review, has.review], ['waiting', x.waiting, has.waiting], ['week', x.week, has.week], ['month', x.month, has.month], ['board', x.board, has.board], ['table', x.table, has.table], ['flows', x.flows, has.flows], ['outside', x.outsideView, !!label]] as const).filter(([, , on]) => on).map(([kind, name]) => ({ id: `go:${kind}`, name: x.cmd.go + name, run: () => go({ kind }) })),
    ...settings.own.map((name) => ({ id: `go:area:${name}`, name: x.cmd.go + name, run: () => go({ kind: 'area', name }) })),
    ...projects.map((name) => ({ id: `go:project:${name}`, name: x.cmd.go + name, run: () => go({ kind: 'project', name }) })),
    { id: 'go:trash', name: x.cmd.go + x.trash, run: () => go({ kind: 'trash', done: false }) }, { id: 'go:finished', name: x.cmd.go + x.finished, run: () => go({ kind: 'trash', done: true }) }, { id: 'flow', name: x.newFlow, off: !has.flows, run: () => { go({ kind: 'flows' }); newFlow(); } },
    { id: 'recap', name: x.recap, run: () => setDialog({ kind: 'recap' }) }, { id: 'left', name: x.leftOver, off: !left.length, run: () => setDialog({ kind: 'left' }) },
    { id: 'look', name: x.cmd.look, run: () => setSettings((s) => ({ ...s, look: dark ? 'light' : 'dark' })) }, { id: 'clean', name: x.cmd.clean, run: () => setSettings((s) => ({ ...s, clean: !s.clean })) }, { id: 'commands', name: x.allCommands, run: showCommands },
    { name: x.practice, run: practise }, { id: 'settings', name: x.settings, run: () => setDialog({ kind: 'settings' }) }, { name: x.checkUpdate, off: !native, run: () => { setDialog({ kind: 'settings', open: 'care' }); void checkUpdate(); } },
  ];
  const key = (id: string) => keyText(keyFor(settings.keys, id));
  const title = searching ? x.search : view.kind === 'day' ? bucketName(view.day) : view.kind === 'project' ? view.name ?? x.noProject : view.kind === 'outside' ? x.outsideView : view.kind === 'area' ? view.name : view.kind === 'month' ? fmt(monthStart, { month: 'long', year: 'numeric' }) : x[view.kind];
  const sub = searching ? String(hits.length) : settings.clean && view.kind !== 'day' ? '' : view.kind === 'day' ? (view.day === 'later' ? '' : fmt(view.day, { weekday: 'long', day: 'numeric', month: 'long' })) : view.kind === 'waiting' ? x.promised : view.kind === 'review' ? x.reviewSub : view.kind === 'flows' ? x.flowsSub : view.kind === 'outside' ? x.outsideSub : view.kind === 'board' ? x.boardSub : view.kind === 'trash' ? '' : view.kind === 'week' ? '' : x.allOpen;
  const when = (t: Task) => {
    if (!isOpen(t)) return view.kind === 'trash' && t.completedDate ? fmt(t.completedDate) : '';
    if (t.status === 'waiting') { const n = t.waitingSince ? daysBetween(t.waitingSince, today) : 0; return n <= 0 ? x.sinceToday : x.since + n + (n === 1 ? x.oneDay : x.days); }
    if (t.due && t.due < today) return x.overdue + fmt(t.due, { day: 'numeric', month: 'short' });
    if (t.scheduled && t.scheduled < today && isOpen(t)) { const n = daysBetween(t.scheduled, today); return x.since + n + (n === 1 ? x.oneDay : x.days); }
    if (t.due) return x.dueOn + fmt(t.due);
    return t.scheduled && (view.kind !== 'day' || view.day === 'later' || searching) ? fmt(t.scheduled) : '';
  };
  const lateRow = (t: Task) => isOpen(t) && (t.status === 'waiting' ? !!t.scheduled && t.scheduled <= today : isLate(t, today));

  const card = (t: Task) => (
    <button key={t.file} data-file={t.file} class={`wcard${sel === t ? ' sel' : ''}${dragged === t.file ? ' held' : ''}${t.status === 'done' ? ' is-done' : ''}`} aria-current={sel === t} {...drag({ task: t })} onClick={() => setSelected(t.file)} onDblClick={() => show(t)}>
      <span class="name" style={{ fontSize: '15px' }}>{t.priority === 'high' && <b class="late" aria-label={x.high}>! </b>}{t.title}</span>
      <span class="meta"><span class="dot s" style={{ background: color(t.project) }} />{t.status === 'waiting' && view.kind === 'board' && <span>{t.waitingFor ?? x.personOpen},</span>}{t.project ?? x.noProject}{t.due && t.status !== 'done' && <span class={isLate(t, today) ? 'late' : ''}>· {x.dueOn}{fmt(t.due, { day: 'numeric', month: 'short' })}</span>}</span>
    </button>
  );
  const row = (t: Task, i: number) => {
    const isOpened = opened === t.file;
    const done = !isOpen(t);
    const dn = t.steps.filter((s) => s.done).length;
    return (
      <div key={t.file} id={`t-${t.file}`} data-file={t.file} class={`row${dragged === t.file ? ' held' : ''}${sel === t ? ' sel' : ''}${done ? ' is-done' : ''}${over === `b-${i}` ? ' before' : ''}${over === `b-${i + 1}` && i === list.length - 1 ? ' after' : ''}`}
        {...drag({ task: t })}
        onDragEnter={(e) => accept(e)}
        onDragOver={(e) => {
          if (!accept(e)) return;
          const r = e.currentTarget.getBoundingClientRect();
          const key = `b-${e.clientY > r.top + r.height / 2 ? i + 1 : i}`;
          if (over !== key) setOver(key);
          // Resting on a task opens its steps, so something can be dropped inside.
          if (hover.current === undefined || (e.currentTarget as HTMLElement).dataset.h !== '1') {
            document.querySelectorAll('[data-h]').forEach((n) => n.removeAttribute('data-h'));
            (e.currentTarget as HTMLElement).dataset.h = '1';
            clearTimeout(hover.current);
            hover.current = window.setTimeout(() => { if (held.current && held.current.task.file !== t.file) setOpened(t.file); }, 600);
          }
        }}
        onDrop={(e) => { const r = e.currentTarget.getBoundingClientRect(); zone('', dropAt(e.clientY > r.top + r.height / 2 ? i + 1 : i)).onDrop(e); }}>
        <div class="line">
          <button class={`check${done ? ' on' : ''}`} aria-label={(done ? x.reopen : x.finish) + t.title} onClick={() => { setSelected(t.file); void toggle(t); }}><i><Tick /></i></button>
          <button class="pick" onClick={() => setSelected(t.file)} aria-current={sel === t}>
            <span class="name">{t.priority === 'high' && <b class="late" aria-label={x.high}>! </b>}<span class="txt">{t.title}</span></span>
            <span class="meta"><span class="dot s" style={{ background: color(t.project) }} />{t.status === 'waiting' && <span>{t.waitingFor ?? x.personOpen},</span>}<span>{t.projects.map(linkName).join(', ') || x.noProject}</span>{t.recurrence && <span aria-hidden="true">↻</span>}{t.remindAt && isOpen(t) && <span class={`bellat${isRinging(t, moment(new Date())) ? ' late' : ''}`} aria-label={`${x.reminder} ${remindText(t.remindAt, settings.lang)}`}><Bell />{remindText(t.remindAt, settings.lang)}</span>}{t.status === 'in-progress' && <span class="tagged">{x.inProgress}</span>}{t.priority === 'low' && <span>· {x.low}</span>}{t.needsReview && view.kind !== 'review' && <span class="late">{x.toReview}</span>}{t.needsReview && view.kind === 'review' && t.source && <span>· {t.source.replace(/^\[\[|\]\]$/g, '')}</span>}</span>
          </button>
          {view.kind === 'trash' && <button class="btn restore" onClick={single(() => void toggle(t))}>{x.restore}</button>}
          <span class={`when${lateRow(t) ? ' late' : ''}`}>{when(t)}</span>
          <button class="tog" aria-expanded={isOpened} aria-label={x.stepsOf + t.title} onClick={() => { if (!isOpened) { const key = used('steps'); if (key) setToast({ text: x.cmd.steps, undo: false, key }); } setOpened(isOpened ? undefined : t.file); setSelected(t.file); }}>
            <span>{t.steps.length ? `${dn}/${t.steps.length}` : ''}</span>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2l4 4-4 4" /></svg>
          </button>
        </div>
        {view.kind === 'review' && (
          <div class="ask">{t.notes && <p>{t.notes}</p>}<div>{x.decide.map((n, k) => <button key={n} class="btn two-line" onClick={single(() => decide(t, k))}>{n}{!settings.clean && <small>{x.decideWhat[k]}</small>}</button>)}</div></div>
        )}
        {isOpened && view.kind !== 'review' && (
          <div ref={unfold} class={`steps${over === `s-${t.file}` ? ' over' : ''}`} {...zone(`s-${t.file}`, (h) => {
            if (h.step === undefined) nest(h.task, t);
            else if (!isOpen(t)) setToast({ text: x.targetDone, undo: false });
            else if (h.task.file !== t.file) void act(() => store.moveStep(h.task, h.step!, t), x.step);
          })}>
            {t.steps.map((s, k) => {
              const { label: name, important } = stepLabel(s.text);
              const same = (from: number, d: number) => { for (let n = from + d; n >= 0 && n < t.steps.length; n += d) { if ((t.steps[n]!.level ?? 0) < (s.level ?? 0)) return -1; if ((t.steps[n]!.level ?? 0) === (s.level ?? 0)) return n; } return -1; };
              const focus = (n: number) => { const box = document.getElementById(`t-${t.file}`)!.querySelector('.steps')!; (box.querySelectorAll<HTMLElement>('.step')[n] ?? box.querySelector<HTMLElement>('input'))?.focus(); };
              const mark = () => once(`${t.file}/step`, () => act(() => store.markStep(t, k), x.stepMarked));
              const move = (d: number) => { const n = same(k, d); if (n >= 0) once(`${t.file}/step`, async () => { await act(() => store.arrangeStep(t, k, n, d > 0), x.moved); const now = fresh(t)?.steps.findIndex((y) => y.text === s.text) ?? k; setTimeout(() => focus(now), 30); }); };
              const half = (e: DragEvent) => { const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); return e.clientY > b.top + b.height / 2; };
              const mine = () => held.current?.step !== undefined && held.current.task.file === t.file && held.current.step !== k;
              return (
                <div key={k} tabIndex={-1} class={`step${s.done ? ' is-done' : ''}${over === `n-${t.file}-${k}-0` ? ' before' : over === `n-${t.file}-${k}-1` ? ' after' : ''}`} style={s.level ? { marginLeft: `${s.level * 22}px` } : undefined} {...drag({ task: t, step: k })}
                  onDragEnter={(e) => { if (mine()) accept(e); }}
                  onDragOver={(e) => { if (!mine() || !accept(e)) return; const key = `n-${t.file}-${k}-${half(e) ? 1 : 0}`; if (over !== key) setOver(key); }}
                  onDrop={(e) => { if (!mine()) return; const from = held.current!.step!; const after = half(e); zone('', () => void act(() => store.arrangeStep(t, from, k, after), x.moved)).onDrop(e); }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey) return;
                    const key = e.key.toLowerCase();
                    const chord = pressed(e);
                    const [tick, star] = [' ', keyFor(settings.keys, 'done')].includes(chord ?? '') ? [true, false] : [false, !!chord && chord === keyFor(settings.keys, 'prio')];
                    const known = tick || star || ['arrowup', 'arrowdown', 'arrowleft'].includes(key);
                    if (known) { e.preventDefault(); e.stopPropagation(); }
                    if (e.altKey && (key === 'arrowup' || key === 'arrowdown')) move(key === 'arrowup' ? -1 : 1);
                    else if (key === 'arrowup') { if (k > 0) focus(k - 1); } else if (key === 'arrowdown') focus(k + 1);
                    else if (key === 'arrowleft') { setOpened(undefined); }
                    else if (star) mark();
                    else if (tick) once(`${t.file}/step`, () => act(() => store.toggleStep(t, k), x.step));
                  }}>
                  <button class={`check s${s.done ? ' on' : ''}`} tabIndex={-1} aria-label={(s.done ? x.reopen : x.finish) + name} onClick={() => act(() => store.toggleStep(t, k), x.step)}><i><Tick /></i></button>
                  <span class="t">{important && <b class="late" aria-hidden="true">! </b>}<span class="txt">{name}</span></span>
                  <button class={`mark${important ? ' on' : ''}`} tabIndex={-1} aria-pressed={important} aria-label={`${x.important}: ${name}`} title={`${x.important} (P)`} onClick={mark}>!</button>
                </div>
              );
            })}
            {isOpen(t) && <input onKeyUp={(e) => e.stopPropagation()} aria-label={x.addStep} placeholder={x.addStep} onKeyDown={(e) => {
              const el = e.currentTarget;
              if (e.key === 'ArrowUp' && !el.value && t.steps.length) { e.preventDefault(); e.stopPropagation(); [...el.parentElement!.querySelectorAll<HTMLElement>('.step')].at(-1)?.focus(); return; }
              if (e.key === 'Enter' && !e.isComposing && el.value.trim()) { const v = el.value.trim(); el.value = ''; void act(() => store.addStep(t, v), x.step).then((r) => { if (!r && !el.value) el.value = v; }); }
            }} />}
          </div>
        )}
      </div>
    );
  };

  const h = x.hint;

  return (
    <div class="app">
      <nav aria-label={x.views}>
        {store.folder instanceof DemoFolder && <p class="demo">{x.demoFolder}<button onClick={back ?? leave}>{back ? x.backToFolder : x.pick}</button></p>}
        <button data-nav="today" aria-pressed={view.kind === 'day'} class={over === 'today' ? 'over' : ''} onClick={() => go({ kind: 'day', day: today })} {...zone('today', dropDay(today))}><Icon name="today" />{x.today}<span class="n">{open.filter((t) => bucketOf(t, today) === today).length || ''}</span></button>
        {has.review && <button aria-pressed={view.kind === 'review'} onClick={() => go({ kind: 'review' })}><Icon name="review" />{x.review}<span class="n">{review.length || ''}</span></button>}
        {has.waiting && <button data-nav="waiting" aria-pressed={view.kind === 'waiting'} class={over === 'waiting' ? 'over' : ''} onClick={() => go({ kind: 'waiting' })} {...zone('waiting', dropWaiting)}><Icon name="waiting" />{x.waiting}<span class="n">{waiting.length || ''}</span></button>}
        {has.week && <button aria-pressed={view.kind === 'week'} onClick={() => go({ kind: 'week' })}><Icon name="week" />{x.week}</button>}
        {has.month && <button aria-pressed={view.kind === 'month'} onClick={() => go({ kind: 'month' })}><Icon name="month" />{x.month}</button>}
        {has.board && <button aria-pressed={view.kind === 'board'} onClick={() => go({ kind: 'board' })}><Icon name="board" />{x.board}</button>}
        {has.table && <button aria-pressed={view.kind === 'table'} onClick={() => go({ kind: 'table' })}><Icon name="table" />{x.table}</button>}
        {has.flows && <button aria-pressed={view.kind === 'flows'} onClick={() => go({ kind: 'flows' })}><Icon name="flows" />{x.flows}</button>}
        {settings.own.map((a) => <button key={`own-${a}`} aria-pressed={view.kind === 'area' && view.name === a} class={over === `a-${a}` ? 'over' : ''} onClick={() => go({ kind: 'area', name: a })} {...zone(`a-${a}`, dropArea(a))}><Icon name="area" />{a}<span class="n">{tasks.filter((t) => isOpen(t) && t.areas.includes(a)).length || ''}</span></button>)}
        <button class="addarea" onClick={() => setDialog({ kind: 'area' })}><Icon name="plus" />{x.newArea}</button>
        {has.projects && <><h2>{x.projects}</h2>
        {[...shownProjects, ...(tasks.some((t) => !t.project && isOpen(t)) ? [undefined] : [])].map((p) => (
          <button key={p ?? ''} aria-pressed={view.kind === 'project' && view.name === p} class={over === `p-${p}` ? 'over' : ''} onClick={() => go({ kind: 'project', name: p })} {...zone(`p-${p}`, dropProject(p))}><span class="dot" style={{ background: color(p) }} />{p ?? x.noProject}</button>
        ))}
        </>}
        <div class="foot">
          {offline && <p class="late" role="alert">{x.readFail}</p>}
          {update.kind === 'newer' && <button class="new" onClick={() => app.openReleases()}>{x.newVersion(update.version)}</button>}
          {(outside.length > 0 || view.kind === 'outside') && <button aria-pressed={view.kind === 'outside'} onClick={() => go({ kind: 'outside' })}><Icon name="outside" />{x.outsideView}<span class="n">{outside.length || ''}</span></button>}
          {store.problems.length > 0 && <button class="warn" onClick={() => setDialog({ kind: 'problems' })}>{x.problems(store.problems.length)}</button>}
          {!has.waiting && waiting.length > 0 && <button onClick={() => go({ kind: 'waiting' })}>{x.hiddenIn(waiting.length, x.waiting)}</button>}
          <button aria-pressed={view.kind === 'trash'} onClick={() => go({ kind: 'trash', done: false })}><Icon name="trash" />{x.trash}</button>
          <button onClick={showCommands}><Icon name="commands" />{x.allCommands}{key('commands') && <kbd class="key" style={{ marginLeft: 'auto' }}>{key('commands')}</kbd>}</button>
          <button onClick={() => setDialog({ kind: 'settings' })}><Icon name="settings" />{x.settings}</button>
        </div>
      </nav>

      <main>
        <header><h1 key={title}>{title}</h1>{view.kind === 'week' && !searching ? (
          <span class="weeknav"><button class="btn" aria-label={x.prevWeek} onClick={() => setWeekStart(addDays(weekStart, -7))}>‹</button><button class="btn" onClick={() => setWeekStart(monday(today))}>{x.thisWeek}</button><button class="btn" aria-label={x.nextWeek} onClick={() => setWeekStart(addDays(weekStart, 7))}>›</button><button class="btn" onClick={() => setDialog({ kind: 'recap' })}>{x.recap}</button></span>
        ) : view.kind === 'month' && !searching ? (
          <span class="weeknav"><button class="btn" aria-label={x.prevMonth} onClick={() => setMonthStart(firstOfMonth(monthStart, -1))}>‹</button><button class="btn" onClick={() => setMonthStart(firstOfMonth(today))}>{x.thisMonth}</button><button class="btn" aria-label={x.nextMonth} onClick={() => setMonthStart(firstOfMonth(monthStart, 1))}>›</button></span>
        ) : view.kind === 'table' && !searching ? (
          <span class="weeknav"><span class="muted count">{x.recapCount(list.length)}</span><span class="seg">{(['open', 'done', 'all'] as const).map((k) => <button key={k} aria-pressed={settings.tableShow === k} onClick={() => setSettings((o) => ({ ...o, tableShow: k }))}>{x.tableShow[k]}</button>)}</span>
            <ColumnPicker x={x} columns={tableColumns} change={(table) => setSettings((o) => ({ ...o, table }))} reset={() => setSettings((o) => ({ ...o, table: [], tableWidths: {} }))} />
            <button class="btn details" aria-pressed={settings.tableDetails} onClick={() => setSettings((o) => ({ ...o, tableDetails: !o.tableDetails }))}><Icon name="details" />{x.detailsButton}</button></span>
        ) : view.kind === 'trash' ? <span class="seg">{[false, true].map((d) => <button key={String(d)} aria-pressed={view.done === d} onClick={() => setView({ kind: 'trash', done: d })}>{d ? x.finished : x.deleted}</button>)}</span>
          : view.kind === 'flows' ? <button class="btn main" onClick={() => newFlow()}>{x.newFlow}</button> : view.kind === 'outside' && outside.length > 0 ? <button class="btn" onClick={markSeen}>{x.allSeen}</button> : view.kind === 'day' && view.day === today && !searching && left.length > 0 && lesson === undefined ? <span class="muted"><button class="link" onClick={() => setDialog({ kind: 'left' })}>{x.leftOverN(left.length)}</button> · {sub}</span> : <span class="muted">{sub}</span>}</header>
        {!searching && !settings.clean && x.about[view.kind] && (settings.read.includes(view.kind)
          ? <button class="link what" onClick={() => setSettings((o) => ({ ...o, read: o.read.filter((v) => v !== view.kind) }))}>{x.whatIs}</button>
          : <div class="about" key={view.kind}><p>{x.about[view.kind]}</p><button class="btn" onClick={() => setSettings((o) => ({ ...o, read: [...o.read, view.kind] }))}>{x.gotIt}</button></div>)}
        <Ringing x={x} lang={settings.lang} tasks={ringing} done={(t) => void toggle(t)} remind={(t, at) => void setReminder(t, at)} />
        {((view.kind === 'day' && view.day === today) || view.kind === 'waiting') && !searching && lesson === undefined && <Chasing x={x} tasks={chasing} today={today} limit={2} copy={(t) => void chase(t)} done={(t) => void toggle(t)} wait={(t) => void keepWaiting(t)} mine={(t) => void act((f) => store.takeBack(t, today, f), placed(t, today))} />}
        {view.kind === 'day' && (
          <div class="days">
            {days.map((d, i) => {
              const all = open.filter((t) => bucketOf(t, today) === d);
              const on = !searching && view.day === d;
              return (
                <button key={d} data-day={d} aria-pressed={on} class={over === `d-${d}` ? 'over' : ''} onClick={() => go({ kind: 'day', day: d })} {...zone(`d-${d}`, dropDay(d))} aria-label={`${bucketName(d)}, ${all.length}`}>
                  <span class="top"><b>{d === today ? x.today : d === 'later' ? x.later : fmt(d, { weekday: 'short', day: 'numeric' })}</b><kbd class="key" title={x.keyOf + (i + 1)} aria-hidden="true">{i + 1}</kbd></span>
                  <span class="bars">{all.slice(0, 6).map((t) => <i key={t.file} style={{ background: on ? 'var(--accent-ink)' : color(t.project) }} />)}</span>
                </button>
              );
            })}
          </div>
        )}
        {view.kind === 'day' && view.day !== 'later' && !searching && lesson === undefined && <Agenda key={agendaDay} x={x} lang={settings.lang} events={events} day={agendaDay} today={today} settings={() => setDialog({ kind: 'settings', open: 'remind' })} />}
        {view.kind !== 'flows' && <Entry x={x} lang={settings.lang} today={today} projects={projects} people={people} areas={settings.own} color={color} draft={draft} setDraft={setDraft} notes={notes} setNotes={setNotes} submit={(r) => void add(r)} inputRef={input} clean={settings.clean} />}
        {view.kind === 'month' && !searching && (
          <div class="month" ref={glide}>
            {monthCells.slice(0, 7).map((c) => <span key={`h-${c.day}`} class="wd" aria-hidden="true">{fmt(c.day, { weekday: 'short' })}</span>)}
            {monthCells.map((c) => (
              <section key={c.day} data-day={c.day} aria-label={fmt(c.day, { weekday: 'long', day: 'numeric', month: 'long' })} class={`mday${over === `m-${c.day}` ? ' over' : ''}${c.day === today ? ' now' : ''}${c.day.slice(0, 7) !== monthStart.slice(0, 7) ? ' dim' : ''}`} {...zone(`m-${c.day}`, dropDay(c.day))}>
                {c.day < today ? <span class="num">{Number(c.day.slice(8))}</span> : <button class="num" aria-label={x.addOn + fmt(c.day)} title={x.addOn + fmt(c.day)} onClick={() => addOn(c.day)}>{Number(c.day.slice(8))}</button>}
                {c.items.map((t) => (
                  <button key={t.file} data-file={t.file} title={t.title} class={`mtask${sel === t ? ' sel' : ''}${dragged === t.file ? ' held' : ''}${isOpen(t) ? '' : ' is-done'}`} aria-current={sel === t} {...(isOpen(t) ? drag({ task: t }) : {})} onClick={() => setSelected(t.file)} onDblClick={() => show(t)}>
                    <span class="dot s" style={{ background: color(t.project) }} /><span class="name">{t.priority === 'high' && <b class="late" aria-label={x.high}>! </b>}{t.title}</span>
                  </button>
                ))}
                {(c.more > 0 || c.folds) && <button class="more" onClick={() => setFullDay(c.folds ? undefined : c.day)}>{c.folds ? x.fewerTasks : x.moreTasks(c.more)}</button>}
              </section>
            ))}
          </div>
        )}
        {view.kind === 'table' && !searching && (
          <TaskTable x={x} lang={settings.lang} today={today} tasks={list} sel={sel} dragged={dragged} color={color} drag={(t) => drag({ task: t })} choose={(t) => setSelected(t.file)} open={openTask}
            check={(t) => <button class={`check s${isOpen(t) ? '' : ' on'}`} aria-label={(isOpen(t) ? x.finish : x.reopen) + t.title} onClick={(e) => { e.stopPropagation(); setSelected(t.file); void toggle(t); }} onDblClick={(e) => e.stopPropagation()}><i><Tick /></i></button>}
            columns={tableColumns} setColumns={(c) => setSettings((o) => ({ ...o, table: c }))} sort={settings.tableSort} setSort={(tableSort) => setSettings((o) => ({ ...o, tableSort }))} widths={settings.tableWidths} setWidths={(tableWidths) => setSettings((o) => ({ ...o, tableWidths }))} />
        )}
        {columns && view.kind !== 'month' && !searching && (
          <div class="week" ref={glide}>
            {view.kind === 'week' && weekCols.map((c) => (
              <section key={c.day} data-day={c.day} class={`wcol${over === `w-${c.day}` ? ' over' : ''}${c.day < today ? ' past' : ''}`} {...zone(`w-${c.day}`, dropDay(c.day))}>
                <h2>{c.day === today ? x.today : fmt(c.day, { weekday: 'short', day: 'numeric' })}<span class={c.items.length >= FULL_DAY ? 'late' : ''}>{c.items.length || ''}{c.items.length >= FULL_DAY ? `, ${x.full}` : ''}</span></h2>
                {c.items.map(card)}
              </section>
            ))}
            {boardCols.map((c) => (
              <section key={c.status} data-status={c.status} class={`wcol${over === `c-${c.status}` ? ' over' : ''}`} {...zone(`c-${c.status}`, (h) => { if (h.step === undefined) toColumn(h.task, c.status); else void extract(h, { status: c.status }); })}>
                <h2>{x.columns[c.status]}<span>{c.items.length || ''}</span></h2>
                {c.items.map(card)}
              </section>            ))}
          </div>
        )}
        {view.kind === 'flows' && (
          <div class="flows">
            {flows.map((f) => (
              <section class="flow" key={f.file ?? `brain/${f.name}`}><div><h2>{f.name}</h2><p class="muted">{f.summary}</p></div><ol>{f.steps.map((t, i) => <li key={i}>{t}</li>)}</ol>
                <div class="flowacts"><button class="btn main" onClick={single(() => startFlow(f))}>{x.startFlow}</button>
                  <button class="btn" onClick={() => newFlow(f, f)}>{x.editFlow}</button><button class="btn danger" onClick={single(() => removeFlow(f))}>{x.removeFlow}</button></div>
              </section>
            ))}
            {!flows.length && <p class="muted">{x.noFlows}</p>}
            {hiddenFlows > 0 && <button class="link" style={{ gridColumn: '1 / -1', justifySelf: 'start' }} onClick={() => setSettings((o) => ({ ...o, hiddenFlows: [] }))}>{x.showFlows(hiddenFlows)}</button>}
          </div>
        )}
        {(searching || (rows && view.kind !== 'flows')) && <div class="list" ref={glide} {...zone('list', dropAt(list.length))}>
          {view.kind === 'trash' && !view.done && !searching && canPurge && (
            <div class="purgebar">{deleted.length > 0 && <button class="btn danger" onClick={() => setDialog({ kind: 'purge', files: deleted })}>{x.purgeAll}</button>}
              <label>{x.purgeAuto}<select class="f" value={purgeDays} onChange={(e) => { const days = Number(e.currentTarget.value); const files = days ? store.expired(addDays(today, -days)) : []; if (files.length) { e.currentTarget.value = String(purgeDays); setDialog({ kind: 'purge', files, days }); } else setSettings({ ...settings, purgeDays: days, purgeFor: folderId }); }}>{PURGE.map((n) => <option key={n} value={n}>{x.purgeAfter(n)}</option>)}</select></label></div>
          )}
          {list.map(row)}
          {view.kind === 'trash' && !view.done && !searching && store.goneFlows.map((f) => (
            <div key={f.file} class="row goneflow"><span class="name">{f.name}</span><span class="muted">{x.flowKind}</span><button class="btn restore" onClick={single(() => void act(() => store.restoreFlow(f), x.reopened))}>{x.restore}</button>{canPurge && <button class="link late" onClick={() => setDialog({ kind: 'purge', files: [f.file!] })}>{x.purge}</button>}</div>
          ))}
          {view.kind === 'day' && view.day === today && list.length > 0 && list.every((t) => t.status === 'done') && (
            <div class="finished" role="status"><svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 30l11 11 21-25" /></svg><b>{x.allDone}</b></div>
          )}
          {!list.length && !(view.kind === 'trash' && !view.done && store.goneFlows.length > 0) && <p class="muted" style={{ margin: '18px 4px' }}>{view.kind === 'trash' || settings.clean ? x.emptyTrash : view.kind === 'outside' ? x.emptyOutside : view.kind === 'review' ? x.emptyReview : view.kind === 'area' ? x.emptyArea : view.kind === 'waiting' ? x.emptyWaiting : view.kind === 'project' ? x.emptyProject : x.emptyDay}</p>}
          {!tasks.length && !store.problems.length && !(store.folder instanceof DemoFolder) && (
            <button class="btn" onClick={async () => { for (const [n, t] of Object.entries(sampleFiles(today, settings.lang))) await store.folder.create(n, t); await store.refresh(); if (around.label) saveMarks(around.label, store.marks()); redraw((v) => v + 1); }}>{x.fill}</button>
          )}
        </div>}
        {!settings.clean && <div class="hints">
          {((view.kind === 'trash' ? [['↑↓', h.choose], [key('go:day'), x.today]] : view.kind === 'review' ? [['↑↓', h.choose], ['1–4', x.decide.join(', ')]] : view.kind === 'flows' ? [[key('go:day'), x.today]] : view.kind === 'board' ? [['↑↓', h.choose], ['1–4', h.column], [key('prio'), h.prio], ['↵', h.open], [key('new'), h.new]] : view.kind === 'month' ? [['↑↓', h.choose], [key('done'), h.done], ['↵', h.open], [key('prio'), h.prio], [key('new'), h.new]] : view.kind === 'table' ? [['↑↓', h.choose], [key('done'), h.done], ['1–5', h.day], [key('prio'), h.prio], [key('wait'), h.wait], [key('new'), h.new]] : view.kind === 'week' ? [['↑↓', h.choose], [key('done'), h.done], ['↵', h.open], [`1–${weekCols.length}`, h.day], [key('new'), h.new]]
            : [['↑↓', h.choose], [key('done'), h.done], ['→', h.steps], ['1–5', h.day], [key('prio'), h.prio], [key('wait'), h.wait], [key('nest'), h.nest], [key('new'), h.new]]) as [string, string][]).filter(([k]) => k).map(([k, n]) => <span key={k}><kbd>{k}</kbd> {n}</span>)}
          <span>{key('commands') && <kbd>{key('commands')}</kbd>} <button onClick={showCommands}>{x.allCommands}</button></span>
        </div>}
      </main>

      {(searching || (!columns && view.kind !== 'flows' && (view.kind !== 'table' || settings.tableDetails))) && <aside class={lesson === undefined ? '' : 'room'} aria-label={x.details} onFocusIn={(e) => { panelBusy.current = isField(e.target); }} onFocusOut={() => { panelBusy.current = false; redraw((v) => v + 1); }}>
        {offer && (
          <section class="tips" aria-label={x.offers[offer][0]}>
            <div class="tip offer"><b>{x.offers[offer][0]}</b><p>{x.offers[offer][1]}</p><button class="btn main" onClick={single(() => void takeOffer(offer))}>{x.offerYes}</button><button class="plain" onClick={single(() => answered(offer))}>{x.offerNo}</button><small>{x.offerNote}</small></div>
          </section>
        )}
        {tips.length > 0 && view.kind !== 'review' && view.kind !== 'trash' && lesson === undefined && (
          <section class="tips" aria-label={x.suggestions}><h2>{x.suggestions}</h2>
            {tips.map((s) => { const [name, why, button] = tipText(s); return <div class="tip" key={s.id}><b>{name}</b><p>{why}</p><button class="btn main" onClick={single(() => runTip(s))}>{button}</button><button class="plain" onClick={single(() => decline(s))}>{x.nope}</button></div>; })}
          </section>
        )}
        {!sel ? <p class="muted">{x.none}</p> : (
          <Details key={sel.file} t={sel} x={x} projects={projects} who={who}
            rename={(v) => act((f) => store.rename(sel, v, f), x.changed)} setDue={(d) => act((f) => store.setDue(sel, d, f), x.changed)}
            setDay={(d) => act((f) => store.schedule(sel, d, f), placed(sel, d ?? 'later'))} setProject={(p) => act((f) => store.setProject(sel, p, f), x.project)}
            setPriority={(p) => act((f) => store.setPriority(sel, p, f), x.changed, false, used('prio'))} setWho={(w) => act((f) => store.wait(sel, w, f), x.changed)}
            setNotes={(n) => act((f) => store.setNotes(sel, n, f), x.changed)} copy={() => copyFollowUp(sel)} wait={() => void wait(sel)} mine={() => act((f) => store.takeBack(sel, today, f), placed(sel, today))} purge={canPurge && sel.status === 'cancelled' ? () => setDialog({ kind: 'purge', files: [sel.file] }) : undefined} areas={settings.own} setArea={(a, y) => void setArea(sel, a, y)} remind={(at) => void setReminder(sel, at)} lang={settings.lang} today={today} repeat={(rule) => act((f) => store.setRecurrence(sel, rule, f), x.changed)} asFlow={() => newFlow({ name: sel.title, summary: '', steps: sel.steps.map((y) => stepLabel(y.text).label) })} discard={() => act((f) => store.discard(sel, f), x.discarded)} />
        )}
      </aside>}

      {toast && <div class="toast" role="status"><p>{toast.text}</p>{toast.key && <span class="tipkey">{x.faster}<kbd class="key">{toast.key}</kbd></span>}{toast.undo && <button onClick={toast.back ?? undo}>{x.undo}</button>}</div>}

      {lesson !== undefined && !dialog && <Coach x={x} own={settings.keys} step={lesson} stop={() => { setLesson(undefined); setSettings((s) => ({ ...s, practised: true })); back?.(); }} />}

      {dialog?.kind === 'left' && <Modal label={x.leftOver} onClose={() => setDialog(undefined)}><LeftOvers x={x} tasks={left} fmt={fmt} decide={decideLeft} close={() => setDialog(undefined)} /></Modal>}
      {dialog?.kind === 'recap' && <Modal label={x.recap} onClose={() => setDialog(undefined)}><Recap x={x} lang={settings.lang} tasks={tasks} start={view.kind === 'week' && weekStart < today ? weekStart : monday(today)} today={today} copied={() => { setDialog(undefined); setToast({ text: x.copied, undo: false }); }} close={() => setDialog(undefined)} /></Modal>}
      {dialog?.kind === 'purge' && (
        <Modal label={x.purge} onClose={() => setDialog(undefined)}>
          <h2>{x.purgeAsk(dialog.files.length)}</h2><p>{dialog.days ? `${x.purgeNow(dialog.files.length, dialog.days)} ` : ''}{x.purgeText}</p>
          <div class="acts"><button class="btn danger" onClick={() => { const { files, days } = dialog; setDialog(undefined); if (days) setSettings((o) => ({ ...o, purgeDays: days, purgeFor: folderId })); void purge(files, false, days ? addDays(today, -days) : undefined); }}>{x.purge}</button><button class="btn" onClick={() => setDialog(undefined)}>{x.cancel}</button></div>
        </Modal>
      )}
      {dialog?.kind === 'area' && (
        <Modal label={x.newArea} onClose={() => setDialog(undefined)}>
          <AreaForm x={x} taken={[...settings.own, ...projects]} close={() => setDialog(undefined)} save={(name) => { setDialog(undefined); setSettings((o) => ({ ...o, own: [...o.own, name] })); go({ kind: 'area', name }); }} />
        </Modal>
      )}
      {dialog?.kind === 'flow' && (
        <Modal label={dialog.flow ? dialog.flow.name : x.newFlow} onClose={() => setDialog(undefined)}>
          <FlowForm x={x} start={dialog.start} change={!!dialog.flow} close={() => setDialog(undefined)}
            save={(f) => { const old = dialog.flow; setDialog(undefined); go({ kind: 'flows' }); void saveFlow(f, old); }} />
        </Modal>
      )}
      {dialog?.kind === 'commands' && <Modal label={x.allCommands} onClose={() => setDialog(undefined)}><h2>{x.allCommands}</h2><Commands x={x} list={commands} own={settings.keys} setOwn={(keys) => setSettings((o) => ({ ...o, keys }))} close={() => setDialog(undefined)} /></Modal>}
      {dialog?.kind === 'conflict' && (
        <Modal label={x.conflictTitle} onClose={() => setDialog(undefined)}>
          <h2>{x.conflictTitle}</h2><p>{x.conflictText}</p>
          <div class="ver">
            <button onClick={() => { setDialog(undefined); dialog.force(); }}><b>{x.mine}</b>{dialog.error.mine || x.empty}</button>
            <button onClick={() => setDialog(undefined)}><b>{x.theirs}</b>{dialog.error.theirs || x.empty}</button>
          </div>
        </Modal>
      )}
      {dialog?.kind === 'nest' && (
        <Modal label={x.nestTitle} onClose={() => setDialog(undefined)}>
          <h2>{x.nestTitle}</h2><p>{x.nestText(dialog.task.title, dialog.target.title)}</p>
          <div class="acts"><button class="btn main" onClick={() => nest(dialog.task, dialog.target, true)}>{x.nestYes}</button><button class="btn" onClick={() => setDialog(undefined)}>{x.no}</button></div>
        </Modal>
      )}
      {dialog?.kind === 'problems' && (
        <Modal label={x.problems(store.problems.length)} onClose={() => setDialog(undefined)}>
          <h2>{x.problems(store.problems.length)}</h2><p>{x.problemsText}</p>
          <ul class="problems">{store.problems.map((p) => <li key={p.file}><b>{x.reasons[p.reason]}</b><br />{p.file}</li>)}</ul>
          <div class="acts"><button class="btn" onClick={() => setDialog(undefined)}>{x.close}</button></div>
        </Modal>
      )}
      {dialog?.kind === 'settings' && (
        <Modal label={x.settings} onClose={() => setDialog(undefined)}>
          <h2>{x.settings}</h2>
          <div class="set groups">
            <details name="settings" class="group" open={(dialog.open ?? 'look') === 'look'}><summary>{x.groups.look}</summary><div class="set">
            <label>{x.look}<select class="f" value={settings.look} onChange={(e) => setSettings({ ...settings, look: e.currentTarget.value as Settings['look'] })}><option value="system">{x.system}</option><option value="light">{x.light}</option><option value="dark">{x.dark}</option></select></label>
            <label>{x.language}<select class="f" value={settings.lang} onChange={(e) => setSettings({ ...settings, lang: e.currentTarget.value as Lang })}><option value="de">Deutsch</option><option value="en">English</option></select></label>
            <label class="switch"><input type="checkbox" checked={settings.animations} onChange={(e) => setSettings({ ...settings, animations: e.currentTarget.checked })} />{x.animations}</label>
            <label class="switch"><input type="checkbox" checked={settings.clean} onChange={(e) => setSettings({ ...settings, clean: e.currentTarget.checked })} /><span>{x.clean}<small>{x.cleanText}</small></span></label>
            {native && <label>{x.quickLook}<select class="f" value={settings.quick} onChange={(e) => setSettings({ ...settings, quick: e.currentTarget.value as Settings['quick'] })}>{(['day', 'slim', 'input'] as const).map((k) => <option key={k} value={k}>{x.quickLooks[k]}</option>)}</select></label>}
            <label class="switch"><input type="checkbox" checked={settings.keyTips} onChange={(e) => setSettings({ ...settings, keyTips: e.currentTarget.checked })} />{x.keyTips}</label>
            <div class="color"><input type="color" aria-label={x.accent} value={settings.accent ?? defaultAccent(dark)} onChange={(e) => setSettings({ ...settings, accent: e.currentTarget.value })} />{x.accent}{settings.accent && <button class="btn" onClick={() => setSettings({ ...settings, accent: undefined })}>{x.reset}</button>}</div>
            {shownProjects.length > 0 && <div><p class="small">{x.projectColors}</p>{shownProjects.map((p) => <div class="color" key={p}><input type="color" aria-label={p} value={rawProjectColor(p, settings.colors, projects)} onChange={(e) => setSettings({ ...settings, colors: { ...settings.colors, [p]: e.currentTarget.value } })} />{p}</div>)}</div>}
            </div></details>
            <details name="settings" class="group" open={(dialog.open ?? 'look') === 'areas'}><summary>{x.groups.areas}</summary><div class="set">
            <label>{x.scope}<select class="f" value={settings.scope} onChange={(e) => { setSettings({ ...settings, scope: e.currentTarget.value as Settings['scope'], areas: {} }); go({ kind: 'day', day: today }); }}>{(['simple', 'standard', 'all'] as const).map((k) => <option key={k} value={k}>{x.scopes[k]}</option>)}</select></label>
            <div class="card"><b>{x.areas}</b><p>{x.areasText}</p>
              {AREAS.map((a) => (
                <div class="area" key={a}><input type="checkbox" aria-label={base[a]} checked={has[a]} onChange={(e) => { setSettings({ ...settings, areas: { ...settings.areas, [a]: e.currentTarget.checked } }); if (!e.currentTarget.checked && view.kind !== 'day') go({ kind: 'day', day: today }); }} />
                  <input class="f" aria-label={base[a]} placeholder={base[a]} maxLength={24} value={settings.names[a] ?? ''} onInput={(e) => setSettings({ ...settings, names: { ...settings.names, [a]: e.currentTarget.value } })} /></div>
              ))}
              {settings.own.map((a) => <div class="area" key={`own-${a}`}><b>{a}</b><button class="btn" onClick={() => { setSettings({ ...settings, own: settings.own.filter((o) => o !== a) }); if (view.kind === 'area') go({ kind: 'day', day: today }); }}>{x.removeArea}</button></div>)}
              {settings.own.length > 0 && <p>{x.removeAreaNote}</p>}
              <div class="acts" style={{ marginTop: '10px' }}><button class="btn" onClick={() => setDialog({ kind: 'area' })}>+ {x.newArea}</button></div>
            </div>
            </div></details>
            <details name="settings" class="group" open={(dialog.open ?? 'look') === 'remind'}><summary>{x.groups.remind}</summary><div class="set">
            <label class="switch"><input type="checkbox" checked={settings.tips} onChange={(e) => setSettings({ ...settings, tips: e.currentTarget.checked })} />{x.tipsOn}</label>
            <label class="switch"><input type="checkbox" checked={settings.morning} onChange={(e) => setSettings({ ...settings, morning: e.currentTarget.checked })} />{x.morning}</label>
            <label>{x.chaseAfter}<select class="f" value={settings.followUp} onChange={(e) => setSettings({ ...settings, followUp: Number(e.currentTarget.value) })}>{[...new Set([0, 1, 2, 3, 5, 7, 14, settings.followUp])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{x.chaseDays(n)}</option>)}</select></label>
            {native && <Program part="remind" x={x} settings={settings} setSettings={setSettings} update={update} checkUpdate={() => void checkUpdate()} />}
            </div></details>
            <details name="settings" class="group" open={(dialog.open ?? 'look') === 'program'}><summary>{x.groups.program}</summary><div class="set">
            {native && <Program part="program" editKeys={() => setDialog({ kind: 'commands' })} x={x} settings={settings} setSettings={setSettings} update={update} checkUpdate={() => void checkUpdate()} />}
            <div><p class="small">{x.folder}</p><div class="color">{label ?? x.demoFolder}<button class="btn" onClick={leave}>{x.otherFolder}</button></div>
              {native && <div class="acts" style={{ marginTop: '6px' }}>{!(store.folder instanceof DemoFolder) && <button class="btn" onClick={() => app.reveal()}>{mac ? x.reveal : x.revealWin}</button>}<button class="btn" title={x.sampleNote} onClick={() => { setDialog(undefined); samples(); }}>{x.openSamples}</button></div>}</div>
            </div></details>
            {native && <details name="settings" class="group" open={(dialog.open ?? 'look') === 'others'}><summary>{x.groups.others}</summary><div class="set">
            {native && <Program part="others" x={x} settings={settings} setSettings={setSettings} update={update} checkUpdate={() => void checkUpdate()} />}
            </div></details>}
            {native && <details name="settings" class="group" open={(dialog.open ?? 'look') === 'care'}><summary>{x.groups.care}</summary><div class="set">
            {native && <Program part="care" x={x} settings={settings} setSettings={setSettings} update={update} checkUpdate={() => void checkUpdate()} />}
            </div></details>}
          </div>
          <div class="acts"><button class="btn main" onClick={() => setDialog(undefined)}>{x.close}</button><button class="btn" onClick={() => { setDialog(undefined); practise(); }}>{x.practice}</button>{native && <button class="btn" onClick={() => { setDialog(undefined); restart(); }}>{x.setupAgain}</button>}</div>
        </Modal>
      )}
    </div>
  );
}

/** Saves when the field is left, always for the task and value it was opened with. */
function Field({ as: Tag = 'input', value, save, inputRef, ...rest }: { as?: 'input' | 'textarea'; value: string; save: (v: string) => void; inputRef?: { current: HTMLInputElement | null }; type?: 'date' | 'datetime-local'; placeholder?: string; required?: boolean }) {
  const el = useRef<HTMLInputElement | null>(null);
  const start = useRef({ value, save });
  useEffect(() => { if (el.current && document.activeElement !== el.current) el.current.value = value; }, [value]);
  const common = {
    class: value ? 'f' : 'f blank', defaultValue: value, ...rest,
    onFocus: () => { start.current = { value: el.current!.value, save }; },
    onBlur: () => {
      const v = el.current!.value.trim();
      if (el.current!.validity.badInput || (rest.required && !v) || v === start.current.value.trim()) el.current!.value = value;
      else start.current.save(v);
    },
  };
  const set = (n: unknown) => { el.current = n as HTMLInputElement | null; if (inputRef) inputRef.current = el.current; };
  return Tag === 'input'
    ? <input {...(common as object)} ref={set} onKeyDown={(e: TargetedKeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && !e.isComposing) e.currentTarget.blur(); }} />
    : <textarea {...(common as object)} ref={set} />;
}

function Details({ t, x, lang, today, projects, areas, who, ...on }: {
  t: Task; x: (typeof texts)['de']; lang: Lang; today: Day; repeat(rule: string | undefined): void; projects: string[]; areas: string[]; who: { current: HTMLInputElement | null };
  rename(v: string): void; setDue(d: Day | undefined): void; setDay(d: Day | undefined): void; setProject(p: string | undefined): void;
  setPriority(p: string): void; setWho(w: string): void; setNotes(n: string): void; setArea(a: string, yes: boolean): void; purge?: () => void; remind(at: Moment | undefined): void; discard(): void; copy(): void; wait(): void; mine(): void; asFlow(): void;
}) {
  const [withDue, setWithDue] = useState(false);
  const [ownTime, setOwnTime] = useState(false);
  const rule = t.recurrence && plainRule(t.recurrence);
  const rules = commonRules(t.scheduled ?? t.due ?? today);
  const links = findLinks([t.title, ...t.steps.map((s) => s.text), t.notes, t.source ?? ''].join('\n'));
  const date = (label: string, value: Day | undefined, save: (d: Day | undefined) => void) => <label>{label}<Field type="date" value={value ?? ''} save={(v) => save(v || undefined)} /></label>;
  return (
    <>
      <label>{x.title}<Field required value={t.title} save={on.rename} /></label>
      {t.status === 'waiting' && <label>{x.who}<Field inputRef={who} value={t.waitingFor ?? ''} placeholder={x.personOpen} save={on.setWho} /></label>}
      {t.status === 'waiting' && <button class="btn" onClick={on.copy}>{x.copyFollowUp}</button>}
      <div class="two">{date(t.status === 'waiting' ? x.followUp : x.day, t.scheduled, on.setDay)}{t.due || withDue ? date(x.due, t.due, on.setDue) : <button class="link addline" onClick={() => setWithDue(true)}>{x.addDue}</button>}</div>
      {isOpen(t) && <ReminderField x={x} value={t.remindAt} own={ownTime} setOwn={setOwnTime} remind={on.remind} field={<Field type="datetime-local" value={t.remindAt ?? ''} save={(v) => on.remind(v ? v.slice(0, 16) : undefined)} />} />}
      {isOpen(t) && <label>{x.repeat}<select class="f" value={rule ?? ''} onChange={(e) => on.repeat(e.currentTarget.value || undefined)}><option value="">{x.never}</option>{(rule && !rules.includes(rule) ? [rule, ...rules] : rules).map((o) => <option key={o} value={o}>{describeRule(o, lang) ?? `${x.ownRule}: ${o}`}</option>)}</select></label>}
      <div class="two">
        <label>{x.oneProject}<select class="f" value={t.project ?? ''} onChange={(e) => on.setProject(e.currentTarget.value || undefined)}><option value="">{x.noProject}</option>{projects.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
        <label>{x.prio}<select class="f" value={t.priority} onChange={(e) => on.setPriority(e.currentTarget.value)}><option value="low">{x.low}</option><option value="normal">{x.normal}</option><option value="high">{x.high}</option></select></label>
      </div>
      {areas.length > 0 && <div class="small">{x.inAreas}<div class="areapick">{areas.map((a) => <button key={a} aria-pressed={t.areas.includes(a)} onClick={() => on.setArea(a, !t.areas.includes(a))}>{a}{t.areas.includes(a) ? ' ✓' : ''}</button>)}</div></div>}
      <label>{x.notes}<Field as="textarea" value={t.notes} save={on.setNotes} /></label>
      {links.length > 0 && <div class="small">{x.links}<div class="links">{links.slice(0, 12).map((l) => <button key={l.url} class="link" title={l.url} aria-label={x.openLink + l.label} onClick={() => openLink(l.url)}>{l.label} ↗</button>)}</div></div>}
      {t.source && <p class="small">{x.source}: {t.source.replace(/^\[\[|\]\]$/g, '')}</p>}
      <p class="small">{x.file}: {t.file}</p>
      {on.purge && <div class="detailacts"><button class="btn danger" onClick={on.purge}>{x.purge}</button></div>}
      {isOpen(t) && (
        <div class="detailacts">
          {t.status === 'waiting' ? <button class="btn" onClick={on.mine}>{x.mineButton}</button> : <button class="btn" onClick={on.wait}>{x.waitButton}</button>}
          {t.steps.length > 1 && <button class="btn" onClick={on.asFlow}>{x.asFlow}</button>}
          <button class="btn danger" onClick={on.discard}>{x.discard}</button>
        </div>
      )}
    </>
  );
}

// The small window shows only its card.
if (native && location.hash === '#quick') document.documentElement.classList.add('see-through');
const start = () => render(native && location.hash === '#quick' ? <Quick /> : <App />, document.getElementById('app')!);
/** The file of the app is what counts; the browser storage only makes it quick to read. */
const prepare = async () => {
  if (location.hash === '#quick') return;
  const kept = await app.keptSettings();
  if (kept && restoreSettings(kept)) return;
  saveSettings(hasSettings() ? loadSettings() : { ...loadSettings(), lang: await app.language() });
};
if (native) prepare().then(start, start);
else start();

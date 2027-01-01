import { createContext } from 'preact';
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Surroundings } from '../../core/brain-folder';
import { type Day, addDays, firstOfMonth, isWeekend, moment, monday, stripDays } from '../../core/dates';
import { newFromEntry, parseQuickEntry, withDate } from '../../core/quick-entry';
import type { TaskStore } from '../../core/store';
import { isChasing, isLeftOver, suggest } from '../../core/suggest';
import { type Bucket, type Task, compareTasks, hasLabel, isOpen, isRinging, linkName } from '../../core/task';
import { focusSoon, isField } from '../dom';
import { DemoFolder } from '../folders';
import { WEEKDAY, formatDay } from '../format';
import { useRedraw, useShell } from '../hooks';
import { type Texts, texts } from '../i18n';
import { type Skill, keyFor, keyText, skillKey } from '../keys';
import { useEvents } from '../parts/agenda';
import { LESSON } from '../parts/coach';
import { type Draft, EMPTY, type EntryResult } from '../parts/entry';
import { AREAS, type Area, type Settings, shows } from '../settings';
import { labelColor, shownColor } from '../theme';
import { useAutoPurge, useMorning, useNotifications, useOutside, useRefresh, useSafeQuit, useUpdates } from './background';
import type { Dialog } from './dialogs';
import { taskActions } from './task-actions';
import { useActions, useOnce } from './use-actions';
import { useDrag } from './use-drag';
import { ACCEPT, type Offer, useOffer } from './use-offer';
import { type Scene, type View, homeOf, isActive, listing, searchText } from './views';

export type Change = (patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) => void;
/** What the window around the tasks can do. */
export interface Session { leave: () => void; practise: () => void; /** set while the real folder waits behind the samples */ back?: () => void; restart: () => void; samples: () => void }
export interface DeskProps { store: TaskStore; settings: Settings; change: Change; dark: boolean; session: Session }

const byName = (a: string, b: string) => a.localeCompare(b);
const unique = <T,>(items: T[]) => [...new Set(items)];
/** How often a key is shown before it counts as known. */
const ENOUGH = 3;

/** The user's own names for areas count everywhere. */
function useTexts(settings: Settings): Texts {
  return useMemo(() => {
    const base = texts[settings.lang];
    const names = Object.fromEntries(Object.entries(settings.names).filter(([, name]) => name?.trim())) as Partial<Record<Area, string>>;
    const waiting = names.waiting ?? base.waiting;
    return { ...base, ...names, waitingDone: base.movedTo + waiting, columns: { ...base.columns, waiting } };
  }, [settings.lang, settings.names]);
}

/** Counts how often each skill was used and moves the practice lesson on. */
function useLearning({ settings, change }: DeskProps, demo: boolean, byKey: { current: boolean }) {
  const [lesson, setLesson] = useState(demo && !settings.practised ? 0 : undefined);
  const learned = (skill: Skill): string | undefined => {
    if (lesson !== undefined && LESSON[lesson] === skill) setLesson(lesson + 1);
    const times = settings.known[skill] ?? 0;
    if (times >= ENOUGH) return undefined;
    const withKey = byKey.current;
    change((s) => ({ known: { ...s.known, [skill]: withKey ? ENOUGH : times + 1 } }));
    return !withKey && settings.keyTips && !settings.clean && lesson === undefined ? skillKey(settings.keys, skill) || undefined : undefined;
  };
  return { lesson, learned, endLesson: () => setLesson(undefined) };
}

/** Everything the large window knows and can do. Its parts get it with `useDesk`. */
export function useDeskState(props: DeskProps) {
  const { store, settings, change, dark, session } = props;
  const { lang } = settings;
  const { tasks, today } = store;
  const folder = store.folder as Surroundings;
  const demo = folder instanceof DemoFolder;
  const x = useTexts(settings);
  const redraw = useRedraw();
  const fmt = (d: Day, options?: Intl.DateTimeFormatOptions) => formatDay(d, lang, options);
  const bucketName = (b: Bucket) => (b === today ? x.today : b === 'later' ? x.later : fmt(b, WEEKDAY));
  const has = Object.fromEntries(AREAS.map((a) => [a, shows(settings, a)])) as Record<Area, boolean>;

  // ---------- what is open ----------
  const [view, setView] = useState<View>({ kind: 'day', day: today });
  const [weekStart, setWeekStart] = useState(() => monday(isWeekend(today) ? addDays(today, 2) : today));
  const [month, setMonth] = useState(() => firstOfMonth(today));
  /** the day of the month that shows all of its tasks */
  const [unfolded, setUnfolded] = useState<Day>();
  const [dialog, setDialog] = useState<Dialog>();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [selected, select] = useState<string>();
  /** the task that shows its steps */
  const [opened, openSteps] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const who = useRef<HTMLInputElement>(null);
  /** someone is typing in the details */
  const editing = useRef(false);
  const go = (v: View) => { setView(v); setDraft(EMPTY); };
  // After midnight the view moves on with the day.
  useEffect(() => setView({ kind: 'day', day: today }), [today]);

  const byKey = useRef(false);
  const { lesson, learned, endLesson } = useLearning(props, demo, byKey);
  const actions = useActions({ store, x, redraw, learned, ask: (error, force) => setDialog({ kind: 'conflict', error, force }) });
  const { act, undo, say } = actions;

  // ---------- what there is ----------
  const projects = useMemo(() => unique([...folder.projects, ...settings.labels, ...tasks.flatMap((t) => t.projects.map(linkName))]).sort(byName), [tasks, settings.labels]);
  const inUse = (label: string) => tasks.some((t) => hasLabel(t, label) && isOpen(t));
  /** the labels of the sidebar: with an open task, or made by the user */
  const usedProjects = useMemo(() => projects.filter((p) => settings.labels.includes(p) || inUse(p)), [projects, tasks]);
  const people = useMemo(() => unique(tasks.flatMap((t) => t.waitingFor ?? [])).sort(byName), [tasks]);
  const flows = [...store.flows, ...folder.flows.filter((f) => !settings.hiddenFlows.includes(f.name))];
  const hiddenFlows = folder.flows.filter((f) => settings.hiddenFlows.includes(f.name)).length;
  const [outside, markSeen] = useOutside(store, folder.label);
  const decided = (t: Task) => !(has.review && t.needsReview);
  const active = tasks.filter((t) => isActive(t) && decided(t));
  const waiting = tasks.filter((t) => t.status === 'waiting' && decided(t));
  const review = tasks.filter((t) => t.needsReview && isOpen(t));
  const left = tasks.filter((t) => isLeftOver(t, today)).sort(compareTasks);
  const ringing = tasks.filter((t) => isRinging(t, moment(new Date()))).sort((a, b) => a.remindAt!.localeCompare(b.remindAt!));
  const chasing = tasks.filter((t) => isChasing(t, today, settings.followUp)).sort((a, b) => (a.waitingSince ?? '').localeCompare(b.waitingSince ?? ''));
  const deleted = [...tasks.filter((t) => t.status === 'cancelled').map((t) => t.file), ...store.goneFlows.map((f) => f.file!)];

  // ---------- what is on screen ----------
  const scene: Scene = { tasks, today, inbox: has.review, outside, weekStart, month, unfolded, table: { sort: settings.tableSort, lang } };
  const shown = listing(view, scene, searchText(view, draft.text, { projects, people, areas: settings.own, today }));
  const { list, rows } = shown;
  // While someone is typing in the details they must not switch to another task.
  const sel = (editing.current ? tasks.find((t) => t.file === selected) : undefined) ?? list.find((t) => t.file === selected) ?? list[0];
  useEffect(() => { if (sel && sel.file !== selected) select(sel.file); }, [sel?.file]);
  const above = sel && rows && view.kind !== 'review' ? list[list.indexOf(sel) - 1] : undefined;

  // ---------- the columns at the sides ----------
  const inTable = shown.layout === 'table';
  /** What is being typed there is saved when the field loses the focus, so that comes first. */
  const fold = (patch: (s: Settings) => Partial<Settings>) => { (document.activeElement as HTMLElement | null)?.blur(); change(patch); };
  const toggleSidebar = () => fold((s) => ({ sideLeft: !s.sideLeft }));
  /** The table remembers on its own whether the details are open. */
  const panel = {
    fits: rows || inTable,
    open: inTable ? settings.tableDetails : rows && settings.sideRight,
    toggle: () => fold((s) => (inTable ? { tableDetails: !s.tableDetails } : { sideRight: !s.sideRight })),
    /** for everything that continues in the details */
    show: () => change(inTable ? { sideRight: true, tableDetails: true } : { sideRight: true }),
  };

  const drag = useDrag();
  const once = useOnce();
  const env = { store, x, lang, today, settings, change, act, undo, say, dismiss: actions.dismiss, once, fmt, bucketName, view, go, select, openSteps, listing: shown, setDialog, who, input, showPanel: panel.show };
  const doing = taskActions(env);

  /** A new task belongs to the list on screen, unless the sentence says otherwise. */
  const add = async (r: EntryResult) => {
    const typed = draft;
    const task = newFromEntry(
      { ...r, project: r.project ?? (view.kind === 'project' ? view.name : undefined), needsReview: r.needsReview || view.kind === 'review' },
      view.kind === 'day' && view.day !== 'later' ? view.day : undefined);
    if (view.kind === 'waiting' && !task.needsReview) task.status = 'waiting';
    if (view.kind === 'area') task.areas = unique([...(task.areas ?? []), view.name]);
    // Cleared at once: a second Enter must not add it twice, and what is typed next stays.
    setDraft(EMPTY);
    const file = await act(() => store.create(task), x.created, 'new');
    if (!file) { setDraft((d) => (d.text ? d : typed)); return; }
    if (!editing.current) select(file);
    const t = store.tasks.find((other) => other.file === file);
    if (!t) return;
    if (t.needsReview && has.review) setView({ kind: 'review' });
    else if (t.status === 'waiting') {
      setView({ kind: 'waiting' });
      if (!t.waitingFor) { panel.show(); focusSoon(() => who.current, 60); }
    } else if (['day', 'review', 'done', 'trash'].includes(view.kind)) setView(homeOf(t, today));
  };

  /** Keeps a label in the sidebar. The others hold on to their colours, which depend on their places until then. */
  const addLabel = (name: string, color: string) => change((s) => ({
    labels: unique([...s.labels, name]),
    colors: { ...Object.fromEntries(projects.map((p) => [p, labelColor(p, s.colors, projects)])), [name]: color },
  }));

  /** Starts a new task for a day of the month. */
  const addOn = (day: Day) => {
    setDraft({ text: `${withDate('', parseQuickEntry('', projects, today), 'scheduled', day, lang)} `, notes: '' });
    focusSoon(() => input.current, 0);
  };

  // ---------- without a click ----------
  const background = { store, x, lang, settings, redraw };
  const offline = useRefresh(background, say);
  const [update, checkUpdate] = useUpdates(settings.autoUpdate);
  useNotifications(background);
  useSafeQuit(store, actions.failures);
  useMorning(today, () => !dialog && lesson === undefined && !demo, () => { if (settings.morning && left.length) setDialog({ kind: 'left' }); });
  const showUpdates = () => { setDialog({ kind: 'settings', open: 'care' }); void checkUpdate(); };
  useShell('open-settings', () => setDialog({ kind: 'settings' }));
  useShell('check-update', showUpdates);
  // The Mac menu owns ⌘Z: in a field it undoes typing, elsewhere the last change.
  useShell('undo', () => {
    if (!document.hasFocus()) return;
    if (isField(document.activeElement)) document.execCommand('undo');
    else if (!dialog) void undo();
  });

  const folderId = folder.id ?? '';
  const purge = {
    able: !!folder.remove,
    /** chosen for one folder, so another one is never emptied by surprise */
    days: settings.purgeFor === folderId ? settings.purgeDays : 0,
    setDays: (days: number) => change({ purgeDays: days, purgeFor: folderId }),
    run: async (files: string[], until?: Day, quiet = false) => {
      const { gone, left: kept } = await store.purge(files, until).catch(() => ({ gone: 0, left: 1 }));
      redraw();
      if (kept && !quiet) say(x.purgeFail);
      else if (gone || !quiet) say(x.purged(gone));
    },
  };
  useAutoPurge(background, purge.days, (files, until) => purge.run(files, until, true));

  const agendaDay = view.kind === 'day' && view.day !== 'later' ? view.day : undefined;
  const events = useEvents(settings, agendaDay);
  const [offer, closeOffer] = useOffer(settings.tips && !settings.clean && settings.setup && lesson === undefined && view.kind === 'day' && !demo, today, settings);
  const answerOffer = (o: Offer, patch: Partial<Settings> = {}) => { change((s) => ({ ...patch, offered: unique([...s.offered, o]) })); closeOffer(); };
  const takeOffer = async (o: Offer) => {
    try { const patch = await ACCEPT[o](); say(x.offerOn); answerOffer(o, patch); }
    catch { say(x.offerFail); answerOffer(o); }
  };
  const tips = settings.scope !== 'simple' && settings.tips
    ? suggest(tasks, today, new Set(settings.declined), { flows: has.flows ? flows : [], activeProjects: folder.activeProjects }).filter((s) => s.rule !== 'follow-up')
    : [];

  return {
    x, lang, settings, change, dark, session, store, folder, folderName: folder.label, demo, redraw, has, today, fmt, bucketName,
    /** the tiles of the day view, with the keys 1 to 5 */
    days: [...stripDays(today), 'later'] as Bucket[],
    color: (label?: string) => shownColor(label, settings.colors, projects, dark),
    /** the key of a command as it is shown, empty if it has none */
    key: (id: string) => keyText(keyFor(settings.keys, id)),
    view, setView, go, weekStart, setWeekStart, month, setMonth, setUnfolded, dialog, setDialog, draft, setDraft, input, who, editing,
    ...shown, sel, select, selected, opened, openSteps, above,
    tasks, active, waiting, review, left, ringing, chasing, deleted, outside, markSeen, projects, usedProjects, inUse, people, flows, hiddenFlows,
    act, undo, say, toast: actions.toast, dismiss: actions.dismiss, once, add, addOn, addLabel, do: doing, drag, purge, panel, toggleSidebar,
    lesson, learned, endLesson, byKey, offline, update, checkUpdate, showUpdates,
    showCommands: () => { learned('commands'); setDialog({ kind: 'commands' }); },
    agendaDay, events, offer, answerOffer, takeOffer, tips,
  };
}
export type Desk = ReturnType<typeof useDeskState>;

export const DeskContext = createContext<Desk | undefined>(undefined);
export const useDesk = (): Desk => useContext(DeskContext)!;

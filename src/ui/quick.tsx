import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { BrainFolder } from '../core/brain-folder';
import { type Day, type Moment, localDay, moment } from '../core/dates';
import { fromText, newFromEntry } from '../core/quick-entry';
import { TaskStore } from '../core/store';
import { isChasing, workdayIn } from '../core/suggest';
import { type Task, bucketOf, compareTasks, isLate, isOpen, isRinging } from '../core/task';
import { copyText } from './dom';
import { LONG, formatDay, formatMoment } from './format';
import { useAfter, useRedraw, useShell, useWindow } from './hooks';
import { type Texts, texts } from './i18n';
import { Down, Tick } from './icons';
import { openFolder, shell } from './native';
import { Agenda, useEvents } from './parts/agenda';
import { CheckMark, Dot } from './parts/basics';
import { type Draft, EMPTY, Entry, type EntryResult } from './parts/entry';
import { BellAt, Ringing } from './parts/reminders';
import { Chasing } from './parts/rounds';
import { loadMarks, loadSettings, saveMarks } from './settings';
import { applyLook, isDark, shownColor } from './theme';

/** Where the icon is that the window came from, and whether the window opens upwards from it. */
interface Origin { at: number | null; up: boolean }

const unique = <T,>(items: T[]) => [...new Set(items)];
const style = (i: number) => ({ '--i': i });

/** The folder of the large window, read on its own. */
function useStore(redraw: () => void) {
  const [store, setStore] = useState<TaskStore>();
  const current = useRef<TaskStore | undefined>(undefined);
  const use = (s?: TaskStore) => { current.current = s; setStore(s); };
  const load = async () => {
    const info = await shell.folder();
    if (!info) { use(undefined); return; }
    const s = new TaskStore(await openFolder(info));
    await s.refresh();
    use(s);
  };
  const reload = () => void load().catch(() => undefined);
  useEffect(reload, []);
  useShell('folder-changed', reload);
  const refresh = async () => {
    await (current.current ? current.current.refresh() : load()).catch(() => undefined);
    redraw();
  };
  return { store, refresh };
}

/** The progress of the day as a ring, and in words. */
function DayHead({ x, done, total, date, open }: { x: Texts; done: number; total: number; date: string; open: boolean }) {
  const left = total - done;
  const words = !total ? x.dayFree : !left ? x.dayDone : done ? x.dayLeft(left) : x.dayTotal(left);
  return (
    <div class="qday in" style={style(0)}>
      <div class="ring" role="img" aria-label={`${done}/${total}`}>
        <svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke-width="6" stroke-linecap="round" aria-hidden="true">
          <circle cx="28" cy="28" r="24" stroke="var(--track)" />
          {done > 0 && <circle class="v" cx="28" cy="28" r="24" stroke="var(--accent)" pathLength={100} stroke-dasharray={`${open ? (done / total) * 100 : 0} 200`} />}
        </svg>
        <span>{total ? `${done}/${total}` : <Tick size={20} />}</span>
      </div>
      <div><h2>{words}</h2><p>{date}</p></div>
    </div>
  );
}

/** The small window: write down a task from anywhere, and tick off what is on today. */
export function Quick() {
  const redraw = useRedraw();
  const [settings, setSettings] = useState(loadSettings);
  const { store, refresh } = useStore(redraw);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<Origin>();
  const [unfolded, setUnfolded] = useState(false);
  /** finished since the window opened: these stay in the list, so a slip is easy to take back */
  const [ticked, setTicked] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  const { lang, quick: look } = settings;
  const x = texts[lang];
  const dark = isDark(settings.look);
  const today = store?.today ?? localDay(new Date());
  const folder = store?.folder as BrainFolder | undefined;
  useEffect(() => applyLook(settings, dark), [settings, dark]);
  useAfter(4000, message, () => setMessage(''));
  const events = useEvents(settings, open && look === 'day' ? today : undefined);

  useShell('quick-shown', (from: Origin) => {
    setSettings(loadSettings());
    setMessage('');
    setTicked([]);
    setUnfolded(false);
    setOpen(from);
    setTimeout(() => input.current?.focus(), 30);
    void refresh();
  });
  useShell('quick-closing', () => setOpen(undefined));
  // Text selected in another program, handed over by the shell.
  useShell('quick-text', async () => {
    const text = await shell.takeText();
    if (!text) return;
    const { title, notes } = fromText(text);
    setDraft({ text: title, notes });
    setTimeout(() => input.current?.focus(), 0);
  });
  useWindow('keydown', (e) => { if (e.key === 'Escape') void shell.hideQuick(); });

  // ---------- writing ----------
  const act = async (job: (s: TaskStore) => Promise<unknown>): Promise<boolean> => {
    if (busy.current || !store) return false;
    busy.current = true;
    try {
      await job(store);
      // The large window must not show these changes as coming from outside.
      const marks = loadMarks(folder!.label);
      if (marks) saveMarks(folder!.label, { ...marks, ...store.ownMarks() });
      return true;
    } catch {
      await store.refresh().catch(() => undefined);
      setMessage(x.writeFail);
      return false;
    } finally { busy.current = false; redraw(); }
  };
  const then = async (job: (s: TaskStore) => Promise<unknown>, said: string) => { if (await act(job)) setMessage(said); };
  useShell('undo', () => {
    if (!document.hasFocus()) return;
    if (input.current === document.activeElement && draft.text) document.execCommand('undo');
    else if (store?.canUndo) void then((s) => s.undo(), x.undone);
  });
  const add = async (r: EntryResult) => {
    const typed = draft;
    let file = '';
    setDraft(EMPTY);
    if (!(await act(async (s) => { file = await s.create(newFromEntry(r, today)); }))) { setDraft((d) => (d.text ? d : typed)); return; }
    const t = store!.tasks.find((other) => other.file === file);
    const day = t?.scheduled ?? t?.due;
    setMessage(`${x.created}: ${r.title}${day && day !== today ? `, ${formatDay(day, lang)}` : ''}`);
  };
  const toggle = (t: Task) => {
    if (t.status !== 'done') setTicked((files) => [...files, t.file]);
    void act((s) => s.toggleDone(t));
  };
  const remind = (t: Task, at: Moment | undefined) => void then((s) => s.setReminder(t, at), at ? `${x.reminded}: ${formatMoment(at, lang)}` : x.reminderGone);
  const again: Day = workdayIn(today, settings.followUp || 3);
  const waitOn = (t: Task, said: string) => then((s) => s.schedule(t, again), said + formatDay(again, lang));
  const chase = {
    copy: (t: Task) => void copyText(x.followUpText(t.waitingFor, t.title)).then(() => waitOn(t, x.chased)),
    done: toggle,
    wait: (t: Task) => void waitOn(t, x.waitOn),
    mine: (t: Task) => void act((s) => s.takeBack(t, today)),
  };

  // ---------- drawing ----------
  const card = (kind: string, children: ComponentChildren) => (
    // The window is larger than the card. A click beside the card closes it, as a click elsewhere does.
    <div class={`qwrap${open?.up ? ' up' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) void shell.hideQuick(); }}>
      <section class={`quick ${kind}${open ? ' open' : ''}`} style={{ '--from': open?.at == null ? '50%' : `${open.at - 36}px` }}>{children}</section>
    </div>
  );
  const openApp = () => void shell.showMain();
  if (!store || !folder) return card('slim', <div class="qempty"><p>{x.quickNoFolder}</p><button class="btn main" onClick={openApp}>{x.openApp}</button></div>);

  const projects = unique([...folder.projects, ...settings.labels, ...store.tasks.flatMap((t) => t.project ?? [])]).sort((a, b) => a.localeCompare(b));
  const people = unique(store.tasks.flatMap((t) => t.waitingFor ?? []));
  const areas = unique([...settings.own, ...store.tasks.flatMap((t) => t.areas)]);
  const color = (label?: string) => shownColor(label, settings.colors, projects, dark);

  const isDone = (t: Task) => t.status === 'done';
  const onToday = store.tasks
    .filter((t) => (t.status === 'open' || t.status === 'in-progress' || (isDone(t) && t.completedDate === today)) && !t.needsReview && bucketOf(t, today) === today)
    .sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || compareTasks(a, b));
  const done = onToday.filter(isDone).length;
  const left = onToday.length - done;
  const shown = onToday.filter((t) => !isDone(t) || ticked.includes(t.file));
  const ringing = store.tasks.filter((t) => isRinging(t, moment(new Date()))).sort((a, b) => a.remindAt!.localeCompare(b.remindAt!));
  const chasing = ringing.length ? [] : store.tasks.filter((t) => isChasing(t, today, settings.followUp)).sort((a, b) => (a.waitingSince ?? '').localeCompare(b.waitingSince ?? ''));

  const row = (t: Task, i: number) => (
    <li key={t.file} style={style(Math.min(i, 8) + 3)} class={`in row${isDone(t) ? ' is-done' : ''}`}>
      <div class="line">
        <CheckMark on={isDone(t)} label={(isDone(t) ? x.reopen : x.finish) + t.title} onClick={(e) => { if (e.detail < 2) toggle(t); }} />
        <span class="pick">
          <span class="name"><span class="txt">{t.title}</span></span>
          <span class="meta"><Dot small color={color(t.project)} />{t.project ?? x.noProject}{t.remindAt && isOpen(t) && <BellAt at={t.remindAt} lang={lang} label={x.reminder} />}{isLate(t, today) && <span class="late">{x.late}</span>}</span>
        </span>
      </div>
    </li>
  );
  const fold = (e: KeyboardEvent) => {
    if (look !== 'input' || draft.text || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    setUnfolded(e.key === 'ArrowDown');
  };
  return card(look, <>
    {look === 'day' && <>
      <DayHead x={x} done={done} total={onToday.length} date={formatDay(today, lang, LONG)} open={!!open} />
      <Agenda x={x} lang={lang} events={events} day={today} today={today} small />
    </>}
    <Ringing x={x} lang={lang} tasks={ringing} done={toggle} remind={remind} />
    <Chasing x={x} tasks={chasing} today={today} limit={1} actions={chase} />
    <div class="in qentry" style={style(1)} onKeyDown={fold}>
      <Entry x={x} lang={lang} today={today} projects={projects} people={people} areas={areas} color={color} clean={settings.clean} draft={draft}
        setDraft={(d) => { setDraft(d); setMessage(''); }} submit={(r) => void add(r)} inputRef={input} small />
    </div>
    {look === 'slim' && <div class="qhead in" style={style(2)}><span>{x.today}</span><span>{left ? x.openCount(left) : ''}</span></div>}
    {look === 'input' && <button class="qpeek in" style={style(2)} aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}><span>{x.today} <b>{left || ''}</b></span><Down /></button>}
    {(look !== 'input' || unfolded) && (shown.length > 0
      ? <ul class="qlist">{shown.map(row)}</ul>
      : look !== 'day' && <p class="qnone">{done ? x.dayDone : x.nothingToday}</p>)}
    <div class="qfoot in" style={style(6)}>
      <span role="status" class="qnote">{message || <button onClick={openApp}>{x.openApp}</button>}</span>
      <button class="qquit" title={x.quitText} aria-label={x.quitText} onClick={() => shell.quit()}>{x.quit}</button>
    </div>
  </>);
}

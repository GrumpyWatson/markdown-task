import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toUtc, type Moment, moment, localDay } from '../core/dates';
import { fromText, newFromEntry } from '../core/quick-entry';
import { TaskStore } from '../core/store';
import { type Task, bucketOf, compareTasks, isLate, isRinging, isOpen } from '../core/task';
import { isChasing, workdayIn } from '../core/suggest';
import { Agenda, useEvents } from './calendar';
import { Chasing, copyText } from './rounds';
import { Bell, Ringing, remindText } from './reminders';
import { Entry, type EntryResult } from './entry';
import { texts } from './i18n';
import { app, on } from './native';
import { loadMarks, loadSettings, saveMarks } from './settings';
import { applyLook, projectColor } from './theme';

/** The small window: write down a task from anywhere, and tick off what is on today. */
export function Quick() {
  const [settings, setSettings] = useState(loadSettings);
  const [store, setStore] = useState<TaskStore>();
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [open, setOpen] = useState<{ at: number | null; up: boolean }>();
  const [peek, setPeek] = useState(false);
  /** finished since the window opened: stays in the list, so a slip is easy to take back */
  const [ticked, setTicked] = useState<string[]>([]);
  const [, redraw] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const current = useRef<TaskStore | undefined>(undefined);
  const busy = useRef(false);
  const undo = useRef(() => undefined as unknown);
  const x = texts[settings.lang];
  const dark = settings.look === 'dark' || (settings.look === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => { applyLook(settings, dark); }, [settings, dark]);
  useEffect(() => {
    const load = async () => {
      const info = await app.folder();
      if (!info) { current.current = undefined; setStore(undefined); return; }
      const s = new TaskStore(await app.open(info));
      await s.refresh();
      current.current = s;
      setStore(s);
    };
    const shown = async (from: { at: number | null; up: boolean }) => {
      setSettings(loadSettings()); setMessage(''); setTicked([]); setPeek(false); setOpen(from);
      setTimeout(() => input.current?.focus(), 30);
      await (current.current ? current.current.refresh() : load()).catch(() => undefined);
      redraw((v) => v + 1);
    };
    // Text selected in another program, handed over by the shell.
    const capture = async () => {
      const text = await app.takeText();
      if (!text) return;
      const from = fromText(text);
      setDraft(from.title);
      setTimeout(() => { setNotes(from.notes); input.current?.focus(); }, 0);
    };
    void load().catch(() => undefined);
    const stops = [on('quick-text', () => void capture()), on('undo', () => { if (document.hasFocus()) undo.current(); }), on('quick-shown', (from: { at: number | null; up: boolean }) => void shown(from)), on('quick-closing', () => setOpen(undefined)), on('folder-changed', () => void load().catch(() => undefined))];
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') void app.hideQuick(); };
    addEventListener('keydown', esc);
    return () => { stops.forEach((f) => f()); removeEventListener('keydown', esc); };
  }, []);

  useEffect(() => { if (!message) return; const t = setTimeout(() => setMessage(''), 4000); return () => clearTimeout(t); }, [message]);
  const card = (children: ComponentChildren, look: string) => (
    // The window is larger than the card. A click beside the card closes it, as a click elsewhere does.
    <div class={`qwrap${open?.up ? ' up' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) void app.hideQuick(); }}>
      <section class={`quick ${look}${open ? ' open' : ''}`} style={{ '--from': open?.at == null ? '50%' : `${open.at - 36}px` }}>{children}</section>
    </div>
  );
  const events = useEvents(settings.calendar && settings.quick === 'day' && !!open, store?.today ?? localDay(new Date()), settings.calendarsOff);
  if (!store) return card(<div class="qempty"><p>{x.quickNoFolder}</p><button class="btn main" onClick={() => app.showMain()}>{x.openApp}</button></div>, 'slim');
  const today = store.today;
  const known = store.folder as unknown as { projects: string[]; label: string };
  const projects = [...new Set([...known.projects, ...store.tasks.flatMap((t) => (t.project ? [t.project] : []))])].sort((a, b) => a.localeCompare(b));
  const people = [...new Set(store.tasks.flatMap((t) => (t.waitingFor ? [t.waitingFor] : [])))];
  const areas = [...new Set([...settings.own, ...store.tasks.flatMap((t) => t.areas)])];
  const list = store.tasks.filter((t) => (t.status === 'open' || t.status === 'in-progress' || (t.status === 'done' && t.completedDate === today)) && !t.needsReview && bucketOf(t, today) === today).sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || compareTasks(a, b));
  const own = () => { const m = loadMarks(known.label); if (m) saveMarks(known.label, { ...m, ...store.ownMarks() }); };
  const act = async (job: () => Promise<unknown>) => {
    if (busy.current) return false;
    busy.current = true;
    try { await job(); own(); return true; } catch { await store.refresh().catch(() => undefined); setMessage(x.writeFail); return false; } finally { busy.current = false; redraw((v) => v + 1); }
  };
  undo.current = () => (input.current === document.activeElement && draft ? document.execCommand('undo') : store.canUndo ? act(() => store.undo()).then((done) => done && setMessage(x.undone)) : undefined);
  const add = async (r: EntryResult) => {
    const typedNotes = notes;
    setDraft('');
    let file = '';
    if (!(await act(async () => { file = await store.create(newFromEntry(r, today)); }))) { setDraft((d) => d || draft); setNotes(typedNotes); return; }
    const t = store.tasks.find((y) => y.file === file);
    const day = t && (t.scheduled ?? t.due);
    setMessage(`${x.created}: ${r.title}${day && day !== today ? `, ${toUtc(day).toLocaleDateString(settings.lang === 'de' ? 'de-DE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}` : ''}`);
  };
  const ringing = store.tasks.filter((t) => isRinging(t, moment(new Date()))).sort((a, b) => a.remindAt!.localeCompare(b.remindAt!));
  const setReminder = (t: Task, at: Moment | undefined) => void act(() => store.setReminder(t, at)).then((ok) => ok && setMessage(at ? `${x.reminded}: ${remindText(at, settings.lang)}` : x.reminderGone));
  const chasing = ringing.length ? [] : store.tasks.filter((t) => isChasing(t, today, settings.followUp)).sort((a, b) => (a.waitingSince ?? '').localeCompare(b.waitingSince ?? ''));
  const next = workdayIn(today, settings.followUp || 3);
  const nextText = toUtc(next).toLocaleDateString(settings.lang === 'de' ? 'de-DE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const waitOn = (t: Task, said: string) => act(() => store.schedule(t, next)).then((ok) => ok && setMessage(said + nextText));
  const finish = (t: Task) => { setTicked((o) => [...o, t.file]); void act(() => store.toggleDone(t)); };
  const row = (t: Task, i: number) => (
    <li key={t.file} style={{ '--i': Math.min(i, 8) + 3 }} class={`in row${t.status === 'done' ? ' is-done' : ''}`}>
      <div class="line">
        <button class={`check${t.status === 'done' ? ' on' : ''}`} aria-label={(t.status === 'done' ? x.reopen : x.finish) + t.title} onClick={(e) => { if (e.detail > 1) return; if (t.status !== 'done') setTicked((o) => [...o, t.file]); void act(() => store.toggleDone(t)); }}>
          <i><svg width="12" height="10" viewBox="0 0 12 10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 5l3 3L10.5 1.5" /></svg></i>
        </button>
        <span class="pick" style={{ cursor: 'default' }}><span class="name"><span class="txt">{t.title}</span></span><span class="meta"><span class="dot s" style={{ background: projectColor(t.project, settings.colors, projects, dark) }} />{t.project ?? x.noProject}{t.remindAt && isOpen(t) && <span class="bellat"><Bell />{remindText(t.remindAt, settings.lang)}</span>}{isLate(t, today) && <span class="late">{x.late}</span>}</span></span>
      </div>
    </li>
  );
  const done = list.filter((t) => t.status === 'done').length;
  const left = list.length - done;
  const look = settings.quick;
  const shownTasks = list.filter((t) => t.status !== 'done' || ticked.includes(t.file));
  const tasks = shownTasks.length > 0 ? <ul class="qlist">{shownTasks.map(row)}</ul> : look !== 'day' && <p class="qnone">{done ? x.dayDone : x.nothingToday}</p>;
  const fold = (e: KeyboardEvent) => {
    if (look !== 'input' || draft || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    setPeek(e.key === 'ArrowDown');
  };
  return card(
    <>
      {look === 'day' && (
        <div class="qday in" style={{ '--i': 0 }}>
          <div class="ring" role="img" aria-label={`${done}/${list.length}`}>
            <svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke-width="6" stroke-linecap="round" aria-hidden="true"><circle cx="28" cy="28" r="24" stroke="var(--track)" />{done > 0 && <circle class="v" cx="28" cy="28" r="24" stroke="var(--accent)" pathLength={100} stroke-dasharray={`${open ? (done / list.length) * 100 : 0} 200`} />}</svg>
            <span>{list.length ? `${done}/${list.length}` : ''}{!list.length && <svg width="20" height="16" viewBox="0 0 12 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 5l3 3L10.5 1.5" /></svg>}</span>
          </div>
          <div><h2>{!list.length ? x.dayFree : !left ? x.dayDone : done ? x.dayLeft(left) : x.dayTotal(left)}</h2><p>{toUtc(today).toLocaleDateString(settings.lang === 'de' ? 'de-DE' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}</p></div>
        </div>
      )}
      {look === 'day' && <Agenda x={x} lang={settings.lang} events={events} day={today} today={today} small />}
      <Ringing x={x} lang={settings.lang} tasks={ringing} done={finish} remind={setReminder} />
      <Chasing x={x} tasks={chasing} today={today} limit={1} copy={(t) => void copyText(x.followUpText(t.waitingFor, t.title)).then(() => waitOn(t, x.chased))} done={finish} wait={(t) => void waitOn(t, x.waitOn)} mine={(t) => void act(() => store.takeBack(t, today))} />
      <div class="in qentry" style={{ '--i': 1 }} onKeyDown={fold}>
        <Entry x={x} lang={settings.lang} today={today} projects={projects} people={people} areas={areas} color={(p) => projectColor(p, settings.colors, projects, dark)} draft={draft} setDraft={(s) => { setDraft(s); setMessage(''); }} notes={notes} setNotes={setNotes} submit={(r) => void add(r)} inputRef={input} small clean={settings.clean} />
      </div>
      {look === 'slim' && <div class="qhead in" style={{ '--i': 2 }}><span>{x.today}</span><span>{left ? x.openCount(left) : ''}</span></div>}
      {look === 'input' && <button class="qpeek in" style={{ '--i': 2 }} aria-expanded={peek} onClick={() => setPeek(!peek)}><span>{x.today} <b>{left || ''}</b></span><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5l4 4 4-4" /></svg></button>}
      {(look !== 'input' || peek) && tasks}
      <div class="qfoot in" style={{ '--i': 6 }}><span role="status" class="qnote">{message || <button onClick={() => app.showMain()}>{x.openApp}</button>}</span><button class="qquit" title={x.quitText} aria-label={x.quitText} onClick={() => app.quit()}>{x.quit}</button></div>
    </>, look);
}

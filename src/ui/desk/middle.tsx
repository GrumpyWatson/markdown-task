import type { ComponentChildren } from 'preact';
import { addDays, monday } from '../../core/dates';
import { bucketOf } from '../../core/task';
import { LONG } from '../format';
import { useGlide } from '../motion';
import { Agenda } from '../parts/agenda';
import { Entry } from '../parts/entry';
import { Pager } from '../parts/pager';
import { Ringing } from '../parts/reminders';
import { Chasing } from '../parts/rounds';
import { Columns } from './columns';
import { type Desk, useDesk } from './desk';
import { FlowList } from './flow-list';
import { TaskList } from './task-list';

function titleOf({ x, view, searching, bucketName }: Desk): string {
  if (searching) return x.search;
  switch (view.kind) {
    case 'day': return bucketName(view.day);
    case 'project': return view.name ?? x.noProject;
    case 'area': return view.name;
    case 'outside': return x.outsideView;
    default: return x[view.kind];
  }
}
function subtitleOf({ x, view, searching, list, fmt }: Desk): string {
  if (searching) return String(list.length);
  switch (view.kind) {
    case 'day': return view.day === 'later' ? '' : fmt(view.day, LONG);
    case 'waiting': return x.promised;
    case 'review': return x.reviewSub;
    case 'flows': return x.flowsSub;
    case 'outside': return x.outsideSub;
    case 'board': return x.boardSub;
    case 'trash': case 'week': return '';
    default: return x.allOpen;
  }
}

/** What stands beside the title: buttons of the view, or a few words about it. */
function Beside(): ComponentChildren {
  const d = useDesk();
  const { x, view, today } = d;
  const words = subtitleOf(d);
  if (!d.searching && view.kind === 'week') {
    const step = (n: number) => d.setWeekStart(n ? addDays(d.weekStart, 7 * n) : monday(today));
    return <Pager back={x.prevWeek} now={x.thisWeek} next={x.nextWeek} step={step}><button class="btn" onClick={() => d.setDialog({ kind: 'recap' })}>{x.recap}</button></Pager>;
  }
  if (view.kind === 'trash') return <span class="seg">{[false, true].map((done) => <button key={String(done)} aria-pressed={view.done === done} onClick={() => d.setView({ kind: 'trash', done })}>{done ? x.finished : x.deleted}</button>)}</span>;
  if (view.kind === 'flows') return <button class="btn main" onClick={() => d.do.editFlow()}>{x.newFlow}</button>;
  if (view.kind === 'outside' && d.outside.length > 0) return <button class="btn" onClick={d.markSeen}>{x.allSeen}</button>;
  const leftOver = view.kind === 'day' && view.day === today && !d.searching && d.lesson === undefined && d.left.length;
  return <span class="muted">{leftOver ? <><button class="link" onClick={() => d.setDialog({ kind: 'left' })}>{x.leftOverN(leftOver)}</button> · </> : ''}{words}</span>;
}

/** Explains a view until the user has read it. */
function About() {
  const { x, view, settings, change } = useDesk();
  const { kind } = view;
  const text = x.about[kind];
  if (!text) return null;
  if (settings.read.includes(kind)) return <button class="link what" onClick={() => change((s) => ({ read: s.read.filter((k) => k !== kind) }))}>{x.whatIs}</button>;
  return <div class="about" key={kind}><p>{text}</p><button class="btn" onClick={() => change((s) => ({ read: [...s.read, kind] }))}>{x.gotIt}</button></div>;
}

function DayStrip() {
  const d = useDesk();
  const { x, view, today, drag } = d;
  return (
    <div class="days">
      {d.days.map((day, i) => {
        const tasks = d.active.filter((t) => bucketOf(t, today) === day);
        const on = !d.searching && view.kind === 'day' && view.day === day;
        const place = `day-${day}`;
        const name = day === today ? x.today : day === 'later' ? x.later : d.fmt(day, { weekday: 'short', day: 'numeric' });
        return (
          <button key={day} data-day={day} aria-pressed={on} class={drag.over === place ? 'over' : ''} aria-label={`${d.bucketName(day)}, ${tasks.length}`}
            onClick={() => d.go({ kind: 'day', day })} {...drag.zone(place, d.do.drop.onDay(day))}>
            <span class="top"><b>{name}</b><kbd class="key" title={x.keyOf + (i + 1)} aria-hidden="true">{i + 1}</kbd></span>
            <span class="bars">{tasks.slice(0, 6).map((t) => <i key={t.file} style={{ background: on ? 'var(--accent-ink)' : d.color(t.project) }} />)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The keys that help in this view. */
function Hints() {
  const d = useDesk();
  const { x, view, key } = d;
  const h = x.hint;
  const choose = ['↑↓', h.choose];
  const fresh = [key('new'), h.new];
  const today = [key('go:day'), x.today];
  const byView: Partial<Record<typeof view.kind, string[][]>> = {
    trash: [choose, today],
    flows: [today],
    review: [choose, ['1–4', x.decide.join(', ')]],
    board: [choose, ['1–4', h.column], [key('prio'), h.prio], ['↵', h.open], fresh],
    week: [choose, [key('done'), h.done], ['↵', h.open], [`1–${d.columns.length}`, h.day], fresh],
  };
  const hints = byView[view.kind] ?? [choose, [key('done'), h.done], ['→', h.steps], ['1–5', h.day], [key('prio'), h.prio], [key('wait'), h.wait], [key('nest'), h.nest], fresh];
  return (
    <div class="hints">
      {hints.filter(([k]) => k).map(([k, name]) => <span key={name}><kbd>{k}</kbd> {name}</span>)}
      <span>{key('commands') && <kbd>{key('commands')}</kbd>} <button onClick={d.showCommands}>{x.allCommands}</button></span>
    </div>
  );
}

export function Middle() {
  const d = useDesk();
  const { x, lang, view, today, searching } = d;
  const title = titleOf(d);
  const glide = useGlide(searching ? 'search' : JSON.stringify(view) + (view.kind === 'week' ? d.weekStart : ''));
  const onToday = view.kind === 'day' && view.day === today;
  const calm = !searching && d.lesson === undefined;
  return (
    <main>
      <header><h1 key={title}>{title}</h1><Beside /></header>
      {!searching && <About />}
      <Ringing x={x} lang={lang} tasks={d.ringing} done={d.do.toggle} remind={d.do.remind} />
      {calm && (onToday || view.kind === 'waiting') && <Chasing x={x} tasks={d.chasing} today={today} limit={2} actions={d.do.chase} />}
      {view.kind === 'day' && <DayStrip />}
      {calm && d.agendaDay && <Agenda key={d.agendaDay} x={x} lang={lang} events={d.events} day={d.agendaDay} today={today} openSettings={() => d.setDialog({ kind: 'settings', open: 'remind' })} />}
      {view.kind !== 'flows' && <Entry x={x} lang={lang} today={today} projects={d.projects} people={d.people} areas={d.settings.own} color={d.color} draft={d.draft} setDraft={d.setDraft} submit={(r) => void d.add(r)} inputRef={d.input} />}
      {d.columns.length > 0 && <Columns glide={glide} />}
      {view.kind === 'flows' && !searching && <FlowList />}
      {d.rows && <TaskList glide={glide} />}
      <Hints />
    </main>
  );
}

import { type Task, isOpen } from '../../core/task';
import { LONG } from '../format';
import { Dot } from '../parts/basics';
import { useDesk } from './desk';
import { Title } from './task-row';
import type { Cell } from './views';

/** A task on one line. Finished ones stay on their day and cannot be dragged. */
function Line({ t }: { t: Task }) {
  const d = useDesk();
  const open = isOpen(t);
  const look = ['mtask', d.sel === t && 'sel', d.drag.dragged === t.file && 'held', !open && 'is-done'].filter(Boolean).join(' ');
  return (
    <button id={`t-${t.file}`} data-file={t.file} title={t.title} class={look} aria-current={d.sel === t} {...(open && d.drag.source({ task: t }))} onClick={() => d.select(t.file)} onDblClick={() => d.do.open(t)}>
      <Dot small color={d.color(t.project)} /><span class="name"><Title t={t} important={d.x.high} /></span>
    </button>
  );
}

function DayCell({ cell }: { cell: Cell }) {
  const d = useDesk();
  const { x, drag, today } = d;
  const { day, items, more, unfolded } = cell;
  const place = `month-${day}`;
  const look = ['mday', drag.over === place && 'over', day === today && 'now', day.slice(0, 7) !== d.month.slice(0, 7) && 'dim'].filter(Boolean).join(' ');
  const number = Number(day.slice(8));
  const add = x.addOn + d.fmt(day);
  return (
    <section data-day={day} aria-label={d.fmt(day, LONG)} class={look} {...drag.zone(place, d.do.drop.onDay(day))}>
      {day < today ? <span class="num">{number}</span> : <button class="num" aria-label={add} title={add} onClick={() => d.addOn(day)}>{number}</button>}
      {items.map((t) => <Line key={t.file} t={t} />)}
      {(more > 0 || unfolded) && <button class="more" aria-expanded={unfolded} onClick={() => d.setUnfolded(unfolded ? undefined : day)}>{unfolded ? x.fewerTasks : x.moreTasks(more)}</button>}
    </section>
  );
}

export function Month({ glide }: { glide: { current: HTMLDivElement | null } }) {
  const d = useDesk();
  return (
    <div class="month" ref={glide}>
      {d.cells.slice(0, 7).map(({ day }) => <span key={`name-${day}`} class="wd" aria-hidden="true">{d.fmt(day, { weekday: 'short' })}</span>)}
      {d.cells.map((cell) => <DayCell key={cell.day} cell={cell} />)}
    </div>
  );
}

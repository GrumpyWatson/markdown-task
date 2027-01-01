import { FULL_DAY } from '../../core/suggest';
import { type Task, isLate } from '../../core/task';
import { Dot } from '../parts/basics';
import { useDesk } from './desk';
import { Title } from './task-row';
import type { Column } from './views';

/** A task in a column. Its name must not be crossed out twice, so `is-done` only dims the whole card. */
export function Card({ t }: { t: Task }) {
  const d = useDesk();
  const { x } = d;
  const look = ['wcard', d.sel === t && 'sel', d.drag.dragged === t.file && 'held', t.status === 'done' && 'is-done'].filter(Boolean).join(' ');
  return (
    <button data-file={t.file} class={look} aria-current={d.sel === t} {...d.drag.source({ task: t })} onClick={() => d.select(t.file)} onDblClick={() => d.do.open(t)}>
      <span class="name"><Title t={t} important={x.high} /></span>
      <span class="meta">
        <Dot small color={d.color(t.project)} />
        {t.status === 'waiting' && d.view.kind === 'board' && <span>{t.waitingFor ?? x.personOpen},</span>}
        {t.project ?? x.noProject}
        {t.due && t.status !== 'done' && <span class={isLate(t, d.today) ? 'late' : ''}>· {x.dueOn}{d.fmt(t.due, { day: 'numeric', month: 'short' })}</span>}
      </span>
    </button>
  );
}

/** The week with a column for each day, or the board with one for each status. */
export function Columns({ glide }: { glide: { current: HTMLDivElement | null } }) {
  const d = useDesk();
  const { x, drag, today } = d;
  const column = ({ items, day, status }: Column) => {
    const place = `column-${day ?? status}`;
    const full = !!day && items.length >= FULL_DAY;
    const look = ['wcol', drag.over === place && 'over', day && day < today && 'past', day === today && 'now'].filter(Boolean).join(' ');
    const name = status ? x.columns[status] : day === today ? x.today : d.fmt(day!, { weekday: 'short', day: 'numeric' });
    return (
      <section key={place} data-day={day} data-status={status} class={look} {...drag.zone(place, status ? d.do.drop.onStatus(status) : d.do.drop.onDay(day!))}>
        <h2>{name}<span class={full ? 'late' : ''}>{items.length || ''}{full && `, ${x.full}`}</span></h2>
        {items.map((t) => <Card key={t.file} t={t} />)}
      </section>
    );
  };
  return <div class="week" ref={glide}>{d.columns.map(column)}</div>;
}

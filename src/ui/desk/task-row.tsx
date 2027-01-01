import { daysBetween, moment } from '../../core/dates';
import { type Task, isLate, isOpen, isRinging, linkName } from '../../core/task';
import { single } from '../dom';
import { Icon, Right } from '../icons';
import { CheckMark, Dot } from '../parts/basics';
import { BellAt } from '../parts/reminders';
import { type Desk, useDesk } from './desk';
import { looksBack } from './views';
import { Steps } from './steps';
import { lowerHalf } from './use-drag';

const sourceName = (s: string) => s.replace(/^\[\[|\]\]$/g, '');
export const Title = ({ t, important }: { t: Task; important: string }) => <>{t.priority === 'high' && <b class="late" aria-label={important}>! </b>}<span class="txt">{t.title}</span></>;

/** The words at the right end of a row: how late, since when, or until when. */
function when(t: Task, d: Desk): string {
  const { x, today, fmt, view } = d;
  const since = (from: string) => { const n = daysBetween(from, today); return x.since + n + (n === 1 ? x.oneDay : x.days); };
  if (!isOpen(t)) return looksBack(view) && t.completedDate ? fmt(t.completedDate) : '';
  if (t.status === 'waiting') return t.waitingSince && t.waitingSince < today ? since(t.waitingSince) : x.sinceToday;
  if (t.due && t.due < today) return x.overdue + fmt(t.due, { day: 'numeric', month: 'short' });
  if (t.scheduled && t.scheduled < today) return since(t.scheduled);
  if (t.due) return x.dueOn + fmt(t.due);
  const dayIsClear = view.kind === 'day' && view.day !== 'later' && !d.searching;
  return t.scheduled && !dayIsClear ? fmt(t.scheduled) : '';
}
const isPressing = (t: Task, today: string) => (t.status === 'waiting' ? !!t.scheduled && t.scheduled <= today : isLate(t, today));

function Meta({ t }: { t: Task }) {
  const d = useDesk();
  const { x } = d;
  const inbox = d.view.kind === 'review';
  // Clean mode leaves out what the title of the list says already, and that there is nothing to say.
  const known = d.settings.clean && !d.searching && (!t.project || (d.view.kind === 'project' && t.projects.length === 1));
  return (
    <span class="meta">
      {!known && <Dot small color={d.color(t.project)} />}
      {t.status === 'waiting' && <span>{t.waitingFor ?? x.personOpen}{!known && ','}</span>}
      {!known && <span>{t.projects.map(linkName).join(', ') || x.noProject}</span>}
      {t.recurrence && <span aria-hidden="true">↻</span>}
      {t.remindAt && isOpen(t) && <BellAt at={t.remindAt} lang={d.lang} label={x.reminder} late={isRinging(t, moment(new Date()))} />}
      {t.status === 'in-progress' && <span class="tagged">{x.inProgress}</span>}
      {t.priority === 'low' && <span>· {x.low}</span>}
      {t.needsReview && !inbox && <span class="late">{x.toReview}</span>}
      {t.needsReview && inbox && t.source && <span>· {sourceName(t.source)}</span>}
    </span>
  );
}

/** Deletes the task, or its file once it is in the trash. The inbox asks about that anyway. */
function Bin({ t }: { t: Task }) {
  const d = useDesk();
  const { x } = d;
  const gone = t.status === 'cancelled';
  if (d.view.kind === 'review' || (gone && !d.purge.able)) return null;
  const name = gone ? x.purge : x.discard;
  const key = !gone && !d.settings.clean && d.key('discard');
  const run = () => { if (gone) d.setDialog({ kind: 'purge', files: [t.file] }); else void d.do.discard(t); };
  return <button class="bin" aria-label={`${name}: ${t.title}`} title={key ? `${name} (${key})` : name} onClick={single(run)}><Icon name="trash" /></button>;
}

/** The questions of the inbox. */
function Decisions({ t }: { t: Task }) {
  const d = useDesk();
  return (
    <div class="ask">{t.notes && <p>{t.notes}</p>}
      <div>{d.x.decide.map((name, i) => <button key={name} class="btn two-line" onClick={single(() => d.do.decide(t, i))}>{name}{!d.settings.clean && <small>{d.x.decideWhat[i]}</small>}</button>)}</div>
    </div>
  );
}

export function TaskRow({ t, index }: { t: Task; index: number }) {
  const d = useDesk();
  const { x, drag } = d;
  const isOpened = d.opened === t.file;
  const done = !isOpen(t);
  const inbox = d.view.kind === 'review';
  const look = [
    'row', drag.dragged === t.file && 'held', d.sel === t && 'sel', done && 'is-done',
    drag.over === `row-${index}` && 'before', drag.over === `row-${index + 1}` && index === d.list.length - 1 && 'after',
  ].filter(Boolean).join(' ');
  const gap = (e: DragEvent) => (lowerHalf(e) ? index + 1 : index);
  const toggleSteps = () => {
    d.select(t.file);
    if (isOpened) { d.openSteps(undefined); return; }
    d.openSteps(t.file);
    const key = d.learned('steps');
    if (key) d.say(x.cmd.steps, { key });
  };
  return (
    <div id={`t-${t.file}`} data-file={t.file} class={look} {...drag.source({ task: t })}
      onDragEnter={(e) => { drag.accept(e); }}
      onDragOver={(e) => {
        if (!drag.accept(e)) return;
        drag.hover(`row-${gap(e)}`);
        // Resting on a task opens its steps, so that something can be dropped inside.
        drag.rest(t.file, () => { if (drag.held.current?.task.file !== t.file) d.openSteps(t.file); });
      }}
      onDrop={(e) => drag.drop(e, d.do.drop.at(gap(e)))}>
      <div class="line">
        <CheckMark on={done} label={(done ? x.reopen : x.finish) + t.title} onClick={() => { d.select(t.file); d.do.toggle(t); }} />
        <button class="pick" onClick={() => d.select(t.file)} aria-current={d.sel === t}>
          <span class="name"><Title t={t} important={x.high} /></span>
          <Meta t={t} />
        </button>
        {looksBack(d.view) && <button class="btn restore" onClick={single(() => d.do.toggle(t))}>{x.restore}</button>}
        <span class={`when${isPressing(t, d.today) ? ' late' : ''}`}>{when(t, d)}</span>
        <Bin t={t} />
        <button class="tog" aria-expanded={isOpened} aria-label={x.stepsOf + t.title} onClick={toggleSteps}>
          <span>{t.steps.length ? `${t.steps.filter((s) => s.done).length}/${t.steps.length}` : ''}</span><Right />
        </button>
      </div>
      {inbox ? <Decisions t={t} /> : isOpened && <Steps t={t} />}
    </div>
  );
}

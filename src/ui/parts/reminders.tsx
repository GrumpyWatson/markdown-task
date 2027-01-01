import type { ComponentChildren } from 'preact';
import { type Moment, addDays, localDay, moment } from '../../core/dates';
import type { Task } from '../../core/task';
import { formatMoment } from '../format';
import type { Lang, Texts } from '../i18n';
import { Bell } from '../icons';
import { Choice } from './basics';

const inMinutes = (n: number): Moment => moment(new Date(Date.now() + n * 60_000));
const SHOWN = 3;

export const BellAt = ({ at, lang, label, late = false }: { at: Moment; lang: Lang; label: string; late?: boolean }) => (
  <span class={`bellat${late ? ' late' : ''}`} aria-label={`${label} ${formatMoment(at, lang)}`}><Bell />{formatMoment(at, lang)}</span>
);

/** Reminders that have come. They stay until the user reacts, so none is lost with its notification. */
export function Ringing({ x, lang, tasks, done, remind }: { x: Texts; lang: Lang; tasks: Task[]; done: (t: Task) => void; remind: (t: Task, at: Moment | undefined) => void }) {
  if (!tasks.length) return null;
  const sameTimeTomorrow = (t: Task) => addDays(localDay(new Date()), 1) + t.remindAt!.slice(10);
  return (
    <div class="ringing" role="alert">
      {tasks.slice(0, SHOWN).map((t) => (
        <div key={t.file} class="ringone">
          <p><Bell /><b>{t.title}</b><span>{formatMoment(t.remindAt!, lang)}</span></p>
          <div>
            <button class="main" onClick={() => done(t)}>{x.done}</button>
            <button onClick={() => remind(t, inMinutes(10))}>{x.in10}</button>
            <button onClick={() => remind(t, inMinutes(60))}>{x.inHour}</button>
            <button onClick={() => remind(t, sameTimeTomorrow(t))}>{x.sameTomorrow}</button>
            <button title={x.noReminder} onClick={() => remind(t, undefined)}>{x.okay}</button>
          </div>
        </div>
      ))}
      {tasks.length > SHOWN && <p>+ {x.ringMany(tasks.length - SHOWN)}</p>}
    </div>
  );
}

/** In the details: common times as buttons, or in clean mode as a list, and any other in the field. */
export function ReminderField({ x, value, own, setOwn, remind, field, clean }: { x: Texts; value?: Moment; own: boolean; setOwn: (own: boolean) => void; remind: (at: Moment | undefined) => void; field: ComponentChildren; clean: boolean }) {
  const now = moment(new Date());
  const today = now.slice(0, 10);
  if (value || own) {
    const clear = () => { setOwn(false); if (value) remind(undefined); };
    return <div id="remind"><label>{clean ? x.tableColumns.remindAt : x.reminder}{field}</label><button class="link" onClick={clear}>{x.noReminder}</button></div>;
  }
  const times: [name: string, use: () => void][] = [
    [x.inHour, () => remind(inMinutes(60))],
    ...(now < `${today}T17:00` ? [[x.at17, () => remind(`${today}T17:00`)] as [string, () => void]] : []),
    [x.tomorrow9, () => remind(`${addDays(today, 1)}T09:00`)],
    [x.ownTime, () => setOwn(true)],
  ];
  if (clean) return <div id="remind"><Choice label={x.tableColumns.remindAt} value="" usual="" options={[['', x.never], ...times.map(([name]) => [name, name] as const)]} set={(name) => times.find(([n]) => n === name)?.[1]()} /></div>;
  return (
    <div id="remind" class="small">{x.reminder}
      <div class="areapick">{times.map(([name, use]) => <button key={name} onClick={use}>{name}</button>)}</div>
    </div>
  );
}

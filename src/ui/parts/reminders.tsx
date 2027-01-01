import type { ComponentChildren } from 'preact';
import { type Moment, addDays, localDay, moment } from '../../core/dates';
import type { Task } from '../../core/task';
import { formatMoment } from '../format';
import type { Lang, Texts } from '../i18n';
import { Bell } from '../icons';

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
            <button class="main" onClick={() => done(t)}>{x.finished}</button>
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

/** In the details: common times as buttons, any other in the field. */
export function ReminderField({ x, value, own, setOwn, remind, field }: { x: Texts; value?: Moment; own: boolean; setOwn: (own: boolean) => void; remind: (at: Moment | undefined) => void; field: ComponentChildren }) {
  const now = moment(new Date());
  const today = now.slice(0, 10);
  if (value || own) {
    const clear = () => { setOwn(false); if (value) remind(undefined); };
    return <div id="remind"><label>{x.reminder}{field}</label><button class="link" onClick={clear}>{x.noReminder}</button></div>;
  }
  return (
    <div id="remind" class="small">{x.reminder}
      <div class="areapick">
        <button onClick={() => remind(inMinutes(60))}>{x.inHour}</button>
        {now < `${today}T17:00` && <button onClick={() => remind(`${today}T17:00`)}>{x.at17}</button>}
        <button onClick={() => remind(`${addDays(today, 1)}T09:00`)}>{x.tomorrow9}</button>
        <button onClick={() => setOwn(true)}>{x.ownTime}</button>
      </div>
    </div>
  );
}

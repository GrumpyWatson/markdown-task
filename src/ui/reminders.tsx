import type { ComponentChildren } from 'preact';
import { type Moment, addDays, localDay, moment, toUtc } from '../core/dates';
import type { Task } from '../core/task';
import type { Lang, Texts } from './i18n';

export const Bell = () => <svg class="bell" width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 9.8V6.2a3.8 3.8 0 0 1 7.6 0v3.6l1 1.2H2.2zM5.8 12.6h2.4" /></svg>;

export const later = (minutes: number): Moment => moment(new Date(Date.now() + minutes * 6e4));

/** `14:00`, with the day in front if it is not today. */
export const remindText = (at: Moment, lang: Lang) => {
  const day = at.slice(0, 10);
  const time = at.slice(11);
  const other = day.slice(0, 4) !== localDay(new Date()).slice(0, 4);
  return day === localDay(new Date()) ? time : `${toUtc(day).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(other ? { year: 'numeric' as const } : {}), timeZone: 'UTC' })} ${time}`;
};

/** Reminders that have come. They stay until the user reacts, so none is lost with its notification. */
export function Ringing({ x, lang, tasks, done, remind }: { x: Texts; lang: Lang; tasks: Task[]; done: (t: Task) => void; remind: (t: Task, at: Moment | undefined) => void }) {
  if (!tasks.length) return null;
  return (
    <div class="ringing" role="alert">
      {tasks.slice(0, 3).map((t) => (
        <div key={t.file} class="ringone"><p><Bell /><b>{t.title}</b><span>{remindText(t.remindAt!, lang)}</span></p>
          <div><button class="main" onClick={() => done(t)}>{x.finished}</button><button onClick={() => remind(t, later(10))}>{x.in10}</button><button onClick={() => remind(t, later(60))}>{x.inHour}</button>
            <button onClick={() => remind(t, addDays(localDay(new Date()), 1) + t.remindAt!.slice(10))}>{x.sameTomorrow}</button><button title={x.noReminder} onClick={() => remind(t, undefined)}>{x.okay}</button></div>
        </div>
      ))}
      {tasks.length > 3 && <p>+ {x.ringMany(tasks.length - 3)}</p>}
    </div>
  );
}

/** In the details: common times as buttons, any other in the field. */
export function ReminderField({ x, value, own, setOwn, remind, field }: { x: Texts; value?: Moment; own: boolean; setOwn: (o: boolean) => void; remind: (at: Moment | undefined) => void; field: ComponentChildren }) {
  const today = localDay(new Date());
  if (value || own) return <div id="remind"><label>{x.reminder}{field}</label><button class="link" onClick={() => { setOwn(false); if (value) remind(undefined); }}>{x.noReminder}</button></div>;
  return (
    <div id="remind" class="small">{x.reminder}<div class="areapick">
      <button onClick={() => remind(later(60))}>{x.inHour}</button>
      {moment(new Date()) < `${today}T17:00` && <button onClick={() => remind(`${today}T17:00`)}>{x.at17}</button>}
      <button onClick={() => remind(`${addDays(today, 1)}T09:00`)}>{x.tomorrow9}</button>
      <button onClick={() => setOwn(true)}>{x.ownTime}</button>
    </div></div>
  );
}

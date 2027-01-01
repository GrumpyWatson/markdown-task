import { useEffect, useState } from 'preact/hooks';
import { type CalendarEvent, meetingLink, minutesTaken, nextEvent, sortEvents } from '../../core/agenda';
import { type Day, addDays } from '../../core/dates';
import { formatClock } from '../format';
import { useLatest, useWindow } from '../hooks';
import type { Lang, Texts } from '../i18n';
import { CalendarIcon, Down } from '../icons';
import { native, openLink, shell } from '../native';
import type { Settings } from '../settings';

const midnight = (day: Day) => +new Date(`${day}T00:00:00`);
/** How long before a meeting its link is offered. */
const JOIN_EARLY = 15 * 60_000;

export type Events = CalendarEvent[] | 'denied' | undefined;
async function readEvents(day: Day, off: string[]): Promise<Events> {
  const access = await shell.calendarAccess().catch(() => 'unavailable' as const);
  if (access === 'unavailable') return [];
  if (access !== 'granted') return 'denied';
  return shell.events(midnight(day), midnight(addDays(day, 1)), off).catch(() => []);
}

/** Events of a day, fresh every minute. Undefined while off or not yet read, "denied" without permission. */
export function useEvents(settings: Settings, day: Day | undefined): Events {
  const [found, setFound] = useState<{ day: Day; events: Events }>();
  const wanted = native && settings.calendar ? day : undefined;
  const latest = useLatest(wanted);
  const read = async () => {
    if (!wanted || document.hidden) return;
    const events = await readEvents(wanted, settings.calendarsOff);
    if (latest.current === wanted) setFound({ day: wanted, events });
  };
  useEffect(() => {
    if (!wanted) { setFound(undefined); return; }
    void read();
    const timer = setInterval(read, 60_000);
    return () => clearInterval(timer);
  }, [wanted, settings.calendarsOff.join('\n')]);
  useWindow('focus', read);
  return found && found.day === wanted ? found.events : undefined;
}

interface AgendaProps {
  x: Texts; lang: Lang; events: Events; day: Day; today: Day;
  /** only the line, for the small window */
  small?: boolean;
  openSettings?: () => void;
}
/** One quiet line with what comes next. The whole day unfolds on a click. */
export function Agenda({ x, lang, events, day, today, small, openSettings }: AgendaProps) {
  const [open, setOpen] = useState(false);
  if (events === 'denied') return openSettings ? <button class="agenda evline" onClick={openSettings}><CalendarIcon /><span>{x.calDenied}</span></button> : null;
  const now = Date.now();
  const from = day === today ? now : midnight(day);
  const next = events && nextEvent(events, from);
  const wholeDay = events?.filter((e) => e.all_day) ?? [];
  // Without anything left the line would only take up room.
  if (!events || (!next && !wholeDay.length)) return null;

  const link = next && day === today && next.start - now < JOIN_EARLY ? meetingLink(next) : undefined;
  const line = <>
    <CalendarIcon />
    {next && <b>{next.start <= now ? x.calUntil(formatClock(next.end, lang)) : formatClock(next.start, lang)}</b>}
    <span class="evname">{next ? next.title : wholeDay.map((e) => e.title).join(', ')}</span>
  </>;
  if (small) return <div class="agenda evline">{line}{link && <button class="link" onClick={() => openLink(link.url)}>{x.calJoin}</button>}</div>;

  const more = events.filter((e) => !e.all_day && e.end > from).length - 1;
  const taken = minutesTaken(events, from, midnight(addDays(day, 1)));
  const rest = more > 0 ? [x.calMore(more), taken >= 60 && x.calTaken(taken)].filter(Boolean).join(', ') : '';
  return (
    <section class="agenda" aria-label={x.calendarName}>
      <div class="evline">
        <button class="grow" aria-expanded={open} onClick={() => setOpen(!open)}>{line}<span class="muted">{rest}</span><Down size={12} /></button>
        {link && <button class="btn" onClick={() => openLink(link.url)}>{x.calJoin}</button>}
      </div>
      {open && (
        <ul>{sortEvents(events).map((e, i) => {
          const join = meetingLink(e);
          return (
            <li key={i} class={!e.all_day && e.end <= from ? 'past' : ''}>
              <span class="time">{e.all_day ? x.calAllDay : `${formatClock(e.start, lang)} – ${formatClock(e.end, lang)}`}</span>
              <span class="evname">{e.title}</span>{join && <button class="link" onClick={() => openLink(join.url)}>{x.calJoin}</button>}
            </li>
          );
        })}</ul>
      )}
    </section>
  );
}

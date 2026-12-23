import { useEffect, useRef, useState } from 'preact/hooks';
import { type CalendarEvent, meetingLink, minutesTaken, nextEvent, sortEvents } from '../core/agenda';
import { type Day, addDays } from '../core/dates';
import type { Lang, Texts } from './i18n';
import { type CalendarAccess, type CalendarInfo, app, native, openLink } from './native';
import type { Settings } from './settings';

const midnight = (d: Day) => +new Date(`${d}T00:00:00`);

/** Events of a day, fresh every minute. Undefined while off or not yet read, "denied" without permission. */
export function useEvents(on: boolean, day: Day, off: string[]): CalendarEvent[] | 'denied' | undefined {
  const [found, setFound] = useState<{ day: Day; events: CalendarEvent[] | 'denied' }>();
  const key = off.join('\n');
  useEffect(() => {
    if (!on || !native) { setFound(undefined); return; }
    let gone = false;
    const read = async () => {
      if (document.hidden) return;
      const access = await app.calendarAccess().catch(() => 'unavailable' as const);
      const events = access === 'granted' ? await app.events(midnight(day), midnight(addDays(day, 1)), off).catch(() => []) : access === 'unavailable' ? [] : 'denied' as const;
      if (!gone) setFound({ day, events });
    };
    void read();
    const timer = setInterval(() => void read(), 60000);
    const look = () => void read();
    addEventListener('focus', look);
    return () => { gone = true; clearInterval(timer); removeEventListener('focus', look); };
  }, [on, day, key]);
  return found?.day === day ? found.events : undefined;
}

const clock = (ms: number, lang: Lang) => new Date(ms).toLocaleTimeString(lang === 'de' ? 'de-DE' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
const Icon = () => <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1zM2.5 6.8h11M5.4 2v2.4M10.6 2v2.4" /></svg>;

/** One quiet line with what comes next. The whole day unfolds on a click. */
export function Agenda({ x, lang, events, day, today, small, settings }: { x: Texts; lang: Lang; events: CalendarEvent[] | 'denied' | undefined; day: Day; today: Day; small?: boolean; settings?: () => void }) {
  const [open, setOpen] = useState(false);
  if (events === 'denied') return settings ? <button class="agenda evline" onClick={settings}><Icon /><span>{x.calDenied}</span></button> : null;
  if (!events?.length) return null;
  const now = Date.now();
  const isToday = day === today;
  const from = isToday ? now : midnight(day);
  const next = nextEvent(events, from);
  const whole = events.filter((e) => e.all_day);
  // Nothing left today: the line would only take up room.
  if (!next && !whole.length) return null;
  const running = next && next.start <= now;
  const join = next && isToday && next.start - now < 15 * 6e4 ? meetingLink(next) : undefined;
  const rest = events.filter((e) => !e.all_day && e.end > from).length - 1;
  const taken = minutesTaken(events, from, midnight(addDays(day, 1)));
  const line = next ? <><b>{running ? x.calUntil(clock(next.end, lang)) : clock(next.start, lang)}</b> <span class="evname">{next.title}</span></> : <span class="evname">{whole.map((e) => e.title).join(', ')}</span>;
  if (small) return <div class="agenda evline"><Icon />{line}{join && <button class="link" onClick={() => openLink(join.url)}>{x.calJoin}</button>}</div>;
  return (
    <section class="agenda" aria-label={x.calendarName}>
      <div class="evline"><button class="grow" aria-expanded={open} onClick={() => setOpen(!open)}><Icon />{line}<span class="muted">{rest > 0 ? x.calMore(rest) : ''}{rest > 0 && taken >= 60 ? `, ${x.calTaken(taken)}` : ''}</span>
        <svg class="fold" width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5l4 4 4-4" /></svg></button>
        {join && <button class="btn" onClick={() => openLink(join.url)}>{x.calJoin}</button>}</div>
      {open && <ul>{sortEvents(events).map((e, i) => {
        const link = meetingLink(e);
        return <li key={i} class={!e.all_day && e.end <= from ? 'past' : ''}><span class="time">{e.all_day ? x.calAllDay : `${clock(e.start, lang)} – ${clock(e.end, lang)}`}</span><span class="evname">{e.title}</span>{link && <button class="link" onClick={() => openLink(link.url)}>{x.calJoin}</button>}</li>;
      })}</ul>}
    </section>
  );
}

/** Off until the user switches it on; only then macOS asks for permission. */
export function CalendarCard({ x, settings, setSettings }: { x: Texts; settings: Settings; setSettings: (s: Settings) => void }) {
  const [access, setAccess] = useState<CalendarAccess>('unavailable');
  const [all, setAll] = useState<CalendarInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const latest = useRef(settings);
  latest.current = settings;
  const look = async () => {
    const a = await app.calendarAccess().catch(() => 'unavailable' as const);
    setAccess(a);
    if (a === 'granted') setAll(await app.calendars().catch(() => []));
  };
  useEffect(() => { void look(); const again = () => void look(); addEventListener('focus', again); return () => removeEventListener('focus', again); }, []);
  if (access === 'unavailable') return null;
  const allow = async () => { setBusy(true); await app.calendarAsk().catch(() => undefined); await look(); setBusy(false); };
  const toggle = (on: boolean) => { setSettings({ ...latest.current, calendar: on }); if (on && access === 'ask') void allow(); };
  const show = (id: string, on: boolean) => setSettings({ ...latest.current, calendarsOff: [...latest.current.calendarsOff.filter((c) => c !== id), ...(on ? [] : [id])] });
  return (
    <div class="card"><label class="switch" style={{ marginTop: 0 }}><input type="checkbox" checked={settings.calendar} disabled={busy} onChange={(e) => toggle(e.currentTarget.checked)} /><span><b>{x.calOn}</b><small>{x.calText}</small></span></label>
      {settings.calendar && access === 'ask' && <button class="btn" style={{ marginTop: '10px' }} disabled={busy} onClick={() => void allow()}>{x.calAllow}</button>}
      {settings.calendar && access === 'denied' && <><p class="late">{x.calDeniedText}</p><button class="btn" onClick={() => app.calendarSettings()}>{x.calOpenSettings}</button></>}
      {settings.calendar && access === 'granted' && all.map((c) => <label key={c.id} class="switch"><input type="checkbox" checked={!settings.calendarsOff.includes(c.id)} onChange={(e) => show(c.id, e.currentTarget.checked)} /><span>{c.title}{c.account && <small>{c.account}</small>}</span></label>)}
    </div>
  );
}

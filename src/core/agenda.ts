import { type Link, findLinks } from './links';

/** An event from the calendar of the computer. Times are in milliseconds. */
export interface CalendarEvent { title: string; start: number; end: number; all_day: boolean; place: string; text: string }

const HOSTS = ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft', 'zoom.us', 'meet.google.com', 'webex.com', 'whereby.com', 'gotomeeting.com', 'meet.jit.si'];
const MEETING = new RegExp(`^(?:msteams|zoommtg):|^https://(?:[\\w-]+\\.)*(?:${HOSTS.join('|').replaceAll('.', '\\.')})/`, 'i');
/** The address of the online meeting, if there is one. */
export const meetingLink = (e: CalendarEvent): Link | undefined => findLinks(e.text).find((l) => MEETING.test(l.url));

/** Whole days first, then by time. */
export const sortEvents = (events: readonly CalendarEvent[]): CalendarEvent[] =>
  [...events].sort((a, b) => Number(b.all_day) - Number(a.all_day) || a.start - b.start || a.end - b.end || a.title.localeCompare(b.title));
const timed = (events: readonly CalendarEvent[]) => sortEvents(events).filter((e) => !e.all_day);

/** The event that is on now or comes next. */
export const nextEvent = (events: readonly CalendarEvent[], now: number) => timed(events).find((e) => e.end > now);

/** Minutes taken by events between two times. Overlapping ones count once. */
export function minutesTaken(events: readonly CalendarEvent[], from: number, to: number): number {
  let sum = 0;
  let covered = from;
  for (const e of timed(events)) {
    const end = Math.min(e.end, to);
    sum += Math.max(0, end - Math.max(e.start, covered));
    covered = Math.max(covered, end);
  }
  return Math.round(sum / 60_000);
}

import { type Link, findLinks } from './links';

export interface CalendarEvent { title: string; start: number; end: number; all_day: boolean; place: string; text: string }

const MEETING = /^(?:msteams|zoommtg):|^https:\/\/(?:[\w-]+\.)*(?:teams\.microsoft\.com|teams\.live\.com|teams\.cloud\.microsoft|zoom\.us|meet\.google\.com|webex\.com|whereby\.com|gotomeeting\.com|meet\.jit\.si)\//i;
/** The address of the online meeting, if there is one. */
export const meetingLink = (e: CalendarEvent): Link | undefined => findLinks(e.text).find((l) => MEETING.test(l.url));

/** Whole days first, then by time. */
export const sortEvents = (events: CalendarEvent[]) =>
  [...events].sort((a, b) => Number(b.all_day) - Number(a.all_day) || a.start - b.start || a.end - b.end || a.title.localeCompare(b.title));

/** The event that runs now or comes next. */
export const nextEvent = (events: CalendarEvent[], now: number) => sortEvents(events).find((e) => !e.all_day && e.end > now);

/** Minutes still taken by events from now on. Overlapping ones count once. */
export function minutesTaken(events: CalendarEvent[], from: number, to: number): number {
  let until = from;
  let sum = 0;
  for (const e of sortEvents(events)) {
    if (e.all_day) continue;
    const start = Math.max(e.start, until);
    const end = Math.min(e.end, to);
    if (end > start) { sum += end - start; until = end; }
  }
  return Math.round(sum / 6e4);
}

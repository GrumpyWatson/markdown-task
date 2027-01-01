import { type Day, addDays, daysBetween, monday, toUtc } from '../../core/dates';
import { SHORT, formatDay } from '../format';
import type { Lang, Texts } from '../i18n';

export type DateKind = 'scheduled' | 'due';

const monthOf = (day: Day) => day.slice(0, 7);
/** The first of the month `n` months away. */
function firstOf(day: Day, n = 0): Day {
  const d = toUtc(`${monthOf(day)}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
/** The same day `n` months away, or the last one if that month is shorter. */
export function sameDayIn(day: Day, n: number): Day {
  const first = firstOf(day, n);
  const last = daysBetween(first, firstOf(first, 1));
  return addDays(first, Math.min(Number(day.slice(8)), last) - 1);
}
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
/** Where a key moves the cursor, or undefined if it does not. */
export function moveCursor(day: Day, key: string): Day | undefined {
  if (key === 'PageUp' || key === 'PageDown') return sameDayIn(day, key === 'PageUp' ? -1 : 1);
  const step = STEPS[key];
  return step ? addDays(day, step) : undefined;
}

/** One month to choose a day from. The focus stays in the entry field, which passes its keys on. */
export function DayPicker({ x, lang, today, kind, setKind, cursor, setCursor, pick }: {
  x: Texts; lang: Lang; today: Day; kind: DateKind; setKind: (k: DateKind) => void; cursor: Day; setCursor: (d: Day) => void; pick: (d: Day) => void;
}) {
  const first = firstOf(cursor);
  const start = monday(first);
  const weeks = Math.ceil(daysBetween(start, firstOf(cursor, 1)) / 7);
  const days = (n: number) => Array.from({ length: n }, (_, i) => addDays(start, i));
  const shortcuts = [[x.today, today], [x.tomorrow, addDays(today, 1)], [x.nextMonday, addDays(monday(today), 7)]] as const;
  const look = (d: Day) => [d === today && 'now', (monthOf(d) !== monthOf(cursor) || d < today) && 'dim'].filter(Boolean).join(' ');
  return (
    <div class="cal" id="calendar" role="group" aria-label={x.calendar}>
      <div class="calhead">
        <span class="seg">{(['scheduled', 'due'] as const).map((k) => <button key={k} tabIndex={-1} aria-pressed={kind === k} onClick={() => setKind(k)}>{x.chips[k]}</button>)}</span>
        <span class="calmonth">
          <button tabIndex={-1} aria-label={x.prevMonth} onClick={() => setCursor(sameDayIn(cursor, -1))}>‹</button>
          <b>{formatDay(first, lang, { month: 'long', year: 'numeric' })}</b>
          <button tabIndex={-1} aria-label={x.nextMonth} onClick={() => setCursor(sameDayIn(cursor, 1))}>›</button>
        </span>
      </div>
      <div class="calgrid" role="grid">
        {days(7).map((d) => <span key={d} class="wd" aria-hidden="true">{formatDay(d, lang, { weekday: 'short' }).slice(0, 2)}</span>)}
        {days(weeks * 7).map((d) => (
          <button key={d} id={`day-${d}`} role="gridcell" tabIndex={-1} aria-selected={d === cursor} aria-label={formatDay(d, lang, { ...SHORT, weekday: 'long', month: 'long', year: 'numeric' })} class={look(d)} onClick={() => pick(d)}>{Number(d.slice(8))}</button>
        ))}
      </div>
      <div class="help">{shortcuts.map(([name, d]) => <button key={name} tabIndex={-1} onClick={() => pick(d)}>{name}</button>)}<span>{x.calKeys}</span></div>
    </div>
  );
}

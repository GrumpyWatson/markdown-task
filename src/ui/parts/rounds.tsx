import { useState } from 'preact/hooks';
import { type Day, addDays, daysBetween, monday } from '../../core/dates';
import { recap, recapText, weekNumber } from '../../core/recap';
import type { Task } from '../../core/task';
import { copyText } from '../dom';
import { formatDay } from '../format';
import type { Lang, Texts } from '../i18n';
import { Bell } from '../icons';
import { Key } from './basics';
import { Pager } from './pager';

export interface ChaseActions { copy: (t: Task) => void; done: (t: Task) => void; wait: (t: Task) => void; mine: (t: Task) => void }
/** People who owe the user something for long enough. */
export function Chasing({ x, tasks, today, limit, actions }: { x: Texts; tasks: Task[]; today: Day; limit: number; actions: ChaseActions }) {
  if (!tasks.length) return null;
  const since = (t: Task) => (t.waitingSince ? `, ${x.chaseSince(daysBetween(t.waitingSince, today))}` : '');
  return (
    <div class="ringing chasing" role="region" aria-label={x.chase}>
      {tasks.slice(0, limit).map((t) => (
        <div key={t.file} class="ringone">
          <p><b>{t.waitingFor ?? x.personOpen}: {t.title}</b><span>{x.chase}{since(t)}</span></p>
          <div>{(['copy', 'done', 'wait', 'mine'] as const).map((what) => <button key={what} class={what === 'copy' ? 'main' : ''} onClick={() => actions[what](t)}>{x.chaseDo[what]}</button>)}</div>
        </div>
      ))}
      {tasks.length > limit && <p>+ {x.chaseMany(tasks.length - limit)}</p>}
    </div>
  );
}

/** What can happen to a leftover. The first four have the keys 1 to 4 and their names in `leftDo`. */
export const LEFT_CHOICES = ['today', 'tomorrow', 'later', 'discard', 'done'] as const;
export type LeftChoice = (typeof LEFT_CHOICES)[number];

/** One leftover after the other. `decide` answers whether it worked. */
export function LeftOvers({ x, lang, tasks, decide, close }: { x: Texts; lang: Lang; tasks: Task[]; decide: (t: Task, what: LeftChoice) => Promise<boolean>; close: () => void }) {
  // The list as it was at the start: a decision takes a task out of the live one.
  const [all] = useState(tasks);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const t = all[at];
  if (!t) return null;
  const act = async (what: LeftChoice | undefined) => {
    if (busy || !what) return;
    setBusy(true);
    const worked = await decide(t, what);
    setBusy(false);
    if (worked && at + 1 < all.length) setAt(at + 1);
    else if (worked) close();
  };
  const keys = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const key = e.key.toLowerCase();
    if (!/^[1-4e]$/.test(key)) return;
    e.preventDefault();
    void act(key === 'e' ? 'done' : LEFT_CHOICES[Number(key) - 1]);
  };
  const facts = [t.project ?? x.noProject, t.scheduled && x.plannedFor + formatDay(t.scheduled, lang), t.due && x.dueOn + formatDay(t.due, lang)];
  return (
    <div class="left" tabIndex={-1} ref={(n) => { if (n && !n.contains(document.activeElement)) n.focus(); }} onKeyDown={keys}>
      <div class="lefthead"><h2>{x.leftOver}</h2><span class="muted">{x.leftOf(at + 1, all.length)}</span></div>
      <p class="muted">{x.leftOverText}</p>
      <div class="lefttask" key={t.file}><b>{t.title}</b><span>{facts.filter(Boolean).join(', ')}</span>{t.remindAt && <Bell />}</div>
      <div class="leftacts">
        {x.leftDo.map((name, i) => <button key={name} class={`btn${i === 0 ? ' main' : i === 3 ? ' danger' : ''}`} disabled={busy} onClick={() => void act(LEFT_CHOICES[i])}>{name}<Key>{i + 1}</Key></button>)}
      </div>
      <div class="acts">
        <button class="btn" disabled={busy} onClick={() => void act('done')}>{x.leftDone}<Key>E</Key></button>
        <button class="plain" onClick={close}>{x.leftSkip}</button>
      </div>
    </div>
  );
}

/** What was finished in a week, ready to be copied into a report. */
export function Recap({ x, lang, tasks, start, today, copied, close }: { x: Texts; lang: Lang; tasks: Task[]; start: Day; today: Day; copied: () => void; close: () => void }) {
  const [week, setWeek] = useState(start);
  const groups = recap(tasks, week);
  const count = groups.flatMap((g) => g.items).reduce((n, i) => n + i.times, 0);
  const day = (d: Day) => formatDay(d, lang, { day: 'numeric', month: 'short' });
  const title = x.recapTitle(weekNumber(week), day(week), day(addDays(week, 6)));
  const copy = () => void copyText(recapText(title, groups, x.noProject)).then(copied);
  return (
    <div class="recap">
      <h2>{title}</h2>
      <Pager back={x.prevWeek} now={x.thisWeek} next={x.nextWeek} step={(n) => setWeek(n ? addDays(week, 7 * n) : monday(today))} last={week >= monday(today)} />
      <p class="muted">{count ? x.recapCount(count) : x.recapEmpty}</p>
      <div class="recaplist">
        {groups.map((g) => (
          <section key={g.project ?? ''}><b>{g.project ?? x.noProject}</b>
            <ul>{g.items.map((i) => <li key={i.task.file}>{i.task.title}{i.times > 1 ? ` (${i.times}×)` : ''}</li>)}</ul>
          </section>
        ))}
      </div>
      <div class="acts"><button class="btn main" disabled={!count} onClick={copy}>{x.recapCopy}</button><button class="btn" onClick={close}>{x.close}</button></div>
    </div>
  );
}

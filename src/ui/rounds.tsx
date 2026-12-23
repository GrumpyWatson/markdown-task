import { useState } from 'preact/hooks';
import { type Day, addDays, daysBetween, monday, toUtc } from '../core/dates';
import { recap, recapText, weekNumber } from '../core/recap';
import type { Task } from '../core/task';
import type { Lang, Texts } from './i18n';
import { Bell } from './reminders';

export const copyText = async (text: string) => {
  try { await navigator.clipboard.writeText(text); } catch {
    // An open dialog keeps the focus inside, so the helper goes there.
    const el = Object.assign(document.createElement('textarea'), { value: text });
    (document.querySelector('dialog[open]') ?? document.body).append(el); el.select(); document.execCommand('copy'); el.remove();
  }
};

/** People who owe the user something for long enough. */
export function Chasing({ x, tasks, today, limit, copy, done, wait, mine }: { x: Texts; tasks: Task[]; today: Day; limit: number; copy: (t: Task) => void; done: (t: Task) => void; wait: (t: Task) => void; mine: (t: Task) => void }) {
  if (!tasks.length) return null;
  return (
    <div class="ringing chasing" role="region" aria-label={x.chase}>
      {tasks.slice(0, limit).map((t) => (
        <div key={t.file} class="ringone"><p><b>{t.waitingFor ?? x.personOpen}: {t.title}</b><span>{x.chase}{t.waitingSince ? `, ${x.chaseSince(daysBetween(t.waitingSince, today))}` : ''}</span></p>
          <div><button class="main" onClick={() => copy(t)}>{x.chaseDo.copy}</button><button onClick={() => done(t)}>{x.chaseDo.done}</button><button onClick={() => wait(t)}>{x.chaseDo.wait}</button><button onClick={() => mine(t)}>{x.chaseDo.mine}</button></div>
        </div>
      ))}
      {tasks.length > limit && <p>+ {x.chaseMany(tasks.length - limit)}</p>}
    </div>
  );
}

/** One leftover after the other. `decide` gets 0 to 3 as in `leftDo`, or 4 for done, and answers whether it worked. */
export function LeftOvers({ x, tasks, fmt, decide, close }: { x: Texts; tasks: Task[]; fmt: (d: Day) => string; decide: (t: Task, what: number) => Promise<boolean>; close: () => void }) {
  // The list as it was at the start: a decision takes a task out of the live one.
  const [all] = useState(tasks);
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const t = all[i];
  const act = async (what: number) => {
    if (busy || !t) return;
    setBusy(true);
    const ok = await decide(t, what);
    setBusy(false);
    if (!ok) return;
    if (i + 1 < all.length) setI(i + 1); else close();
  };
  if (!t) return null;
  return (
    <div class="left" tabIndex={-1} ref={(n) => { if (n && !n.contains(document.activeElement)) n.focus(); }} onKeyDown={(e) => {
      const k = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (/^[1-4]$/.test(k)) { e.preventDefault(); void act(Number(k) - 1); } else if (k === 'e') { e.preventDefault(); void act(4); }
    }}>
      <div class="lefthead"><h2>{x.leftOver}</h2><span class="muted">{x.leftOf(i + 1, all.length)}</span></div>
      <p class="muted">{x.leftOverText}</p>
      <div class="lefttask" key={t.file}><b>{t.title}</b><span>{[t.project ?? x.noProject, t.scheduled ? x.plannedFor + fmt(t.scheduled) : '', t.due ? x.dueOn + fmt(t.due) : ''].filter(Boolean).join(', ')}</span>{t.remindAt && <Bell />}</div>
      <div class="leftacts">{x.leftDo.map((n, k) => <button key={n} class={`btn${k === 0 ? ' main' : k === 3 ? ' danger' : ''}`} disabled={busy} onClick={() => void act(k)}>{n}<kbd class="key">{k + 1}</kbd></button>)}</div>
      <div class="acts"><button class="btn" disabled={busy} onClick={() => void act(4)}>{x.leftDone}<kbd class="key">E</kbd></button><button class="plain" onClick={close}>{x.leftSkip}</button></div>
    </div>
  );
}

export function Recap({ x, lang, tasks, start, today, copied, close }: { x: Texts; lang: Lang; tasks: Task[]; start: Day; today: Day; copied: () => void; close: () => void }) {
  const [week, setWeek] = useState(start);
  const groups = recap(tasks, week);
  const day = (d: Day) => toUtc(d).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const title = x.recapTitle(weekNumber(week), day(week), day(addDays(week, 6)));
  const count = groups.reduce((n, g) => n + g.items.reduce((m, i) => m + i.times, 0), 0);
  return (
    <div class="recap">
      <h2>{title}</h2>
      <span class="weeknav"><button class="btn" aria-label={x.prevWeek} onClick={() => setWeek(addDays(week, -7))}>‹</button><button class="btn" onClick={() => setWeek(monday(today))}>{x.thisWeek}</button><button class="btn" aria-label={x.nextWeek} disabled={week >= monday(today)} onClick={() => setWeek(addDays(week, 7))}>›</button></span>
      {!count ? <p class="muted">{x.recapEmpty}</p> : <p class="muted">{x.recapCount(count)}</p>}
      <div class="recaplist">{groups.map((g) => <section key={g.project ?? ''}><b>{g.project ?? x.noProject}</b><ul>{g.items.map((i) => <li key={i.task.file}>{i.task.title}{i.times > 1 ? ` (${i.times}×)` : ''}</li>)}</ul></section>)}</div>
      <div class="acts"><button class="btn main" disabled={!count} onClick={() => void copyText(recapText(title, groups, x.noProject)).then(copied)}>{x.recapCopy}</button><button class="btn" onClick={close}>{x.close}</button></div>
    </div>
  );
}

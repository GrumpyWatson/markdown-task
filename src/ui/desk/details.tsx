import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { Day } from '../../core/dates';
import { findLinks } from '../../core/links';
import { commonRules, describeRule, plainRule } from '../../core/recurrence';
import { type Task, isOpen } from '../../core/task';
import { single } from '../dom';
import { openLink } from '../native';
import { Choice, Field } from '../parts/basics';
import { ReminderField } from '../parts/reminders';
import { useDesk } from './desk';
import { looksBack } from './views';

const LINKS = 12;
/** Chosen in place of a label, to make one. No label can have this name. */
const NEW = '#';
const DateField = ({ label, value, save }: { label: string; value?: Day; save: (d: Day | undefined) => void }) => (
  <label>{label}<Field type="date" value={value ?? ''} save={(v) => save(v || undefined)} /></label>
);

/** Every field of the selected task. Each one saves when it is left. */
function Details({ t }: { t: Task }) {
  const d = useDesk();
  const { x, lang, act, store } = d;
  const { clean } = d.settings;
  const [withDue, setWithDue] = useState(false);
  const [ownTime, setOwnTime] = useState(false);
  const open = isOpen(t);
  const waiting = t.status === 'waiting';
  const links = findLinks([t.title, ...t.steps.map((s) => s.text), t.notes, t.source ?? ''].join('\n')).slice(0, LINKS);

  const rule = t.recurrence && plainRule(t.recurrence);
  const common = commonRules(t.scheduled ?? t.due ?? d.today);
  const rules = [...(rule && !common.includes(rule) ? [rule] : []), ...common].map((r) => [r, describeRule(r, lang) ?? `${x.ownRule}: ${r}`] as const);
  const area = (name: string) => {
    const on = t.areas.includes(name);
    return <button key={name} aria-pressed={on} onClick={() => d.do.setArea(t, name, !on)}>{name}{on && ' ✓'}</button>;
  };
  return (
    <>
      <label class="bare title"><span>{x.title}</span><Field required value={t.title} save={(v) => void act((f) => store.rename(t, v, f), x.changed)} /></label>
      {waiting && <>
        <label>{clean ? x.waiting : x.who}<Field inputRef={d.who} value={t.waitingFor ?? ''} placeholder={x.personOpen} save={(v) => void act((f) => store.wait(t, v, f), x.changed)} /></label>
        <button class="btn" onClick={() => void d.do.copyFollowUp(t)}>{x.copyFollowUp}</button>
      </>}
      <div class="two">
        <DateField label={waiting ? x.followUp : clean ? x.tableColumns.scheduled : x.day} value={t.scheduled} save={(day) => void d.do.schedule(t, day)} />
        {t.due || withDue || clean
          ? <DateField label={clean ? x.tableColumns.due : x.due} value={t.due} save={(day) => void act((f) => store.setDue(t, day, f), x.changed)} />
          : <button class="link addline" onClick={() => setWithDue(true)}>{x.addDue}</button>}
      </div>
      {open && <>
        <ReminderField x={x} clean={clean} value={t.remindAt} own={ownTime} setOwn={setOwnTime} remind={(at) => d.do.remind(t, at)}
          field={<Field type="datetime-local" value={t.remindAt ?? ''} save={(v) => d.do.remind(t, v ? v.slice(0, 16) : undefined)} />} />
        <Choice label={x.repeat} usual="" value={rule ?? ''} options={[['', x.never], ...rules]} set={(r) => void act((f) => store.setRecurrence(t, r || undefined, f), x.changed)} />
      </>}
      <div class="two">
        <Choice label={x.oneProject} usual="" value={t.project ?? ''} options={[['', x.noProject], ...d.projects.map((p) => [p, p] as const), [NEW, `+ ${x.newLabel}`]]}
          set={(p) => (p === NEW ? d.setDialog({ kind: 'label', task: t }) : void act((f) => store.setProject(t, p || undefined, f), x.project))} />
        <Choice label={x.prio} usual="normal" value={t.priority} options={(['low', 'normal', 'high'] as const).map((p) => [p, x[p]] as const)} set={(p) => void act((f) => store.setPriority(t, p, f), x.changed, 'prio')} />
      </div>
      {d.settings.own.length > 0 && <div class="small">{x.inAreas}<div class="areapick">{d.settings.own.map(area)}</div></div>}
      <label class="bare notes"><span>{x.notes}</span><Field long value={t.notes} placeholder={clean ? x.notes : undefined} save={(v) => void act((f) => store.setNotes(t, v, f), x.changed)} /></label>
      {links.length > 0 && <div class="small">{x.links}<div class="links">{links.map((l) => <button key={l.url} class="link" title={l.url} aria-label={x.openLink + l.label} onClick={() => openLink(l.url)}>{l.label} ↗</button>)}</div></div>}
      {t.source && <p class="small">{x.source}: {t.source.replace(/^\[\[|\]\]$/g, '')}</p>}
      {!clean && <p class="small">{x.file}: {t.file}</p>}
      {d.purge.able && t.status === 'cancelled' && <div class="detailacts"><button class="btn danger" onClick={() => d.setDialog({ kind: 'purge', files: [t.file] })}>{x.purge}</button></div>}
      {open && (
        <div class="detailacts">
          {waiting ? <button class="btn" onClick={() => void d.do.takeBack(t, d.today)}>{x.mineButton}</button> : <button class="btn" onClick={() => void d.do.wait(t)}>{x.waitButton}</button>}
          {t.steps.length > 1 && <button class="btn" onClick={() => d.do.asFlow(t)}>{x.asFlow}</button>}
          <button class="btn danger" onClick={() => void d.do.discard(t)}>{x.discard}</button>
        </div>
      )}
      {t.status === 'done' && <div class="detailacts"><button class="btn danger" onClick={() => void d.do.discard(t)}>{x.discard}</button></div>}
    </>
  );
}

const Tip = ({ title, text, yes, no, note, onYes, onNo }: { title: string; text: string; yes: string; no: string; note?: string; onYes: () => void; onNo: () => void }) => (
  <div class={`tip${note ? ' offer' : ''}`}><b>{title}</b><p>{text}</p>
    <button class="btn main" onClick={single(onYes)}>{yes}</button><button class="plain" onClick={single(onNo)}>{no}</button>
    {note && <small>{note}</small>}
  </div>
);

/** What the app suggests, in the words of the user's language. */
function Suggestions(): ComponentChildren {
  const d = useDesk();
  const { x, fmt, bucketName, tips } = d;
  const words = (s: (typeof tips)[number]): string[] => {
    switch (s.rule) {
      case 'overdue': return x.tip.overdue(s.task.title, fmt(s.task.due!));
      case 'postponed': return x.tip.postponed(s.task.title, s.times);
      case 'flow': return x.tip.flow(s.task.title, s.flow.name);
      case 'full-day': return x.tip['full-day'](bucketName(s.day), s.count, s.task.title, fmt(s.to, { weekday: 'long' }));
      case 'no-next-step': return x.tip['no-next-step'](s.project);
    }
  };
  return (
    <section class="tips" aria-label={x.suggestions}><h2>{x.suggestions}</h2>
      {tips.map((s) => {
        const [title, text, yes] = words(s) as [string, string, string];
        return <Tip key={s.id} title={title} text={text} yes={yes} no={x.nope} onYes={() => d.do.accept(s)} onNo={() => d.do.decline(s)} />;
      })}
    </section>
  );
}

/** The column on the right: an offer, suggestions, and the details of the selected task. */
export function SidePanel() {
  const d = useDesk();
  const { x, offer, lesson } = d;
  const { clean } = d.settings;
  const suggesting = d.tips.length > 0 && d.view.kind !== 'review' && !looksBack(d.view) && lesson === undefined;
  return (
    <aside class={lesson === undefined ? '' : 'room'} aria-label={x.details}
      onFocusIn={(e) => { d.editing.current = e.target instanceof HTMLElement && e.target.matches('.f'); }}
      onFocusOut={() => { d.editing.current = false; d.redraw(); }}>
      {offer && (
        <section class="tips" aria-label={x.offers[offer][0]}>
          <Tip title={x.offers[offer][0]!} text={x.offers[offer][1]!} yes={x.offerYes} no={x.offerNo} note={x.offerNote} onYes={() => void d.takeOffer(offer)} onNo={() => d.answerOffer(offer)} />
        </section>
      )}
      {suggesting && !clean && <Suggestions />}
      {d.sel ? <Details key={d.sel.file} t={d.sel} /> : !clean && <p class="muted">{x.none}</p>}
      {suggesting && clean && <details class="tipbox"><summary>{x.suggestions} · {d.tips.length}</summary><Suggestions /></details>}
    </aside>
  );
}

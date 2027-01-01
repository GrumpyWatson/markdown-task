import { isOpen } from '../../core/task';
import { focusSoon } from '../dom';
import { ARROWS, skillKey } from '../keys';
import { native } from '../native';
import type { Command } from '../parts/commands';
import type { Desk } from './desk';

/** All commands in the order of the dialog. Those with an `id` can have a key of the user's choice. */
export function commandList(d: Desk): Command[] {
  const { x, sel, view, today, do: act, go, setDialog } = d;
  const c = x.cmd;
  const noRow = !sel || !d.rows;
  /** the keys 1 to 5 plan a task in lists and in the table */
  const noDay = !sel || !(d.rows || d.layout === 'table') || view.kind === 'review';
  const on = (job: (t: NonNullable<typeof sel>) => unknown) => () => { if (sel) return job(sel); };
  const goTo = (id: string, name: string, to: Parameters<typeof go>[0]): Command => ({ id: `go:${id}`, name: c.go + name, run: () => go(to) });

  const places = ([['review', x.review], ['waiting', x.waiting], ['week', x.week], ['month', x.month], ['board', x.board], ['table', x.table], ['flows', x.flows]] as const)
    .filter(([kind]) => d.has[kind]).map(([kind, name]) => goTo(kind, name, { kind }));

  return [
    { id: 'new', name: c.new, run: () => {
      // At once, or the first letters typed would still count as keys.
      d.input.current?.focus();
      if (view.kind === 'flows') go({ kind: 'day', day: today });
      // Later again, if the field is only drawn now or a dialog still has the focus.
      if (!d.input.current || document.activeElement !== d.input.current) focusSoon(() => d.input.current);
    } },
    { id: 'done', name: c.done, off: !sel, run: on(act.toggle) },
    { name: c.steps, key: '→', off: noRow, run: on((t) => d.openSteps(t.file)) },
    ...d.days.map((day, i) => ({ name: c.to + d.bucketName(day), key: String(i + 1), off: noDay, run: on((t) => act.toDay(t, day)) })),
    { id: 'wait', name: c.wait, off: !sel, run: on((t) => (t.status === 'waiting' ? (d.panel.show(), focusSoon(() => d.who.current)) : act.wait(t))) },
    { id: 'nest', name: c.nest, off: !d.above, run: on((t) => d.above && act.nest(t, d.above)) },
    { name: c.up, key: `${ARROWS}↑`, off: noRow, run: on((t) => act.moveBy(t, -1)) },
    { name: c.down, key: `${ARROWS}↓`, off: noRow, run: on((t) => act.moveBy(t, 1)) },
    { id: 'prio', name: c.prio, off: !sel, run: on(act.cyclePriority) },
    { id: 'progress', name: c.progress, off: !sel, run: on((t) => act.toStatus(t, t.status === 'in-progress' ? 'open' : 'in-progress')) },
    { id: 'remind', name: c.remind, off: !sel || !isOpen(sel), run: on((t) => { d.select(t.file); d.panel.show(); focusSoon(() => document.querySelector<HTMLElement>('#remind input, #remind select, #remind button')); }) },
    { id: 'discard', name: c.discard, off: !sel || sel.status === 'cancelled', run: on(act.discard) },
    { name: c.undo, key: skillKey({}, 'undo'), run: d.undo },
    goTo('day', x.today, { kind: 'day', day: today }),
    ...places,
    ...(d.folderName ? [goTo('outside', x.outsideView, { kind: 'outside' })] : []),
    ...d.settings.own.map((name) => goTo(`area:${name}`, name, { kind: 'area', name })),
    ...d.projects.map((name) => goTo(`project:${name}`, name, { kind: 'project', name })),
    goTo('trash', x.trash, { kind: 'trash' }),
    goTo('finished', x.done, { kind: 'done' }),
    { id: 'flow', name: x.newFlow, off: !d.has.flows, run: () => { go({ kind: 'flows' }); act.editFlow(); } },
    { id: 'recap', name: x.recap, run: () => setDialog({ kind: 'recap' }) },
    { id: 'left', name: x.leftOver, off: !d.left.length, run: () => setDialog({ kind: 'left' }) },
    { id: 'look', name: c.look, run: () => d.change({ look: d.dark ? 'light' : 'dark' }) },
    { id: 'clean', name: c.clean, run: () => d.change((s) => ({ clean: !s.clean })) },
    { id: 'sideLeft', name: c.sideLeft, run: d.toggleSidebar },
    { id: 'sideRight', name: c.sideRight, off: !d.panel.fits, run: d.panel.toggle },
    { id: 'commands', name: x.allCommands, run: d.showCommands },
    { name: x.practice, run: d.session.practise },
    { id: 'settings', name: x.settings, run: () => setDialog({ kind: 'settings' }) },
    { name: x.checkUpdate, off: !native, run: d.showUpdates },
  ];
}

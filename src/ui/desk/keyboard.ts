import { firstOfMonth } from '../../core/dates';
import { focusSoon, isField } from '../dom';
import { useWindow } from '../hooks';
import { keyFor, pressed } from '../keys';
import type { Command } from '../parts/commands';
import type { Desk } from './desk';
import { stepField } from './task-actions';

/** Keys of the large window. `byKey` is true while one is handled, so that nobody is taught a key they just used. */
export function useKeyboard(d: Desk, commands: Command[], byKey: { current: boolean }): void {
  useWindow('keydown', (e) => {
    if (d.dialog) return;
    byKey.current = true;
    setTimeout(() => { byKey.current = false; }, 0);

    const key = e.key.toLowerCase();
    const chord = pressed(e);
    const stop = () => e.preventDefault();
    if (chord === 'mod+k') { stop(); d.showCommands(); return; }
    const command = chord ? commands.find((c) => c.id && !c.off && keyFor(d.settings.keys, c.id) === chord) : undefined;
    const run = () => { stop(); if (!e.repeat) command!.run(); };

    if (isField(e.target)) {
      if (key === 'escape') (e.target as HTMLElement).blur();
      // A combination works while writing, a plain key is text. ⌘⌫ deletes text there, never a task.
      else if (command && chord !== 'mod+backspace' && /^(mod|ctrl)\+/.test(chord!)) run();
      return;
    }
    if (chord === 'mod+z') { stop(); void d.undo(); return; }
    if (command) { if (d.sel && !e.repeat) d.select(d.sel.file); run(); return; }
    if (e.metaKey || e.ctrlKey) return;
    if (e.altKey) {
      if (key === 'arrowup' || key === 'arrowdown') { stop(); if (d.sel) d.do.moveBy(d.sel, key === 'arrowup' ? -1 : 1); }
      return;
    }
    if (key === 'escape') d.dismiss();
    else if (key === 'arrowup' || key === 'arrowdown') { stop(); choose(d, key === 'arrowup' ? -1 : 1); }
    else if (d.layout === 'month' && (key === 'pageup' || key === 'pagedown')) { stop(); d.setMonth(firstOfMonth(d.month, key === 'pageup' ? -1 : 1)); }
    else if (d.sel && !e.repeat && act(d, d.sel, key, e)) stop();
  });
}

function choose(d: Desk, by: number) {
  const at = d.sel ? d.list.indexOf(d.sel) : -1;
  const next = d.list[Math.max(0, Math.min(d.list.length - 1, at + by))];
  if (!next) return;
  d.select(next.file);
  document.getElementById(`t-${next.file}`)?.scrollIntoView({ block: 'nearest' });
  (document.activeElement as HTMLElement | null)?.blur();
}

/** What a key does with the selected task. Answers whether it did anything. */
function act(d: Desk, t: NonNullable<Desk['sel']>, key: string, e: KeyboardEvent): boolean {
  const number = /^[1-7]$/.test(key) ? Number(key) - 1 : undefined;
  if (d.view.kind === 'review' && number !== undefined) {
    if (number < 4) d.do.decide(t, number);
    return number < 4;
  }
  // Enter on a button presses it. Only the cards of a calendar or the board open their task instead.
  if (key === 'enter' && !d.rows && !(e.target instanceof Element && e.target.closest('button:not([data-file])'))) { d.do.open(t); return true; }
  if (key === 'arrowright' && d.rows) {
    d.learned('steps');
    d.select(t.file);
    d.openSteps(t.file);
    focusSoon(() => stepField(t.file));
    return true;
  }
  if (key === 'arrowleft') { d.openSteps(undefined); return true; }
  if (number === undefined || d.layout === 'month') return false;
  const column = d.columns[number];
  if (column?.status) d.do.toStatus(t, column.status);
  else if (d.columns.length) { if (column?.day) void d.do.toDay(t, column.day); }
  else if (d.days[number]) void d.do.toDay(t, d.days[number]);
  return true;
}

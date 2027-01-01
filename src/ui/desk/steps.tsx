import type { TargetedKeyboardEvent } from 'preact';
import { useRef } from 'preact/hooks';
import { stepLabel } from '../../core/document';
import { type Task, isOpen } from '../../core/task';
import { keyFor, pressed } from '../keys';
import { unfold } from '../motion';
import { CheckMark } from '../parts/basics';
import { useDesk } from './desk';
import { lowerHalf } from './use-drag';

type Step = Task['steps'][number];
const levelOf = (s: Step) => s.level ?? 0;
/** The nearest step above or below with the same indentation and the same parent. */
function sibling(steps: Step[], from: number, direction: 1 | -1): number | undefined {
  const level = levelOf(steps[from]!);
  for (let i = from + direction; steps[i]; i += direction) {
    if (levelOf(steps[i]!) < level) return undefined;
    if (levelOf(steps[i]!) === level) return i;
  }
  return undefined;
}

/** The steps of a task, unfolded below its row. */
export function Steps({ t }: { t: Task }) {
  const d = useDesk();
  const { x, store, act, drag } = d;
  const box = useRef<HTMLDivElement | null>(null);
  const place = `steps-${t.file}`;
  const change = (job: () => Promise<unknown>) => d.once(`${t.file}/step`, job);
  /** Focuses a step, or the field below the last one. */
  const focus = (i: number) => (box.current?.querySelectorAll<HTMLElement>('.step')[i] ?? box.current?.querySelector('input'))?.focus();

  const toggle = (i: number) => act(() => store.toggleStep(t, i), x.step);
  const mark = (i: number) => change(() => act(() => store.markStep(t, i), x.stepMarked));
  const move = (i: number, direction: 1 | -1) => {
    const to = sibling(t.steps, i, direction);
    if (to === undefined) return;
    change(async () => {
      await act(() => store.arrangeStep(t, i, to, direction > 0), x.moved);
      const now = store.tasks.find((n) => n.file === t.file)?.steps.findIndex((s) => s.text === t.steps[i]!.text) ?? i;
      setTimeout(() => focus(now), 30);
    });
  };

  /** Answers whether the key meant something to this step. */
  const handle = (i: number, e: KeyboardEvent): boolean => {
    const key = e.key.toLowerCase();
    const chord = pressed(e);
    if (key === 'arrowup' || key === 'arrowdown') {
      const direction = key === 'arrowup' ? -1 : 1;
      if (e.altKey) move(i, direction);
      else if (i + direction >= 0) focus(i + direction);
    } else if (key === 'arrowleft') d.openSteps(undefined);
    else if (chord && (chord === ' ' || chord === keyFor(d.settings.keys, 'done'))) change(() => toggle(i));
    else if (chord && chord === keyFor(d.settings.keys, 'prio')) mark(i);
    else return false;
    return true;
  };
  const step = (s: Step, i: number) => {
    const { label, important } = stepLabel(s.text);
    const at = (e?: DragEvent) => `step-${t.file}-${i}-${e && lowerHalf(e) ? 'after' : 'before'}`;
    /** Only the other steps of this task change places here. Anything else is for the whole block. */
    const mine = () => { const h = drag.held.current; return h?.step !== undefined && h.task.file === t.file && h.step !== i; };
    const look = ['step', s.done && 'is-done', ...(['before', 'after'] as const).filter((side) => drag.over === `step-${t.file}-${i}-${side}`)].filter(Boolean).join(' ');
    return (
      <div key={i} tabIndex={-1} class={look} style={levelOf(s) ? { marginLeft: `${levelOf(s) * 22}px` } : undefined} {...drag.source({ task: t, step: i })}
        onDragEnter={(e) => { if (mine()) drag.accept(e); }}
        onDragOver={(e) => { if (mine() && drag.accept(e)) drag.hover(at(e)); }}
        onDrop={(e) => {
          if (!mine()) return;
          const after = lowerHalf(e);
          drag.drop(e, (h) => act(() => store.arrangeStep(t, h.step!, i, after), x.moved));
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || !handle(i, e)) return;
          e.preventDefault();
          e.stopPropagation();
        }}>
        <CheckMark small on={s.done} tabIndex={-1} label={(s.done ? x.reopen : x.finish) + label} onClick={() => void toggle(i)} />
        <span class="t">{important && <b class="late" aria-hidden="true">! </b>}<span class="txt">{label}</span></span>
        <button class={`mark${important ? ' on' : ''}`} tabIndex={-1} aria-pressed={important} aria-label={`${x.important}: ${label}`} title={[x.important, d.key('prio') && `(${d.key('prio')})`].filter(Boolean).join(' ')} onClick={() => mark(i)}>!</button>
      </div>
    );
  };
  const onKeyDown = (e: TargetedKeyboardEvent<HTMLInputElement>) => {
    const field = e.currentTarget;
    const text = field.value.trim();
    if (e.key === 'ArrowUp' && !field.value && t.steps.length) { e.preventDefault(); e.stopPropagation(); focus(t.steps.length - 1); }
    if (e.key !== 'Enter' || e.isComposing || !text) return;
    field.value = '';
    void act(() => store.addStep(t, text), x.step).then((saved) => { if (!saved && !field.value) field.value = text; });
  };
  return (
    <div ref={(el) => { box.current = el; unfold(el); }} class={`steps${drag.over === place ? ' over' : ''}`} {...drag.zone(place, d.do.drop.onSteps(t))}>
      {t.steps.map(step)}
      {isOpen(t) && <input aria-label={x.addStep} placeholder={x.addStep} onKeyDown={onKeyDown} />}
    </div>
  );
}

import { useRef } from 'preact/hooks';
import { Icon } from '../icons';
import type { Settings } from '../settings';
import { useDesk } from './desk';

type Side = 'left' | 'right';
/** What the pointer can make of a column: narrowest, widest, and its greatest share of the window. */
const LIMITS = { left: [150, 420, 0.3], right: [240, 640, 0.42] } as const;
const fit = (side: Side, width: number) => {
  const [narrow, wide, share] = LIMITS[side];
  return Math.round(Math.max(narrow, Math.min(wide, innerWidth * share, width)));
};
const pixels = (width: number | undefined) => (width === undefined ? undefined : `${width}px`);
/** The widths for the style sheet, which knows the usual ones and the greatest share. */
export const columnWidths = (s: Settings) => ({ '--left': pixels(s.widthLeft), '--right': pixels(s.widthRight) });

function useFold(side: Side) {
  const d = useDesk();
  const left = side === 'left';
  const key = d.settings.clean ? '' : d.key(left ? 'sideLeft' : 'sideRight');
  return { d, icon: left ? 'sidebar' as const : 'details' as const, toggle: left ? d.toggleSidebar : d.panel.toggle, hint: (name: string) => (key ? `${name} (${key})` : name) };
}

/** The inner edge of a column: a quiet sign folds it in, dragging changes its width, a double click resets it. */
export function Edge({ side }: { side: Side }) {
  const { d, icon, toggle, hint } = useFold(side);
  const box = useRef<HTMLDivElement>(null);
  const name = d.x.foldIn[side];
  const save = (width: number | undefined) => d.change(side === 'left' ? { widthLeft: width } : { widthRight: width });
  const resize = (e: PointerEvent) => {
    if (e.button) return;
    e.preventDefault();
    const grip = e.currentTarget as HTMLElement;
    const app = box.current!.parentElement!;
    const column = (side === 'left' ? box.current!.previousElementSibling : box.current!.nextElementSibling) as HTMLElement;
    const before = column.offsetWidth;
    const saved = app.style.getPropertyValue(`--${side}`);
    let width = before;
    grip.setPointerCapture(e.pointerId);
    const listening = new AbortController();
    const { signal } = listening;
    grip.addEventListener('pointermove', (m) => {
      width = fit(side, before + (m.clientX - e.clientX) * (side === 'left' ? 1 : -1));
      // Straight to the style, so that the tasks need not be drawn again for every pixel.
      app.style.setProperty(`--${side}`, `${width}px`);
    }, { signal });
    grip.addEventListener('pointerup', () => { listening.abort(); if (width !== before) save(width); }, { signal });
    grip.addEventListener('pointercancel', () => { listening.abort(); app.style.setProperty(`--${side}`, saved); }, { signal });
  };
  return (
    <div class={`edge at-${side}`} ref={box}>
      <i aria-hidden="true" onPointerDown={resize} onDblClick={() => save(undefined)} />
      <button aria-expanded={true} aria-label={name} title={hint(name)} onClick={toggle}><Icon name={icon} size={14} /></button>
    </div>
  );
}

/** The sign that folds the sidebar out again, above the signs of its views. */
export function FoldedEdge() {
  const { d, icon, toggle, hint } = useFold('left');
  // What the folded sidebar would warn about must not go unseen.
  const alarm = d.offline || d.store.problems.length > 0;
  const name = alarm ? `${d.x.foldOut.left}, ${d.x.needsYou}` : d.x.foldOut.left;
  return <div class="edge at-left folded"><button aria-expanded={false} aria-label={name} title={hint(name)} onClick={toggle}><Icon name={icon} size={14} />{alarm && <i />}</button></div>;
}

/** What is left of the folded details. All of it can be clicked. */
export function Rail() {
  const { d, icon, toggle, hint } = useFold('right');
  const name = d.x.foldOut.right;
  return <button class="rail" aria-expanded={false} aria-label={name} title={hint(name)} onClick={toggle}><span><Icon name={icon} size={14} /></span></button>;
}

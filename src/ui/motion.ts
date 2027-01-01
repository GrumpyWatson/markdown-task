import { useLayoutEffect, useRef } from 'preact/hooks';

/** All movement goes through this file, so one switch turns everything off. */
export const motion = { on: true };
const SOFT = 'cubic-bezier(.2,.8,.2,1)';
const SPRING = 'cubic-bezier(.3,1.5,.5,1)';

type Target = Element | null | undefined;
function animate(el: Target, frames: Keyframe[], options: KeyframeAnimationOptions): Animation | undefined {
  return motion.on && el ? el.animate(frames, { easing: SOFT, ...options }) : undefined;
}
const pulse = (el: Target, scales: number[], duration: number) => animate(el, scales.map((s) => ({ transform: `scale(${s})` })), { duration, easing: SPRING });

/** A short nudge that says: it landed here. */
export const bump = (el: Target) => pulse(el, [1, 1.06, 1], 320);

/** The ring that spreads when something is done. */
export function burst(el: Target): void {
  if (!motion.on || !el) return;
  const box = el.getBoundingClientRect();
  const ring = Object.assign(document.createElement('div'), { className: 'burst' });
  ring.style.left = `${box.left + box.width / 2 - 11}px`;
  ring.style.top = `${box.top + box.height / 2 - 11}px`;
  document.body.append(ring);
  animate(ring, [{ transform: 'scale(.6)', opacity: 0.7 }, { transform: 'scale(2.6)', opacity: 0 }], { duration: 480 })!.onfinish = () => ring.remove();
  pulse(el.querySelector('i'), [0.7, 1.18, 1], 340);
}

/** Opens a block to its full height, once. */
export function unfold(el: HTMLElement | null): void {
  if (!el || el.dataset.open) return;
  el.dataset.open = '1';
  animate(el, [{ height: '0px', opacity: 0, overflow: 'hidden' }, { height: `${el.offsetHeight}px`, opacity: 1, overflow: 'hidden' }], { duration: 240 });
}

// ---------- lists ----------

let flight: { file: string; to: string } | undefined;
/** The next time this task leaves its list, it flies to the element that `to` selects. */
export const flyTo = (file: string, to: string): void => { flight = { file, to }; };

interface Spot { el: HTMLElement; x: number; y: number; width: number }
interface Snapshot { view: string; scroll: number; spots: Map<string, Spot> }
/** Longer lists are drawn without movement. */
const LIMIT = 150;
const CASCADE = 16;

const appear = (el: HTMLElement, i: number) => animate(el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * 22, fill: 'backwards' });
const enter = (el: HTMLElement) => animate(el, [{ opacity: 0, transform: 'scale(.97) translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 280 });

/** A copy of a removed row fades away, or flies to where the task went. */
function leave(spot: Spot, frame: DOMRect, scroll: number, target: Element | null) {
  const top = frame.top + spot.y - scroll;
  if (top < frame.top - 60 || top > frame.bottom) return;
  const ghost = spot.el.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('id');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  Object.assign(ghost.style, { position: 'fixed', left: `${frame.left + spot.x}px`, top: `${top}px`, width: `${spot.width}px`, margin: '0', zIndex: '4', pointerEvents: 'none' });
  document.body.append(ghost);
  const from = ghost.getBoundingClientRect();
  const to = target?.getBoundingClientRect();
  const move = to
    ? animate(ghost, [
      { opacity: 1, transform: 'none' },
      { opacity: 0.9, offset: 0.6 },
      { opacity: 0, transform: `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height / 2 - from.top - from.height / 2}px) scale(.12)` },
    ], { duration: 420, easing: 'cubic-bezier(.5,0,.3,1)' })
    : animate(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 180 });
  move!.onfinish = () => { ghost.remove(); bump(target); };
}

/**
 * Children with `data-file` glide to their new place, new ones appear and removed ones leave.
 * A new `view` lets the whole list come in instead.
 */
export function useGlide(view: string) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<Snapshot | undefined>(undefined);
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const nodes = [...root.querySelectorAll<HTMLElement>('[data-file]')];
    const still = !motion.on || nodes.length > LIMIT;
    const spots = new Map(nodes.length > LIMIT ? [] : nodes.map((el): [string, Spot] => [el.dataset.file!, { el, x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth }]));
    const before = last.current;
    last.current = { view, spots, scroll: root.scrollTop };
    const flying = flight;
    flight = before && before.view !== view ? flight : undefined;
    if (still || !before) { flight = undefined; return; }
    if (before.view !== view) { nodes.slice(0, CASCADE).forEach(appear); return; }
    const frame = root.getBoundingClientRect();
    for (const [file, spot] of before.spots) {
      if (!spots.has(file)) leave(spot, frame, before.scroll, flying?.file === file ? document.querySelector(flying.to) : null);
    }
    for (const [file, { el, x, y }] of spots) {
      const old = before.spots.get(file);
      if (!old) enter(el);
      else if (Math.abs(old.x - x) > 1 || Math.abs(old.y - y) > 1) animate(el, [{ transform: `translate(${old.x - x}px, ${old.y - y}px)` }, { transform: 'none' }], { duration: 300 });
    }
  });
  return box;
}

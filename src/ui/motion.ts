import { useLayoutEffect, useRef } from 'preact/hooks';

/** All movement goes through here, so one switch turns everything off. */
export const motion = { on: true };
const OUT = 'cubic-bezier(.2,.8,.2,1)';
const SPRING = 'cubic-bezier(.3,1.5,.5,1)';

export function animate(el: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions) {
  return motion.on && el ? el.animate(frames, { easing: OUT, ...options }) : undefined;
}

/** A short nudge that says: it landed here. */
export const bump = (el: Element | null | undefined) => animate(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 320, easing: SPRING });

/** The ring that spreads when something is done. */
export function burst(el: Element | null | undefined) {
  if (!motion.on || !el) return;
  const r = el.getBoundingClientRect();
  const ring = document.createElement('div');
  ring.className = 'burst';
  Object.assign(ring.style, { left: `${r.left + r.width / 2 - 11}px`, top: `${r.top + r.height / 2 - 11}px` });
  document.body.append(ring);
  animate(ring, [{ transform: 'scale(.6)', opacity: 0.7 }, { transform: 'scale(2.6)', opacity: 0 }], { duration: 480 })!.onfinish = () => ring.remove();
  animate(el.querySelector('i'), [{ transform: 'scale(.7)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 340, easing: SPRING });
}

let flight: { file: string; to: string } | undefined;
/** The next time this task leaves the list, it flies to that place. */
export const flyTo = (file: string, to: string) => { flight = { file, to }; };

const LIMIT = 150;

/**
 * Children with data-file glide to their new place, new ones appear and removed ones leave.
 * A new `view` lets the whole list come in instead.
 */
export function useGlide(view: string) {
  const box = useRef<HTMLDivElement>(null);
  const before = useRef<{ view: string; at: Map<string, { el: HTMLElement; x: number; y: number; w: number }>; scroll: number }>(undefined);
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const nodes = [...root.querySelectorAll<HTMLElement>('[data-file]')];
    const at = new Map<string, { el: HTMLElement; x: number; y: number; w: number }>();
    if (nodes.length <= LIMIT) for (const el of nodes) at.set(el.dataset.file!, { el, x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth });
    const old = before.current;
    before.current = { view, at, scroll: root.scrollTop };
    if (!motion.on || !old || nodes.length > LIMIT) { flight = undefined; return; }
    if (old.view !== view) {
      nodes.slice(0, 16).forEach((el, i) => animate(el, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * 22, fill: 'backwards' }));
      return;
    }
    const frame = root.getBoundingClientRect();
    for (const [file, o] of old.at) {
      if (at.has(file)) continue;
      const y = frame.top + o.y - old.scroll;
      if (y < frame.top - 60 || y > frame.bottom) continue;
      const ghost = o.el.cloneNode(true) as HTMLElement;
      ghost.removeAttribute('id');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.inert = true;
      Object.assign(ghost.style, { position: 'fixed', left: `${frame.left + o.x}px`, top: `${y}px`, width: `${o.w}px`, margin: '0', zIndex: '4', pointerEvents: 'none' });
      document.body.append(ghost);
      const target = flight?.file === file ? document.querySelector(flight.to) : null;
      const g = ghost.getBoundingClientRect();
      const t = target?.getBoundingClientRect();
      const move = t
        ? animate(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0.9, offset: 0.6 }, { opacity: 0, transform: `translate(${t.left + t.width / 2 - g.left - g.width / 2}px, ${t.top + t.height / 2 - g.top - g.height / 2}px) scale(.12)` }], { duration: 420, easing: 'cubic-bezier(.5,0,.3,1)' })
        : animate(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 180 });
      move!.onfinish = () => { ghost.remove(); if (target) bump(target); };
    }
    for (const [file, n] of at) {
      const o = old.at.get(file);
      if (!o) animate(n.el, [{ opacity: 0, transform: 'scale(.97) translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 280 });
      else if (Math.abs(o.y - n.y) > 1 || Math.abs(o.x - n.x) > 1) animate(n.el, [{ transform: `translate(${o.x - n.x}px, ${o.y - n.y}px)` }, { transform: 'none' }], { duration: 300 });
    }
    flight = undefined;
  });
  return box;
}

/** Opens a block to its full height. */
export function unfold(el: HTMLElement | null) {
  if (!el || el.dataset.open) return;
  el.dataset.open = '1';
  animate(el, [{ height: '0px', opacity: 0, overflow: 'hidden' }, { height: `${el.offsetHeight}px`, opacity: 1, overflow: 'hidden' }], { duration: 240 });
}

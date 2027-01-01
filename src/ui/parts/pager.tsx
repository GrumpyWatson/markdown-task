import type { ComponentChildren } from 'preact';

/** Goes back and forth in time. `step` gets -1, 1, or 0 for now. */
export const Pager = ({ back, now, next, step, last = false, children }: { back: string; now: string; next: string; step: (n: -1 | 0 | 1) => void; last?: boolean; children?: ComponentChildren }) => (
  <span class="weeknav">
    <button class="btn" aria-label={back} onClick={() => step(-1)}>‹</button>
    <button class="btn" onClick={() => step(0)}>{now}</button>
    <button class="btn" aria-label={next} disabled={last} onClick={() => step(1)}>›</button>
    {children}
  </span>
);

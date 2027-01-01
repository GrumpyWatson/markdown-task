import type { ComponentChildren } from 'preact';

/** Small line drawings. They only decorate: whatever they mean is also said in words. */
const Line = ({ size, box, width = 1.8, name, children }: { size: number; box: string; width?: number; name?: string; children: ComponentChildren }) => {
  const [w, h] = box.split(' ').map(Number) as [number, number];
  return (
    <svg class={name} width={size} height={(size * h) / w} viewBox={`0 0 ${box}`} fill="none" stroke="currentColor" stroke-width={width} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>
  );
};

const DRAWINGS = {
  // places in the sidebar
  today: 'M3 4h10v9H3zM3 7h10M5.5 2.5V5M10.5 2.5V5',
  review: 'M4.5 3.5h7l2 5.5v4h-11V9zM2.5 9h3.2l.9 1.7h2.8l.9-1.7h3.2',
  waiting: 'M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0M8 5v3l2 1.5',
  week: 'M2.5 3.5h11v9h-11zM6 3.5v9M10 3.5v9',
  month: 'M2.5 3h11v10h-11zM2.5 6.2h11M2.5 9.6h11M6 6.2V13M10 6.2V13',
  board: 'M2.5 3h3v10h-3zM6.5 3h3v6.5h-3zM10.5 3h3v8.5h-3z',
  table: 'M2.5 3.5h11v9h-11zM2.5 6.5h11M2.5 9.5h11M6.5 6.5v6',
  flows: 'M3 4h0M3 8h0M3 12h0M6 4h7M6 8h7M6 12h7',
  area: 'M2.5 3.5h4L8 5.5h5.5v7h-11z',
  outside: 'M8 2.5v7M5 6.5l3 3 3-3M3 12.5h10',
  done: 'M13.5 8a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0M5.6 8.2l1.7 1.7 3.1-3.6',
  trash: 'M3 4.5h10M6.5 4.5v-2h3v2M4.3 4.5l.5 9h6.4l.5-9',
  commands: 'M3 4.5 6.5 8 3 11.5M8.5 12H13',
  settings: 'M2.5 5H8M11 5h2.5M2.5 11H5M8 11h5.5M11 5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0M8 11a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  add: 'M8 3.5v9M3.5 8h9',
  // the table
  columns: 'M2.5 3.5h11v9h-11zM6 3.5v9M10 3.5v9',
  sidebar: 'M2.5 3.5h11v9h-11zM6.5 3.5v9',
  details: 'M2.5 3.5h11v9h-11zM9.5 3.5v9',
  up: 'M4.5 9.8 8 6.3l3.5 3.5',
  down: 'M4.5 6.3 8 9.8l3.5-3.5',
  both: 'M5 6.3l3-3 3 3M5 9.7l3 3 3-3',
  high: 'M8 13V3M4 7l4-4 4 4',
  normal: 'M3 8h10',
  low: 'M8 3v10M4 9l4 4 4-4',
};
export type IconName = keyof typeof DRAWINGS;
export const Icon = ({ name, size = 16 }: { name: IconName; size?: number }) => <Line size={size} box="16 16" width={1.4} name="icon"><path d={DRAWINGS[name]} /></Line>;

export const Tick = ({ size = 12 }: { size?: number }) => <Line size={size} box="12 10" width={2.2}><path d="M1.5 5l3 3L10.5 1.5" /></Line>;
export const BigTick = () => <Line size={56} box="56 56" width={4}><path d="M12 30l11 11 21-25" /></Line>;
export const Plus = () => <Line size={16} box="16 16"><path d="M8 2v12M2 8h12" /></Line>;
export const Right = () => <Line size={12} box="12 12"><path d="M4 2l4 4-4 4" /></Line>;
export const Down = ({ size = 14 }: { size?: number }) => <Line size={size} box="14 14" name="fold"><path d="M3 5l4 4 4-4" /></Line>;
export const Bell = () => <Line size={13} box="14 14" width={1.5} name="bell"><path d="M3.2 9.8V6.2a3.8 3.8 0 0 1 7.6 0v3.6l1 1.2H2.2zM5.8 12.6h2.4" /></Line>;
export const CalendarIcon = () => <Line size={15} box="16 16" width={1.5}><path d="M2.5 4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1zM2.5 6.8h11M5.4 2v2.4M10.6 2v2.4" /></Line>;

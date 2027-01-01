import type { ComponentChildren } from 'preact';

/** Small line drawings. They only decorate: whatever they mean is also said in words. */
const Line = ({ size, box, width = 1.8, name, children }: { size: number; box: string; width?: number; name?: string; children: ComponentChildren }) => {
  const [w, h] = box.split(' ').map(Number) as [number, number];
  return (
    <svg class={name} width={size} height={(size * h) / w} viewBox={`0 0 ${box}`} fill="none" stroke="currentColor" stroke-width={width} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>
  );
};

export const Tick = ({ size = 12 }: { size?: number }) => <Line size={size} box="12 10" width={2.2}><path d="M1.5 5l3 3L10.5 1.5" /></Line>;
export const BigTick = () => <Line size={56} box="56 56" width={4}><path d="M12 30l11 11 21-25" /></Line>;
export const Plus = () => <Line size={16} box="16 16"><path d="M8 2v12M2 8h12" /></Line>;
export const Right = () => <Line size={12} box="12 12"><path d="M4 2l4 4-4 4" /></Line>;
export const Down = ({ size = 14 }: { size?: number }) => <Line size={size} box="14 14" name="fold"><path d="M3 5l4 4 4-4" /></Line>;
export const Bell = () => <Line size={13} box="14 14" width={1.5} name="bell"><path d="M3.2 9.8V6.2a3.8 3.8 0 0 1 7.6 0v3.6l1 1.2H2.2zM5.8 12.6h2.4" /></Line>;
export const CalendarIcon = () => <Line size={15} box="16 16" width={1.5}><path d="M2.5 4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1zM2.5 6.8h11M5.4 2v2.4M10.6 2v2.4" /></Line>;

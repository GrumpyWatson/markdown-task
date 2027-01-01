/** Small line icons on a grid of 16. */
const PATHS = {
  today: 'M3 4.5h10v8.5H3zM3 7.5h10M5.5 2.5v2M10.5 2.5v2',
  review: 'M2.5 9 4.5 3.5h7L13.5 9v4h-11zM2.5 9h3l1 1.8h3l1-1.8h3',
  waiting: 'M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11M8 5.2V8l2 1.3',
  week: 'M2.5 3.5h11v9h-11zM6.2 3.5v9M9.8 3.5v9',
  month: 'M2.5 3h11v10h-11zM2.5 6.3h11M2.5 9.7h11M6.2 6.3V13M9.8 6.3V13',
  board: 'M2.5 3h3v10h-3zM6.7 3h3v6h-3zM10.8 3h3v8h-3z',
  table: 'M2.5 3.5h11v9h-11zM2.5 6.5h11M2.5 9.5h11M6.5 6.5v6',
  flows: 'M3 4h.01M3 8h.01M3 12h.01M6 4h7M6 8h7M6 12h7',
  area: 'M2.5 12.5v-9h4l1.5 2h5.5v7z',
  plus: 'M8 3.5v9M3.5 8h9',
  trash: 'M3 4.5h10M6.5 4.5v-2h3v2M4.2 4.5l.6 9h6.4l.6-9',
  commands: 'M3 4.5 6.5 8 3 11.5M8.5 12H13',
  settings: 'M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6M8.5 5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0M4.5 11a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0',
  outside: 'M8 2.5v7M5.2 6.8 8 9.6l2.8-2.8M3 12.5h10',
  columns: 'M2.5 3.5h11v9h-11zM6.2 3.5v9M9.8 3.5v9',
  details: 'M2.5 3.5h11v9h-11zM9.8 3.5v9',
  up: 'M4.5 9.8 8 6.3l3.5 3.5',
  down: 'M4.5 6.3 8 9.8l3.5-3.5',
  both: 'M5 6.3 8 3.3l3 3M5 9.7l3 3 3-3',
  high: 'M8 13V3M4 7l4-4 4 4',
  normal: 'M3 8h10',
  low: 'M8 3v10M4 9l4 4 4-4',
} as const;

export const Icon = ({ name, size = 16 }: { name: keyof typeof PATHS; size?: number }) => (
  <svg class="icon" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

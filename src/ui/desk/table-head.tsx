import { useRef, useState } from 'preact/hooks';
import { type Column, moveColumn, nextSort, readSort } from '../../core/table';
import { Icon } from '../icons';
import { useDesk } from './desk';

const WIDTH: Record<Column, number> = {
  title: 200, status: 112, labels: 152, areas: 130, priority: 96, scheduled: 108, due: 108, waitingFor: 130,
  remindAt: 150, recurrence: 150, steps: 90, notes: 220, created: 110, completed: 110, source: 160, file: 240,
};
const NARROW = 64;
const WIDE = 900;
const fit = (width: number) => Math.round(Math.min(WIDE, Math.max(NARROW, width)));

/** The widths of the columns. They follow the pointer, and are saved when it lets go. */
export function useWidths() {
  const { settings, change } = useDesk();
  const [live, setLive] = useState<{ column: Column; width: number }>();
  const resizing = useRef(false);
  const saved = (c: Column) => settings.tableWidths[c];
  const chosen = (c: Column): number | undefined => {
    if (live?.column === c) return live.width;
    const width = saved(c);
    return width === undefined ? undefined : fit(width);
  };
  const resize = (e: PointerEvent, column: Column) => {
    e.preventDefault();
    e.stopPropagation();
    const grip = e.currentTarget as HTMLElement;
    const before = grip.closest('th')!.offsetWidth;
    let width = before;
    resizing.current = true;
    grip.setPointerCapture(e.pointerId);
    const listening = new AbortController();
    const { signal } = listening;
    const end = (keep: boolean) => {
      listening.abort();
      resizing.current = false;
      setLive(undefined);
      if (keep && width !== before) change((s) => ({ tableWidths: { ...s.tableWidths, [column]: width } }));
    };
    grip.addEventListener('pointermove', (m) => { width = fit(before + m.clientX - e.clientX); setLive({ column, width }); }, { signal });
    grip.addEventListener('pointerup', () => end(true), { signal });
    grip.addEventListener('pointercancel', () => end(false), { signal });
  };
  const reset = (column: Column) => change((s) => ({ tableWidths: Object.fromEntries(Object.entries(s.tableWidths).filter(([c]) => c !== column)) }));
  return { chosen, of: (c: Column) => chosen(c) ?? WIDTH[c], resize, reset, resizing };
}
export type Widths = ReturnType<typeof useWidths>;

const rightHalf = (e: DragEvent): boolean => {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return e.clientX > box.left + box.width / 2;
};

/** The headings: a click sorts, dragging moves a column, the right edge changes its width. */
export function TableHead({ columns, widths }: { columns: Column[]; widths: Widths }) {
  const { x, settings, change } = useDesk();
  const sort = readSort(settings.tableSort);
  /** the column being dragged, which is not a task */
  const moving = useRef<Column | undefined>(undefined);
  const [over, setOver] = useState<{ column: Column; behind: boolean }>();
  const stop = () => { moving.current = undefined; setOver(undefined); };

  const start = (e: DragEvent, c: Column) => {
    if (widths.resizing.current) { e.preventDefault(); return; }
    moving.current = c;
    if (!e.dataTransfer) return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', x.tableColumns[c]);
  };
  const hover = (e: DragEvent, column: Column) => {
    if (!moving.current) return;
    e.preventDefault();
    const behind = rightHalf(e);
    if (over?.column !== column || over.behind !== behind) setOver({ column, behind });
  };
  const drop = (e: DragEvent, target: Column) => {
    if (!moving.current) return;
    e.preventDefault();
    e.stopPropagation();
    change({ table: moveColumn(columns, moving.current, target, rightHalf(e)) });
    stop();
  };
  const heading = (c: Column) => {
    const way = sort?.by !== c ? 'none' : sort.down ? 'descending' : 'ascending';
    const icon = { none: 'both', ascending: 'up', descending: 'down' } as const;
    return (
      <th key={c} scope="col" data-column={c} aria-sort={way} class={over?.column !== c ? '' : over.behind ? 'after' : 'before'} draggable
        onDragStart={(e) => start(e, c)} onDragEnter={(e) => { if (moving.current) e.preventDefault(); }} onDragOver={(e) => hover(e, c)} onDrop={(e) => drop(e, c)} onDragEnd={stop}>
        <button onClick={() => change((s) => ({ tableSort: nextSort(s.tableSort, c) }))}><span>{x.tableColumns[c]}</span><Icon name={icon[way]} size={13} /></button>
        <i class="grip" aria-hidden="true" onPointerDown={(e) => widths.resize(e, c)} onDblClick={() => widths.reset(c)} />
      </th>
    );
  };
  return <thead><tr>{columns.map(heading)}</tr></thead>;
}

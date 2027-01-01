import { useEffect, useRef, useState } from 'preact/hooks';
import { COLUMNS, type Column, moveColumn, readColumns } from '../../core/table';
import { Icon } from '../icons';
import { useDesk } from './desk';
import { TABLE_SHOWS } from './views';

/** Chooses the columns and their order. */
function ColumnPicker() {
  const { x, settings, change } = useDesk();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const columns = readColumns(settings.table);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);

  const set = (table: Column[]) => change({ table });
  const mover = (c: Column, by: -1 | 1) => {
    const neighbour = columns[columns.indexOf(c) + by];
    return (
      <button aria-label={(by < 0 ? x.columnUp : x.columnDown) + x.tableColumns[c]} disabled={!neighbour} onClick={() => neighbour && set(moveColumn(columns, c, neighbour, by > 0))}>
        <Icon name={by < 0 ? 'up' : 'down'} size={14} />
      </button>
    );
  };
  const line = (c: Column) => {
    const on = columns.includes(c);
    return (
      <li key={c}>
        <label><input type="checkbox" checked={on} disabled={c === 'title'} onChange={() => set(on ? columns.filter((other) => other !== c) : [...columns, c])} />{x.tableColumns[c]}</label>
        {on && <span>{mover(c, -1)}{mover(c, 1)}</span>}
      </li>
    );
  };
  /** The keys of the window rest while someone is in here. */
  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    e.stopPropagation();
    if (e.key === 'Escape') { setOpen(false); button.current?.focus(); }
  };
  return (
    <div class="popbox" ref={box} onKeyDown={onKeyDown}>
      <button class="btn" ref={button} aria-expanded={open} aria-controls="columns" onClick={() => setOpen(!open)}><Icon name="columns" />{x.columnsButton}</button>
      {open && (
        <div class="pop" id="columns" role="group" aria-label={x.columnsButton}>
          <ul>{[...columns, ...COLUMNS.filter((c) => !columns.includes(c))].map(line)}</ul>
          <button class="link" onClick={() => change({ table: [], tableWidths: {} })}>{x.columnsReset}</button>
        </div>
      )}
    </div>
  );
}

/** What stands beside the title of the table. */
export function TableBar() {
  const { x, settings, change, list } = useDesk();
  return (
    <span class="weeknav">
      <span class="muted count">{x.recapCount(list.length)}</span>
      <span class="seg">{TABLE_SHOWS.map((show) => <button key={show} aria-pressed={settings.tableShow === show} onClick={() => change({ tableShow: show })}>{x.tableShow[show]}</button>)}</span>
      <ColumnPicker />
      <button class="btn details" aria-pressed={settings.tableDetails} onClick={() => change((s) => ({ tableDetails: !s.tableDetails }))}><Icon name="details" />{x.detailsButton}</button>
    </span>
  );
}

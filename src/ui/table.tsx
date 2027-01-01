import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { type Day, toUtc } from '../core/dates';
import { describeRule } from '../core/recurrence';
import { COLUMNS, type Column, moveColumn, nextSort, readSort } from '../core/table';
import { type Task, isLate, isOpen, linkName } from '../core/task';
import type { Lang, Texts } from './i18n';
import { Icon } from './icons';
import { remindText } from './reminders';

/** More rows than this are not drawn at once. */
export const TABLE_LIMIT = 500;
const WIDTH: Record<Column, number> = { title: 200, status: 112, labels: 152, areas: 130, priority: 96, scheduled: 108, due: 108, waitingFor: 130, remindAt: 150, recurrence: 150, steps: 90, notes: 220, created: 110, completed: 110, source: 160, file: 240 };
const MIN = 64;
const MAX = 900;
const fit = (n: number) => Math.round(Math.min(MAX, Math.max(MIN, n)));

/** Chooses the columns and their order. */
export function ColumnPicker({ x, columns, change, reset }: { x: Texts; columns: Column[]; change: (c: Column[]) => void; reset: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);
  const step = (c: Column, d: number) => { const to = columns[columns.indexOf(c) + d]; if (to) change(moveColumn(columns, c, to, d > 0)); };
  return (
    // The keys of the window rest while someone is in here.
    <div class="popbox" ref={box} onKeyDown={(e) => { if (!open) return; e.stopPropagation(); if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } }}>
      <button class="btn" ref={button} aria-expanded={open} aria-controls="columns" onClick={() => setOpen(!open)}><Icon name="columns" />{x.columnsButton}</button>
      {open && (
        <div class="pop" id="columns" role="group" aria-label={x.columnsButton}>
          <ul>{[...columns, ...COLUMNS.filter((c) => !columns.includes(c))].map((c) => {
            const on = columns.includes(c);
            return (
              <li key={c}>
                <label><input type="checkbox" checked={on} disabled={c === 'title'} onChange={() => change(on ? columns.filter((o) => o !== c) : [...columns, c])} />{x.tableColumns[c]}</label>
                {on && <span><button aria-label={x.columnUp + x.tableColumns[c]} disabled={columns[0] === c} onClick={() => step(c, -1)}><Icon name="up" size={14} /></button><button aria-label={x.columnDown + x.tableColumns[c]} disabled={columns.at(-1) === c} onClick={() => step(c, 1)}><Icon name="down" size={14} /></button></span>}
              </li>
            );
          })}</ul>
          <button class="link" onClick={reset}>{x.columnsReset}</button>
        </div>
      )}
    </div>
  );
}

export function TaskTable({ x, lang, today, tasks, sel, dragged, color, check, drag, choose, open, columns, setColumns, sort, setSort, widths, setWidths }: {
  x: Texts; lang: Lang; today: Day; tasks: Task[]; sel?: Task; dragged?: string; color: (p?: string) => string;
  check: (t: Task) => JSX.Element; drag: (t: Task) => object; choose: (t: Task) => void; open: (t: Task) => void;
  columns: Column[]; setColumns: (c: Column[]) => void; sort: string; setSort: (s: string) => void;
  widths: Record<string, number>; setWidths: (w: Record<string, number>) => void;
}) {
  const [live, setLive] = useState<{ column: Column; width: number }>();
  const [over, setOver] = useState<{ column: Column; after: boolean }>();
  const moving = useRef<Column | undefined>(undefined);
  const sizing = useRef(false);
  const own = (c: Column) => (live?.column === c ? live.width : widths[c] === undefined ? undefined : fit(widths[c]!));
  const width = (c: Column) => own(c) ?? WIDTH[c];
  const now = readSort(sort);

  const date = (d?: Day) => d && toUtc(d).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' });
  const late = (d?: Day) => d !== undefined && d < today;
  const cell = (t: Task, c: Column): JSX.Element | string | undefined => {
    switch (c) {
      case 'title': return <span class="tname">{check(t)}<span class="name">{t.title}</span></span>;
      case 'status': return t.needsReview && isOpen(t) ? <span class="badge late">{x.toReview}</span> : <span class="badge" data-status={t.status}>{x.statuses[t.status]}</span>;
      case 'labels': return <>{[...new Set(t.projects.map(linkName))].map((p) => <span key={p} class="badge line"><span class="dot s" style={{ background: color(p) }} />{p}</span>)}</>;
      case 'areas': return <>{t.areas.map((a) => <span key={a} class="badge line">{a}</span>)}</>;
      case 'priority': return <span class={`prio ${t.priority}`}><Icon name={t.priority} size={14} />{x[t.priority]}</span>;
      case 'scheduled': return <span class={isLate(t, today) && late(t.scheduled) ? 'late' : ''}>{date(t.scheduled)}</span>;
      case 'due': return <span class={isOpen(t) && late(t.due) ? 'late' : ''}>{date(t.due)}</span>;
      case 'waitingFor': return t.status === 'waiting' ? t.waitingFor ?? x.personOpen : t.waitingFor;
      case 'remindAt': return t.remindAt && remindText(t.remindAt, lang);
      case 'recurrence': return t.recurrence && (describeRule(t.recurrence, lang) ?? x.ownRule);
      case 'steps': return t.steps.length ? `${t.steps.filter((s) => s.done).length}/${t.steps.length}` : undefined;
      case 'notes': return t.notes.trim().split('\n')[0];
      case 'created': return date(t.dateCreated?.slice(0, 10));
      case 'completed': return date(t.completedDate);
      case 'source': return t.source?.replace(/^\[\[|\]\]$/g, '');
      case 'file': return t.file;
    }
  };

  const resize = (e: PointerEvent, column: Column) => {
    e.preventDefault(); e.stopPropagation();
    const handle = e.currentTarget as HTMLElement;
    const from = handle.closest('th')!.offsetWidth;
    const start = e.clientX;
    let to = from;
    sizing.current = true;
    handle.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => { to = fit(from + m.clientX - start); setLive({ column, width: to }); };
    const end = (m: PointerEvent) => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', end); handle.removeEventListener('pointercancel', end);
      sizing.current = false; setLive(undefined);
      if (m.type === 'pointerup' && to !== from) setWidths({ ...widths, [column]: to });
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
  };
  const side = (e: DragEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); return e.clientX > r.left + r.width / 2; };

  return (
    <div class="tablebox">
      <table style={{ minWidth: `${columns.reduce((n, c) => n + width(c), 0)}px` }}>
        {/* The title takes the room that is left, until it gets a width of its own. */}
        <colgroup>{columns.map((c) => <col key={c} style={c === 'title' && own(c) === undefined ? undefined : { width: `${width(c)}px` }} />)}</colgroup>
        <thead><tr>{columns.map((c) => (
          <th key={c} scope="col" data-column={c} aria-sort={now?.by === c ? (now.down ? 'descending' : 'ascending') : 'none'} class={over?.column === c ? (over.after ? 'after' : 'before') : ''} draggable
            onDragStart={(e) => { if (sizing.current) { e.preventDefault(); return; } moving.current = c; if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.tableColumns[c]); } }}
            onDragEnter={(e) => { if (moving.current) e.preventDefault(); }}
            onDragOver={(e) => { if (!moving.current) return; e.preventDefault(); const after = side(e); if (over?.column !== c || over.after !== after) setOver({ column: c, after }); }}
            onDrop={(e) => { if (!moving.current) return; e.preventDefault(); e.stopPropagation(); setColumns(moveColumn(columns, moving.current, c, side(e))); moving.current = undefined; setOver(undefined); }}
            onDragEnd={() => { moving.current = undefined; setOver(undefined); }}>
            <button onClick={() => setSort(nextSort(sort, c))}><span>{x.tableColumns[c]}</span><Icon name={now?.by !== c ? 'both' : now.down ? 'down' : 'up'} size={13} /></button>
            <i class="grip" aria-hidden="true" onPointerDown={(e) => resize(e, c)} onDblClick={() => { const { [c]: _, ...rest } = widths; setWidths(rest); }} />
          </th>
        ))}</tr></thead>
        <tbody>{tasks.slice(0, TABLE_LIMIT).map((t) => (
          <tr key={t.file} id={`t-${t.file}`} data-file={t.file} aria-selected={sel === t} class={`${sel === t ? 'sel' : ''}${isOpen(t) ? '' : ' is-done'}${dragged === t.file ? ' held' : ''}`} {...drag(t)} onClick={() => choose(t)} onDblClick={() => open(t)}>
            {columns.map((c) => <td key={c} data-column={c} title={c === 'title' || c === 'notes' || c === 'file' || c === 'source' ? (c === 'title' ? t.title : c === 'notes' ? t.notes.trim().slice(0, 400) : t[c]) : undefined}>{cell(t, c)}</td>)}
          </tr>
        ))}</tbody>
      </table>
      {!tasks.length && <p class="muted none">{x.emptyTable}</p>}
      {tasks.length > TABLE_LIMIT && <p class="muted none">{x.tableFirst(TABLE_LIMIT, tasks.length)}</p>}
    </div>
  );
}

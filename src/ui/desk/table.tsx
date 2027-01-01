import type { ComponentChildren } from 'preact';
import type { Day } from '../../core/dates';
import { describeRule } from '../../core/recurrence';
import { type Column, readColumns } from '../../core/table';
import { type Task, isLate, isOpen, linkName } from '../../core/task';
import { formatDate, formatMoment } from '../format';
import { Icon } from '../icons';
import { CheckMark, Dot } from '../parts/basics';
import { type Desk, useDesk } from './desk';
import { TableHead, useWidths } from './table-head';

/** More rows than this are not drawn at once. */
const LIMIT = 500;
const PREVIEW = 400;
const Late = ({ when, children }: { when: boolean; children: ComponentChildren }) => <span class={when ? 'late' : ''}>{children}</span>;
const sourceName = (s: string) => s.replace(/^\[\[|\]\]$/g, '');

/** What stands in a cell. */
function content(t: Task, column: Column, d: Desk): ComponentChildren {
  const { x, lang, today } = d;
  const date = (day?: Day) => day && formatDate(day, lang, today);
  const past = (day?: Day) => !!day && day < today;
  const done = !isOpen(t);
  switch (column) {
    case 'title': return <span class="tname"><CheckMark small on={done} label={(done ? x.reopen : x.finish) + t.title} onClick={() => { d.select(t.file); d.do.toggle(t); }} /><span class="name">{t.title}</span></span>;
    case 'status': return t.needsReview && !done ? <span class="badge late">{x.toReview}</span> : <span class="badge" data-status={t.status}>{x.statuses[t.status]}</span>;
    case 'labels': return [...new Set(t.projects.map(linkName))].map((name) => <span key={name} class="badge line"><Dot small color={d.color(name)} />{name}</span>);
    case 'areas': return t.areas.map((name) => <span key={name} class="badge line">{name}</span>);
    case 'priority': return <span class={`prio ${t.priority}`}><Icon name={t.priority} size={14} />{x[t.priority]}</span>;
    case 'scheduled': return <Late when={past(t.scheduled) && isLate(t, today)}>{date(t.scheduled)}</Late>;
    case 'due': return <Late when={past(t.due) && !done}>{date(t.due)}</Late>;
    case 'waitingFor': return t.waitingFor ?? (t.status === 'waiting' ? x.personOpen : undefined);
    case 'remindAt': return t.remindAt && formatMoment(t.remindAt, lang);
    case 'recurrence': return t.recurrence && (describeRule(t.recurrence, lang) ?? x.ownRule);
    case 'steps': return t.steps.length > 0 && `${t.steps.filter((s) => s.done).length}/${t.steps.length}`;
    case 'notes': return t.notes.trim().split('\n')[0];
    case 'created': return date(t.dateCreated?.slice(0, 10));
    case 'completed': return date(t.completedDate);
    case 'source': return t.source && sourceName(t.source);
    case 'file': return t.file;
  }
}
/** The whole text of cells that are often cut off. */
const tooltip = (t: Task, column: Column): string | undefined =>
  (column === 'notes' ? t.notes.trim().slice(0, PREVIEW) : column === 'title' || column === 'file' || column === 'source' ? t[column] : undefined);

function Row({ t, columns }: { t: Task; columns: Column[] }) {
  const d = useDesk();
  const on = d.sel === t;
  const look = [on && 'sel', !isOpen(t) && 'is-done', d.drag.dragged === t.file && 'held'].filter(Boolean).join(' ');
  return (
    <tr id={`t-${t.file}`} data-file={t.file} class={look} aria-selected={on} {...d.drag.source({ task: t })} onClick={() => d.select(t.file)}
      onDblClick={(e) => { if (!(e.target as Element).closest('.check')) d.do.open(t); }}>
      {columns.map((c) => <td key={c} data-column={c} title={tooltip(t, c)}>{content(t, c, d)}</td>)}
    </tr>
  );
}

/** All tasks in rows, with the columns the user chose. */
export function TaskTable() {
  const d = useDesk();
  const { x, list } = d;
  const columns = readColumns(d.settings.table);
  const widths = useWidths();
  return (
    <div class="tablebox">
      <table style={{ minWidth: `${columns.reduce((sum, c) => sum + widths.of(c), 0)}px` }}>
        {/* The title takes the room that is left, until it is given a width. */}
        <colgroup>{columns.map((c) => <col key={c} style={c === 'title' && !widths.chosen(c) ? undefined : { width: `${widths.of(c)}px` }} />)}</colgroup>
        <TableHead columns={columns} widths={widths} />
        <tbody>{list.slice(0, LIMIT).map((t) => <Row key={t.file} t={t} columns={columns} />)}</tbody>
      </table>
      {!list.length && <p class="muted none">{x.emptyTable}</p>}
      {list.length > LIMIT && <p class="muted none">{x.tableFirst(LIMIT, list.length)}</p>}
    </div>
  );
}

import { useRef, useState } from 'preact/hooks';
import { bucketOf, isOpen } from '../../core/task';
import { shell } from '../native';
import { Icon, type IconName } from '../icons';
import { Dot, Key } from '../parts/basics';
import { useDesk } from './desk';
import { arranged, moved } from './order';
import { type Held, lowerHalf } from './use-drag';
import type { View } from './views';

interface ItemProps {
  name: string;
  icon?: IconName;
  /** the color of a label, in place of a sign */
  color?: string;
  to: View;
  on: boolean;
  count?: number;
  mark?: string;
  /** what happens to a task that is dropped here, and the name of this place */
  drop?: [place: string, use: (h: Held) => unknown];
  /** what makes it movable */
  move?: Handlers & { look: string };
}
type Handlers = Partial<Record<'onDragStart' | 'onDragEnter' | 'onDragOver' | 'onDrop' | 'onDragEnd', (e: DragEvent) => void>>;

/** The words of an entry. The folded sidebar hides them from the eye only, the pointer gets them as a tip. */
const Name = ({ children }: { children: string }) => <span class="name">{children}</span>;

function Item({ name, icon, color, to, on, count, mark, drop, move }: ItemProps) {
  const { drag, go, settings } = useDesk();
  const { look, ...moving } = move ?? { look: '' };
  const zone: Handlers = drop ? drag.zone(...drop) : {};
  // An entry takes tasks and other entries. Each kind leaves the other one alone.
  const both = (on: 'onDragEnter' | 'onDragOver' | 'onDrop') => (e: DragEvent) => { if (drag.held.current) zone[on]?.(e); else (moving as Handlers)[on]?.(e); };
  return (
    <button data-nav={mark} title={settings.sideLeft ? undefined : name} aria-pressed={on} class={[drop && drag.over === drop[0] && 'over', look].filter(Boolean).join(' ')} onClick={() => go(to)}
      draggable={!!move} {...moving} onDragEnter={both('onDragEnter')} onDragOver={both('onDragOver')} onDrop={both('onDrop')}>
      {icon && <Icon name={icon} />}{color && <Dot color={color} />}<Name>{name}</Name>{count !== undefined && <span class="n">{count || ''}</span>}
    </button>
  );
}

type Entry = ItemProps & { id: string };
/** Entries that can be dragged into another order, among themselves. */
function Movable({ entries }: { entries: Entry[] }) {
  const { settings, change } = useDesk();
  const held = useRef<string | undefined>(undefined);
  const [spot, setSpot] = useState<{ id: string; behind: boolean }>();
  const end = () => { held.current = undefined; setSpot(undefined); };
  const usual = entries.map((e) => e.id);
  const places = arranged(usual, settings.order);
  const accept = (e: DragEvent) => {
    if (held.current === undefined) return false;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    return true;
  };
  const moveOf = (id: string) => ({
    look: spot?.id === id && held.current !== id ? (spot.behind ? 'after' : 'before') : '',
    onDragStart: (e: DragEvent) => {
      held.current = id;
      if (!e.dataTransfer) return;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', id);
    },
    onDragEnter: (e: DragEvent) => { accept(e); },
    onDragOver: (e: DragEvent) => {
      if (!accept(e)) return;
      const behind = lowerHalf(e);
      if (spot?.id !== id || spot.behind !== behind) setSpot({ id, behind });
    },
    onDrop: (e: DragEvent) => {
      if (!accept(e)) return;
      const from = held.current!;
      const behind = lowerHalf(e);
      end();
      if (from !== id) change((s) => ({ order: moved(arranged(usual, s.order), from, id, behind) }));
    },
    onDragEnd: end,
  });
  return <>{[...entries].sort((a, b) => places.indexOf(a.id) - places.indexOf(b.id)).map(({ id, ...e }) => <Item key={id} {...e} move={moveOf(id)} />)}</>;
}

/** All views and labels. Folded in, it keeps their signs, which do the same as before. */
export function Sidebar() {
  const d = useDesk();
  const { x, view, go, has, session, tasks, today } = d;
  const { drop } = d.do;
  const folded = !d.settings.sideLeft;
  const tip = (name: string) => (folded ? name : undefined);
  const plain = (kind: 'review' | 'week' | 'month' | 'board' | 'table' | 'flows', count?: number): Entry[] => (has[kind] ? [{ id: kind, name: x[kind], icon: kind, to: { kind }, on: view.kind === kind, count }] : []);
  const inArea = (name: string) => tasks.filter((t) => isOpen(t) && t.areas.includes(name)).length;
  const labels = [...d.usedProjects, ...(tasks.some((t) => !t.project && isOpen(t)) ? [undefined] : [])];
  const { clean } = d.settings;
  const inHeading = clean && !folded;
  const addLabel = <button class={inHeading ? 'addarea addhere' : 'addarea'} title={inHeading ? x.newLabel : tip(x.newLabel)} onClick={() => d.setDialog({ kind: 'label' })}><Icon name="add" /><Name>{x.newLabel}</Name></button>;
  const views: Entry[] = [
    { id: 'today', name: x.today, icon: 'today', to: { kind: 'day', day: today }, on: view.kind === 'day', count: d.active.filter((t) => bucketOf(t, today) === today).length, mark: 'today', drop: ['today', drop.onDay(today)] },
    ...plain('review', d.review.length),
    ...(has.waiting ? [{ id: 'waiting', name: x.waiting, icon: 'waiting', to: { kind: 'waiting' }, on: view.kind === 'waiting', count: d.waiting.length, mark: 'waiting', drop: ['waiting', drop.onWaiting] } satisfies Entry] : []),
    ...plain('week'), ...plain('month'), ...plain('board'), ...plain('table'), ...plain('flows'),
    { id: 'done', name: x.done, icon: 'done', to: { kind: 'done' }, on: view.kind === 'done', drop: ['done', drop.onStatus('done')] },
    ...d.settings.own.map((name): Entry => ({ id: `area:${name}`, name, icon: 'area', to: { kind: 'area', name }, on: view.kind === 'area' && view.name === name, count: inArea(name), drop: [`area-${name}`, drop.onArea(name)] })),
  ];
  return (
    <nav class={folded ? 'folded' : ''} aria-label={x.views}>
      {d.demo && <p class="demo">{x.demoFolder}<button onClick={session.back ?? session.leave}>{session.back ? x.backToFolder : x.pick}</button></p>}
      <Movable entries={views} />
      {/* The settings have it, too. */}
      {!clean && <button class="addarea" title={tip(x.newArea)} onClick={() => d.setDialog({ kind: 'area' })}><Icon name="add" /><Name>{x.newArea}</Name></button>}
      {has.projects && <>
        <h2><Name>{x.projects}</Name></h2>
        {inHeading && addLabel}
        <Movable entries={labels.map((name) => ({ id: `label:${name ?? ''}`, name: name ?? x.noProject, color: d.color(name), to: { kind: 'project', name }, on: view.kind === 'project' && view.name === name, drop: [`label-${name}`, drop.onLabel(name)] }))} />
        {!inHeading && addLabel}
      </>}
      <div class="foot">
        {d.offline && <p class="late" role="alert">{x.readFail}</p>}
        {d.update.kind === 'newer' && <button class="new" onClick={() => shell.openReleases()}>{x.newVersion(d.update.version)}</button>}
        {(d.outside.length > 0 || view.kind === 'outside') && <Item name={x.outsideView} icon="outside" to={{ kind: 'outside' }} on={view.kind === 'outside'} count={d.outside.length} />}
        {d.store.problems.length > 0 && <button class="warn" onClick={() => d.setDialog({ kind: 'problems' })}>{x.problems(d.store.problems.length)}</button>}
        {!has.waiting && d.waiting.length > 0 && <button class="more" onClick={() => go({ kind: 'waiting' })}>{x.hiddenIn(d.waiting.length, x.waiting)}</button>}
        <Item name={x.trash} icon="trash" to={{ kind: 'trash' }} on={view.kind === 'trash'} drop={['trash', drop.onTrash]} />
        {!clean && <button title={tip(x.allCommands)} onClick={d.showCommands}><Icon name="commands" /><Name>{x.allCommands}</Name>{d.key('commands') && <Key>{d.key('commands')}</Key>}</button>}
        <button title={tip(x.settings)} onClick={() => d.setDialog({ kind: 'settings' })}><Icon name="settings" /><Name>{x.settings}</Name></button>
      </div>
    </nav>
  );
}

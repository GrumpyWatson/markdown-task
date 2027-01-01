import type { ComponentChildren } from 'preact';
import { bucketOf, isOpen } from '../../core/task';
import { shell } from '../native';
import { Icon, type IconName } from '../icons';
import { Dot, Key } from '../parts/basics';
import { useDesk } from './desk';
import { FoldIn } from './fold';
import type { Held } from './use-drag';
import type { View } from './views';

interface ItemProps {
  name: ComponentChildren;
  icon?: IconName;
  to: View;
  on: boolean;
  count?: number;
  mark?: string;
  /** what happens to something that is dropped here, and the name of this place */
  drop?: [place: string, use: (h: Held) => unknown];
}

function Item({ name, icon, to, on, count, mark, drop }: ItemProps) {
  const { drag, go } = useDesk();
  return (
    <button data-nav={mark} aria-pressed={on} class={drop && drag.over === drop[0] ? 'over' : ''} onClick={() => go(to)} {...(drop && drag.zone(...drop))}>
      {icon && <Icon name={icon} />}{name}{count !== undefined && <span class="n">{count || ''}</span>}
    </button>
  );
}

export function Sidebar() {
  const d = useDesk();
  const { x, view, go, has, session, tasks, today } = d;
  const { drop } = d.do;
  const plain = (kind: 'review' | 'week' | 'month' | 'board' | 'table' | 'flows', count?: number) => has[kind] && <Item name={x[kind]} icon={kind} to={{ kind }} on={view.kind === kind} count={count} />;
  const inArea = (name: string) => tasks.filter((t) => isOpen(t) && t.areas.includes(name)).length;
  const labels = [...d.usedProjects, ...(tasks.some((t) => !t.project && isOpen(t)) ? [undefined] : [])];
  return (
    <nav aria-label={x.views}>
      {d.demo && <p class="demo">{x.demoFolder}<button onClick={session.back ?? session.leave}>{session.back ? x.backToFolder : x.pick}</button></p>}
      <Item name={x.today} icon="today" to={{ kind: 'day', day: today }} on={view.kind === 'day'} count={d.active.filter((t) => bucketOf(t, today) === today).length} mark="today" drop={['today', drop.onDay(today)]} />
      {plain('review', d.review.length)}
      {has.waiting && <Item name={x.waiting} icon="waiting" to={{ kind: 'waiting' }} on={view.kind === 'waiting'} count={d.waiting.length} mark="waiting" drop={['waiting', drop.onWaiting]} />}
      {plain('week')}
      {plain('month')}
      {plain('board')}
      {plain('table')}
      {plain('flows')}
      {d.settings.own.map((name) => <Item key={`area-${name}`} name={name} icon="area" to={{ kind: 'area', name }} on={view.kind === 'area' && view.name === name} count={inArea(name)} drop={[`area-${name}`, drop.onArea(name)]} />)}
      <button class="addarea" onClick={() => d.setDialog({ kind: 'area' })}><Icon name="add" />{x.newArea}</button>
      {has.projects && <>
        <h2>{x.projects}</h2>
        {labels.map((name) => <Item key={`label-${name}`} name={<><Dot color={d.color(name)} />{name ?? x.noProject}</>} to={{ kind: 'project', name }} on={view.kind === 'project' && view.name === name} drop={[`label-${name}`, drop.onLabel(name)]} />)}
      </>}
      <div class="foot">
        {d.offline && <p class="late" role="alert">{x.readFail}</p>}
        {d.update.kind === 'newer' && <button class="new" onClick={() => shell.openReleases()}>{x.newVersion(d.update.version)}</button>}
        {(d.outside.length > 0 || view.kind === 'outside') && <Item name={x.outsideView} icon="outside" to={{ kind: 'outside' }} on={view.kind === 'outside'} count={d.outside.length} />}
        {d.store.problems.length > 0 && <button class="warn" onClick={() => d.setDialog({ kind: 'problems' })}>{x.problems(d.store.problems.length)}</button>}
        {!has.waiting && d.waiting.length > 0 && <button onClick={() => go({ kind: 'waiting' })}>{x.hiddenIn(d.waiting.length, x.waiting)}</button>}
        <Item name={x.trash} icon="trash" to={{ kind: 'trash', done: false }} on={view.kind === 'trash'} />
        {!d.settings.clean && <button onClick={d.showCommands}><Icon name="commands" />{x.allCommands}{d.key('commands') && <Key>{d.key('commands')}</Key>}</button>}
        <div class="lastrow">
          <button onClick={() => d.setDialog({ kind: 'settings' })}><Icon name="settings" />{x.settings}</button>
          <FoldIn side="left" />
        </div>
      </div>
    </nav>
  );
}

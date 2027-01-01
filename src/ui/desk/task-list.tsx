import { addDays } from '../../core/dates';
import { single } from '../dom';
import { sampleFiles } from '../folders';
import { BigTick } from '../icons';
import { Choice } from '../parts/basics';
import { PURGE, saveMarks } from '../settings';
import { type Desk, useDesk } from './desk';
import { TaskRow } from './task-row';

/** Empties the trash, now or automatically. */
function PurgeBar() {
  const d = useDesk();
  const { x, purge } = d;
  const setDays = (days: number) => {
    const files = days ? d.store.expired(addDays(d.today, -days)) : [];
    // Old files would disappear at once, so that is asked first.
    if (files.length) { d.setDialog({ kind: 'purge', files, days }); d.redraw(); } else purge.setDays(days);
  };
  return (
    <div class="purgebar">
      {d.deleted.length > 0 && <button class="btn danger" onClick={() => d.setDialog({ kind: 'purge', files: d.deleted })}>{x.purgeAll}</button>}
      <Choice label={x.purgeAuto} value={purge.days} set={setDays} options={PURGE.map((n) => [n, x.purgeAfter(n)] as const)} />
    </div>
  );
}

function GoneFlows() {
  const d = useDesk();
  const { x, store } = d;
  return <>{store.goneFlows.map((f) => (
    <div key={f.file} class="row goneflow">
      <span class="name">{f.name}</span><span class="muted">{x.flowKind}</span>
      <button class="btn restore" onClick={single(() => void d.act(() => store.restoreFlow(f), x.reopened))}>{x.restore}</button>
      {d.purge.able && <button class="link late" onClick={() => d.setDialog({ kind: 'purge', files: [f.file!] })}>{x.purge}</button>}
    </div>
  ))}</>;
}

const emptyText = ({ x, view, settings }: Desk) => (settings.clean ? x.emptyTrash : ({
  trash: x.emptyTrash, outside: x.emptyOutside, review: x.emptyReview, area: x.emptyArea, waiting: x.emptyWaiting, project: x.emptyProject,
} as Partial<Record<typeof view.kind, string>>)[view.kind] ?? x.emptyDay);

export function TaskList({ glide }: { glide: { current: HTMLDivElement | null } }) {
  const d = useDesk();
  const { x, view, list, store, today } = d;
  const inTrash = view.kind === 'trash' && !view.done && !d.searching;
  const allDone = view.kind === 'day' && view.day === today && list.length > 0 && list.every((t) => t.status === 'done');
  const nothing = !list.length && !(inTrash && store.goneFlows.length > 0);
  const fill = async () => {
    for (const [name, text] of Object.entries(sampleFiles(today, d.lang))) await store.folder.create(name, text);
    await store.refresh();
    if (d.folderName) saveMarks(d.folderName, store.marks());
    d.redraw();
  };
  return (
    <div class="list" ref={glide} {...d.drag.zone('list', d.do.drop.at(list.length))}>
      {inTrash && d.purge.able && <PurgeBar />}
      {list.map((t, i) => <TaskRow key={t.file} t={t} index={i} />)}
      {inTrash && <GoneFlows />}
      {allDone && <div class="finished" role="status"><BigTick /><b>{x.allDone}</b></div>}
      {nothing && <p class="muted empty">{emptyText(d)}</p>}
      {!d.tasks.length && !store.problems.length && !d.demo && <button class="btn" onClick={() => void fill()}>{x.fill}</button>}
    </div>
  );
}

import { Key } from '../parts/basics';
import { Coach } from '../parts/coach';
import { commandList } from './command-list';
import { DeskContext, type DeskProps, useDeskState } from './desk';
import { SidePanel } from './details';
import { Dialogs } from './dialogs';
import { Edge, FoldedEdge, Rail, columnWidths } from './fold';
import { useKeyboard } from './keyboard';
import { Middle } from './middle';
import { Sidebar } from './sidebar';
import type { Toast } from './use-actions';
import type { Texts } from '../i18n';

const Notice = ({ x, toast }: { x: Texts; toast: Toast }) => (
  <div class="toast" role="status">
    <p>{toast.text}</p>
    {toast.key && <span class="tipkey">{x.faster}<Key>{toast.key}</Key></span>}
    {toast.undo && <button onClick={toast.undo}>{x.undo}</button>}
  </div>
);

/** The large window once a folder is open. */
export function DeskWindow(props: DeskProps) {
  const d = useDeskState(props);
  const commands = commandList(d);
  useKeyboard(d, commands, d.byKey);
  const endLesson = () => { d.endLesson(); d.change({ practised: true }); d.session.back?.(); };
  return (
    <DeskContext.Provider value={d}>
      <div class={d.settings.sideLeft ? 'app' : 'app wide'} style={columnWidths(d.settings)}>
        <Sidebar />
        {d.settings.sideLeft ? <Edge side="left" /> : <FoldedEdge />}
        <Middle />
        {d.panel.open ? <><Edge side="right" /><SidePanel /></> : d.panel.fits && <Rail />}
        {d.toast && <Notice x={d.x} toast={d.toast} />}
        {d.lesson !== undefined && !d.dialog && <Coach x={d.x} own={d.settings.keys} step={d.lesson} stop={endLesson} />}
        <Dialogs commands={commands} />
      </div>
    </DeskContext.Provider>
  );
}

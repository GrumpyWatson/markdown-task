import { addDays, monday } from '../../core/dates';
import type { Flow, NewFlow } from '../../core/flows';
import type { Conflict } from '../../core/store';
import type { Task } from '../../core/task';
import { Modal } from '../parts/basics';
import type { Command } from '../parts/commands';
import { Commands } from '../parts/commands';
import { AreaForm, FlowForm, LabelForm, sameName } from '../parts/forms';
import { LeftOvers, Recap } from '../parts/rounds';
import { freshColor, labelColor } from '../theme';
import { useDesk } from './desk';
import { type Group, SettingsDialog } from './settings-dialog';

export type Dialog =
  | { kind: 'commands' | 'left' | 'recap' | 'area' | 'problems' }
  | { kind: 'label'; /** the one that gets it */ task?: Task }
  | { kind: 'settings'; open?: Group }
  | { kind: 'flow'; start: NewFlow; /** the one that is changed */ flow?: Flow }
  | { kind: 'purge'; files: string[]; /** also from now on, after this many days */ days?: number }
  | { kind: 'nest'; task: Task; target: Task }
  | { kind: 'conflict'; error: Conflict; force: () => void };

/** The dialog that is open, if there is one. */
export function Dialogs({ commands }: { commands: Command[] }) {
  const d = useDesk();
  const { x, lang, dialog, today, setDialog, settings } = d;
  const close = () => setDialog(undefined);
  /** Closes the dialog and then does something. */
  const then = (job: () => unknown) => () => { close(); job(); };
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'left': return <Modal label={x.leftOver} close={close}><LeftOvers x={x} lang={lang} tasks={d.left} decide={d.do.decideLeft} close={close} /></Modal>;
    case 'recap': {
      const start = d.view.kind === 'week' && d.weekStart < today ? d.weekStart : monday(today);
      return <Modal label={x.recap} close={close}><Recap x={x} lang={lang} tasks={d.tasks} start={start} today={today} copied={then(() => d.say(x.copied))} close={close} /></Modal>;
    }
    case 'area': return (
      <Modal label={x.newArea} close={close}>
        <AreaForm x={x} taken={[...settings.own, ...d.projects]} close={close} save={(name) => { close(); d.change((s) => ({ own: [...s.own, name] })); d.go({ kind: 'area', name }); }} />
      </Modal>
    );
    case 'label': {
      const { task } = dialog;
      // A label that is only out of sight comes back instead of a second one like it.
      const known = (name: string) => d.projects.find((p) => sameName(p, name));
      const color = (name: string) => { const old = known(name); return old ? labelColor(old, settings.colors, d.projects) : freshColor(settings.colors, d.projects); };
      const save = (typed: string, chosen: string) => {
        const name = known(typed) ?? typed;
        close();
        d.addLabel(name, chosen);
        if (task) void d.act((f) => d.store.setProject(task, name, f), x.project);
        else d.go({ kind: 'project', name });
      };
      return <Modal label={x.newLabel} close={close}><LabelForm x={x} taken={task ? settings.own : [...settings.own, ...d.usedProjects]} color={color} save={save} close={close} /></Modal>;
    }
    case 'flow': {
      const { flow, start } = dialog;
      return (
        <Modal label={flow?.name ?? x.newFlow} close={close}>
          <FlowForm x={x} start={start} change={!!flow} close={close} save={(to) => { close(); d.go({ kind: 'flows' }); void d.do.saveFlow(to, flow); }} />
        </Modal>
      );
    }
    case 'commands': return <Modal label={x.allCommands} close={close}><h2>{x.allCommands}</h2><Commands x={x} list={commands} own={settings.keys} setOwn={(keys) => d.change({ keys })} close={close} /></Modal>;
    case 'settings': return <SettingsDialog open={dialog.open} close={close} />;
    case 'purge': {
      const { files, days } = dialog;
      const purge = then(() => {
        if (days) d.purge.setDays(days);
        void d.purge.run(files, days ? addDays(today, -days) : undefined);
      });
      return (
        <Modal label={x.purge} close={close}>
          <h2>{x.purgeAsk(files.length)}</h2><p>{days ? `${x.purgeNow(files.length, days)} ` : ''}{x.purgeText}</p>
          <div class="acts"><button class="btn danger" onClick={purge}>{x.purge}</button><button class="btn" onClick={close}>{x.cancel}</button></div>
        </Modal>
      );
    }
    case 'nest': {
      const { task, target } = dialog;
      return (
        <Modal label={x.nestTitle} close={close}>
          <h2>{x.nestTitle}</h2><p>{x.nestText(task.title, target.title)}</p>
          <div class="acts"><button class="btn main" onClick={() => void d.do.nest(task, target, true)}>{x.nestYes}</button><button class="btn" onClick={close}>{x.no}</button></div>
        </Modal>
      );
    }
    case 'conflict': {
      const { error, force } = dialog;
      return (
        <Modal label={x.conflictTitle} close={close}>
          <h2>{x.conflictTitle}</h2><p>{x.conflictText}</p>
          <div class="ver">
            <button onClick={then(force)}><b>{x.mine}</b>{error.mine || x.empty}</button>
            <button onClick={close}><b>{x.theirs}</b>{error.theirs || x.empty}</button>
          </div>
        </Modal>
      );
    }
    case 'problems': {
      const { problems } = d.store;
      return (
        <Modal label={x.problems(problems.length)} close={close}>
          <h2>{x.problems(problems.length)}</h2><p>{x.problemsText}</p>
          <ul class="problems">{problems.map((p) => <li key={p.file}><b>{x.reasons[p.reason]}</b><br />{p.file}</li>)}</ul>
          <div class="acts"><button class="btn" onClick={close}>{x.close}</button></div>
        </Modal>
      );
    }
  }
}

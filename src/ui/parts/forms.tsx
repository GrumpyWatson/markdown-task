import { useState } from 'preact/hooks';
import type { NewFlow } from '../../core/flows';
import { tagOf } from '../../core/quick-entry';
import type { Texts } from '../i18n';

const Buttons = ({ x, ready, close }: { x: Texts; ready: boolean; close: () => void }) => (
  <div class="acts"><button class="btn main" disabled={!ready}>{x.save}</button><button type="button" class="btn" onClick={close}>{x.cancel}</button></div>
);

export function FlowForm({ x, start, change, save, close }: { x: Texts; start: NewFlow; change: boolean; save: (f: NewFlow) => void; close: () => void }) {
  const [name, setName] = useState(start.name);
  const [summary, setSummary] = useState(start.summary);
  const [lines, setLines] = useState(start.steps.join('\n'));
  const flow: NewFlow = { name: name.trim(), summary: summary.trim(), steps: lines.split('\n').map((s) => s.trim()).filter(Boolean) };
  const ready = !!flow.name && flow.steps.length > 0;
  return (
    <form class="set" onSubmit={(e) => { e.preventDefault(); if (ready) save(flow); }}>
      <h2>{change ? x.editFlowTitle : x.newFlow}</h2>
      <label>{x.flowName}<input class="f" autofocus maxLength={100} value={name} onInput={(e) => setName(e.currentTarget.value)} /></label>
      <label>{x.flowWhen}<input class="f" value={summary} onInput={(e) => setSummary(e.currentTarget.value)} /></label>
      <label>{x.flowSteps}<textarea class="f" value={lines} onInput={(e) => setLines(e.currentTarget.value)} /></label>
      <Buttons x={x} ready={ready} close={close} />
    </form>
  );
}

export function AreaForm({ x, taken, save, close }: { x: Texts; taken: string[]; save: (name: string) => void; close: () => void }) {
  const [typed, setTyped] = useState('');
  const name = typed.replace(/\s+/g, ' ').trim();
  const tag = (s: string) => tagOf(s).toLowerCase();
  const used = taken.some((t) => tag(t) === tag(name));
  const ready = !!tagOf(name) && !used;
  return (
    <form class="set" onSubmit={(e) => { e.preventDefault(); if (ready) save(name); }}>
      <h2>{x.newArea}</h2><p>{x.newAreaText}</p>
      <label>{x.flowName}<input class="f" autofocus maxLength={24} value={typed} onInput={(e) => setTyped(e.currentTarget.value)} /></label>
      {used && <p class="late" role="alert">{x.areaTaken}</p>}
      <Buttons x={x} ready={ready} close={close} />
    </form>
  );
}

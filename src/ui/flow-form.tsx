import { useState } from 'preact/hooks';
import { tagOf } from '../core/quick-entry';
import type { Texts } from './i18n';

export interface FlowDraft { name: string; summary: string; steps: string[] }

export function FlowForm({ x, start, change, save, close }: { x: Texts; start: FlowDraft; change: boolean; save: (f: FlowDraft) => void; close: () => void }) {
  const [name, setName] = useState(start.name);
  const [summary, setSummary] = useState(start.summary);
  const [text, setText] = useState(start.steps.join('\n'));
  const steps = text.split('\n').map((s) => s.trim()).filter(Boolean);
  const ready = !!name.trim() && steps.length > 0;
  return (
    <form class="set" onSubmit={(e) => { e.preventDefault(); if (ready) save({ name: name.trim(), summary: summary.trim(), steps }); }}>
      <h2>{change ? x.editFlowTitle : x.newFlow}</h2>
      <label>{x.flowName}<input class="f" autofocus maxLength={100} value={name} onInput={(e) => setName(e.currentTarget.value)} /></label>
      <label>{x.flowWhen}<input class="f" value={summary} onInput={(e) => setSummary(e.currentTarget.value)} /></label>
      <label>{x.flowSteps}<textarea class="f" value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
      <div class="acts" style={{ marginTop: 0 }}><button class="btn main" disabled={!ready}>{x.save}</button><button type="button" class="btn" onClick={close}>{x.cancel}</button></div>
    </form>
  );
}

export function AreaForm({ x, taken, save, close }: { x: Texts; taken: string[]; save: (name: string) => void; close: () => void }) {
  const [name, setName] = useState('');
  const clean = name.replace(/\s+/g, ' ').trim();
  const used = taken.some((t) => tagOf(t).toLowerCase() === tagOf(clean).toLowerCase());
  const ready = !!tagOf(clean) && !used;
  return (
    <form class="set" onSubmit={(e) => { e.preventDefault(); if (ready) save(clean); }}>
      <h2>{x.newArea}</h2><p>{x.newAreaText}</p>
      <label>{x.flowName}<input class="f" autofocus maxLength={24} value={name} onInput={(e) => setName(e.currentTarget.value)} /></label>
      {used && <p class="late" role="alert">{x.areaTaken}</p>}
      <div class="acts" style={{ marginTop: 0 }}><button class="btn main" disabled={!ready}>{x.save}</button><button type="button" class="btn" onClick={close}>{x.cancel}</button></div>
    </form>
  );
}

import type { Flow } from '../../core/flows';
import { single } from '../dom';
import { useDesk } from './desk';

/** Step lists for work that is always the same. */
export function FlowList() {
  const d = useDesk();
  const { x } = d;
  const flow = (f: Flow) => (
    <section class="flow" key={f.file ?? `folder/${f.name}`}>
      <div><h2>{f.name}</h2><p class="muted">{f.summary}</p></div>
      <ol>{f.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      <div class="flowacts">
        <button class="btn main" onClick={single(() => d.do.startFlow(f))}>{x.startFlow}</button>
        <button class="btn" onClick={() => d.do.editFlow(f, f)}>{x.editFlow}</button>
        <button class="btn danger" onClick={single(() => d.do.removeFlow(f))}>{x.removeFlow}</button>
      </div>
    </section>
  );
  return (
    <div class="flows">
      {d.flows.map(flow)}
      {!d.flows.length && <p class="muted">{x.noFlows}</p>}
      {d.hiddenFlows > 0 && <button class="link wide" onClick={() => d.change({ hiddenFlows: [] })}>{x.showFlows(d.hiddenFlows)}</button>}
    </div>
  );
}

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Texts } from '../i18n';
import { type KeyMap, assign, keyFor, keyText, pressed, refuse } from '../keys';
import { Key } from './basics';

export interface Command {
  name: string;
  /** marks a command whose key can be changed */
  id?: string;
  /** the text of a key that is fixed */
  key?: string;
  /** cannot run right now */
  off?: boolean;
  run: () => unknown;
}

/** Every command with its key: to look keys up, to change them, and to run what has none. */
export function Commands({ x, list, own, setOwn, close }: { x: Texts; list: Command[]; own: KeyMap; setOwn: (k: KeyMap) => void; close: () => void }) {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  /** the command that waits for its new key */
  const [recording, setRecording] = useState<string>();
  const [said, setSaid] = useState('');
  const box = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const wanted = query.trim().toLowerCase();
  // Commands that cannot run stay visible at the end, so that their key can still be chosen.
  const hits = list.filter((c) => (!c.off || c.id) && c.name.toLowerCase().includes(wanted)).sort((a, b) => Number(!!a.off) - Number(!!b.off));
  const run = (c?: Command) => { if (c && !c.off) { close(); setTimeout(c.run, 0); } };
  const stop = (text = '') => { setRecording(undefined); setSaid(text); setTimeout(() => field.current?.focus(), 0); };

  useEffect(() => { box.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  useEffect(() => {
    if (!recording) return;
    const give = (key: string) => setOwn(assign(own, list.flatMap((c) => c.id ?? []), recording, key));
    const take = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const key = pressed(e);
      if (!key || e.repeat) return;
      if (key === 'escape') { stop(); return; }
      if (key === 'backspace' || key === 'delete') { give(''); stop(); return; }
      const no = refuse(key);
      if (no) { setSaid(no === 'taken' ? x.keyTaken : x.keyFixed); return; }
      const before = list.find((c) => c.id && c.id !== recording && keyFor(own, c.id) === key);
      give(key);
      stop(before && x.keyMoved(before.name));
    };
    addEventListener('keydown', take, true);
    return () => removeEventListener('keydown', take, true);
  }, [recording, own]);

  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); setAt((at + step + hits.length) % (hits.length || 1)); }
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(hits[at]); }
  };
  const keyButton = (id: string, name: string, key: string) => {
    const on = recording === id;
    const press = (e: MouseEvent) => { e.stopPropagation(); setSaid(''); setRecording(on ? undefined : id); };
    return <button class={`setkey${key ? '' : ' none'}${on ? ' on' : ''}`} aria-label={`${name}: ${key || x.keyNone}`} title={x.keysHint} onClick={press}>{on ? x.keyPress : key ? <Key>{key}</Key> : x.keyNone}</button>;
  };
  return (
    <>
      <input class="f" autofocus ref={field} value={query} aria-label={x.findCommand} placeholder={x.findCommand}
        role="combobox" aria-expanded="true" aria-controls="cmds" aria-activedescendant={hits[at] ? `cmd-${at}` : undefined}
        onInput={(e) => { setQuery(e.currentTarget.value); setAt(0); }} onKeyDown={onKeyDown} />
      <p class="small" role="status">{recording ? x.keyHelp : x.keysHint} {said}</p>
      <ul class="cmds" id="cmds" role="listbox" ref={box}>
        {hits.map((c, i) => (
          <li key={c.id ?? c.name} id={`cmd-${i}`} role="option" aria-selected={i === at} aria-disabled={!!c.off} class={c.off ? 'off' : ''} onClick={() => run(c)} onMouseMove={() => { if (at !== i) setAt(i); }}>
            <span>{c.name}</span>{c.id ? keyButton(c.id, c.name, keyText(keyFor(own, c.id))) : c.key && <Key>{c.key}</Key>}
          </li>
        ))}
        {!hits.length && <li class="muted">{x.noCommand}</li>}
      </ul>
      {Object.keys(own).length > 0 && <button class="link" onClick={() => { setOwn({}); stop(); }}>{x.keysReset}</button>}
    </>
  );
}

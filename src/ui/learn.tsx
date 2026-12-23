import { useEffect, useRef, useState } from 'preact/hooks';
import type { Texts } from './i18n';
import { type KeyMap, assign, ctrl, keyFor, keyText, mac, pressed, refuse } from './keys';

export { mac };

export type Cmd = 'done' | 'undo' | 'day' | 'new' | 'steps' | 'wait' | 'nest' | 'move' | 'prio' | 'commands';
export const KEYS: Record<Cmd, string> = { done: 'E', get undo() { return mac ? '⌘Z' : `${ctrl()}Z`; }, day: '1–5', new: 'N', steps: '→', wait: 'W', nest: 'U', move: mac ? '⌥↑↓' : 'Alt ↑↓', prio: 'P', commands: '?' };
/** The key as it is now, with the user's own choice. */
export const cmdKey = (own: KeyMap, c: Cmd) => (['new', 'done', 'wait', 'nest', 'prio', 'commands'].includes(c) ? keyText(keyFor(own, c)) : KEYS[c]);
export const LESSON: Cmd[] = ['done', 'undo', 'day', 'new', 'steps', 'commands'];

/** A round of practice: every card waits until the thing has really been done. */
export function Coach({ x, own, step, stop }: { x: Texts; own: KeyMap; step: number; stop: () => void }) {
  const cmd = LESSON[step];
  useEffect(() => {
    if (cmd) document.documentElement.dataset.coach = cmd;
    return () => { delete document.documentElement.dataset.coach; };
  }, [cmd]);
  return (
    <section class="coach" aria-live="polite" aria-label={x.practice}>
      <div class="dots" aria-hidden="true">{LESSON.map((c, i) => <i key={c} class={i < step ? 'past' : i === step ? 'now' : ''} />)}</div>
      <div class="card" key={step}>
        {cmd ? <><h2><kbd class="key">{cmdKey(own, cmd)}</kbd>{x.lesson[cmd]![0]}</h2><p>{/^[A-Z?]$/.test(KEYS[cmd]) && cmdKey(own, cmd) ? x.lesson[cmd]![1]!.replace(new RegExp(`(^|\\s)${KEYS[cmd].replace('?', '\\?')}(?=[\\s,.]|$)`), (_, s: string) => s + cmdKey(own, cmd)) : x.lesson[cmd]![1]}</p></> : <><h2>{x.lessonDone}</h2><p>{x.lessonDoneText}</p></>}
      </div>
      <button class={cmd ? 'link' : 'btn main'} onClick={stop}>{cmd ? x.skip : x.start}</button>
    </section>
  );
}

/** `id` marks a command whose key can be changed; `key` is the text of a fixed one. */
export interface Command { name: string; id?: string; key?: string; run: () => void; off?: boolean }

/** Every command with its key. Doubles as a way to run them without knowing the key, and to choose keys. */
export function Commands({ x, list, own, setOwn, close }: { x: Texts; list: Command[]; own: KeyMap; setOwn: (k: KeyMap) => void; close: () => void }) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const [record, setRecord] = useState<string>();
  const [said, setSaid] = useState('');
  const body = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // Commands that cannot run right now stay visible, so that their key can still be chosen.
  const hits = list.filter((c) => (!c.off || c.id) && c.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => Number(!!a.off) - Number(!!b.off));
  const ids = list.flatMap((c) => (c.id ? [c.id] : []));
  const run = (c?: Command) => { if (!c || c.off) return; close(); setTimeout(c.run, 0); };
  const end = (text = '') => { setRecord(undefined); setSaid(text); setTimeout(() => field.current?.focus(), 0); };
  useEffect(() => { body.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  useEffect(() => {
    if (!record) return;
    const take = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      const key = pressed(e);
      if (!key || e.repeat) return;
      if (key === 'escape') { end(); return; }
      if (key === 'backspace' || key === 'delete') { setOwn(assign(own, ids, record, '')); end(); return; }
      const no = refuse(key);
      if (no) { setSaid(no === 'taken' ? x.keyTaken : x.keyFixed); return; }
      const before = list.find((c) => c.id && c.id !== record && keyFor(own, c.id) === key);
      setOwn(assign(own, ids, record, key));
      end(before ? x.keyMoved(before.name) : '');
    };
    addEventListener('keydown', take, true);
    return () => removeEventListener('keydown', take, true);
  }, [record, own]);
  return (
    <>
      <input class="f" autofocus ref={field} value={q} aria-label={x.findCommand} placeholder={x.findCommand} role="combobox" aria-expanded="true" aria-controls="cmds" aria-activedescendant={hits[at] ? `cmd-${at}` : undefined}
        onInput={(e) => { setQ(e.currentTarget.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1)); }
          if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(hits[at]); }
        }} />
      <p class="small" role="status">{record ? x.keyHelp : x.keysHint} {said}</p>
      <ul class="cmds" id="cmds" role="listbox" ref={body}>
        {hits.map((c, i) => {
          const key = c.id ? keyText(keyFor(own, c.id)) : c.key;
          return <li key={c.id ?? c.name} id={`cmd-${i}`} role="option" aria-selected={i === at} aria-disabled={!!c.off} class={c.off ? 'off' : ''} onClick={() => run(c)} onMouseMove={() => at !== i && setAt(i)}><span>{c.name}</span>
            {c.id ? <button class={`setkey${key ? '' : ' none'}${record === c.id ? ' on' : ''}`} aria-label={`${c.name}: ${key || x.keyNone}`} title={x.keysHint} onClick={(e) => { e.stopPropagation(); setSaid(''); setRecord(record === c.id ? undefined : c.id); }}>{record === c.id ? x.keyPress : key ? <kbd class="key">{key}</kbd> : x.keyNone}</button> : key && <kbd class="key">{key}</kbd>}</li>;
        })}
        {!hits.length && <li class="muted">{x.noCommand}</li>}
      </ul>
      {Object.keys(own).length > 0 && <button class="link" onClick={() => { setOwn({}); end(); }}>{x.keysReset}</button>}
    </>
  );
}

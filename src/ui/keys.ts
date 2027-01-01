/**
 * Keys of the large window. They are stored as `e`, `shift+e` or `mod+3`
 * and shown as `E`, `⇧E` and `⌘3` on a Mac, or `Ctrl 3` elsewhere.
 */
export const mac = /Mac/.test(navigator.platform);

export type KeyMap = Record<string, string>;
/** What has a key from the start. Every other command can be given one. */
export const DEFAULT_KEYS: KeyMap = { new: 'n', done: 'e', wait: 'w', nest: 'u', prio: 'p', remind: 'r', progress: 'a', 'go:day': 'h', commands: '?', discard: 'mod+backspace', sideLeft: 'mod+b', sideRight: 'mod+shift+b' };

export const keyFor = (own: KeyMap, id: string): string => own[id] ?? DEFAULT_KEYS[id] ?? '';

const NOT_A_KEY = new Set(['Shift', 'Meta', 'Control', 'Alt', 'AltGraph', 'CapsLock', 'Dead', 'Process', 'Unidentified']);

/** The key an event stands for, or undefined while only a modifier is held. */
export function pressed(e: KeyboardEvent): string | undefined {
  if (e.isComposing || NOT_A_KEY.has(e.key)) return undefined;
  const key = e.key.toLowerCase();
  const named = key.length > 1;
  // Option writes signs of its own on a Mac, and Alt Gr does elsewhere.
  if (e.altKey && (named || !mac)) return e.getModifierState('AltGraph') ? key : `alt+${key}`;
  const held = [
    (mac ? e.metaKey : e.ctrlKey) && 'mod',
    mac && e.ctrlKey && 'ctrl',
    // Shift is already part of a sign such as "?".
    e.shiftKey && (named || /^\p{L}$/u.test(key)) && 'shift',
  ];
  return [...held.filter(Boolean), key].join('+');
}

/** Used by the system, by text fields or by the app itself. */
const TAKEN = new Set(['q', 'w', 'h', 'm', 'c', 'v', 'x', 'a', 'z', 'shift+z', 'k', ',', ' '].map((k) => `mod+${k}`));
const FREE = [
  /^f([1-9]|1\d|2[0-4])$/,
  /^(mod|ctrl)\+(shift\+)?[^\s]$/,
  /^(shift\+)?\p{L}$/u,
  // Digits plan a day, arrows and Enter move around.
  /^[^\s\d\p{L}]$/u,
];
/** Why a key cannot be given to a command, or undefined if it can. */
export function refuse(key: string): 'taken' | 'fixed' | undefined {
  if (TAKEN.has(key)) return 'taken';
  return FREE.some((r) => r.test(key)) ? undefined : 'fixed';
}

/** The Ctrl key as it is labelled on the keyboards of the user's language. */
const ctrl = () => (document.documentElement.lang === 'de' ? 'Strg ' : 'Ctrl ');
export function keyText(key: string): string {
  const names: KeyMap = mac ? { mod: '⌘', ctrl: '⌃', shift: '⇧', alt: '⌥' } : { mod: ctrl(), ctrl: ctrl(), shift: '⇧ ', alt: 'Alt ' };
  // The last sign may itself be a plus.
  const [, held = '', last = ''] = /^((?:(?:mod|ctrl|shift|alt)\+)*)(.*)$/s.exec(key) ?? [];
  return held.split('+').map((h) => names[h] ?? '').join('') + (last === 'backspace' ? (mac ? '⌫' : '←') : last.toUpperCase());
}

/** Gives a key to a command and takes it from the one that had it. An empty key means none. */
export function assign(own: KeyMap, ids: string[], id: string, key: string): KeyMap {
  const next: KeyMap = { ...own, [id]: key };
  if (key) for (const other of new Set([...ids, ...Object.keys(DEFAULT_KEYS), ...Object.keys(own)])) if (other !== id && keyFor(own, other) === key) next[other] = '';
  // What equals the default need not be kept.
  return Object.fromEntries(Object.entries(next).filter(([i, k]) => k !== (DEFAULT_KEYS[i] ?? '')));
}

/** Things worth practising. The app counts how often each was used and offers its key now and then. */
export type Skill = 'done' | 'undo' | 'day' | 'new' | 'steps' | 'wait' | 'nest' | 'move' | 'prio' | 'commands';
export const ARROWS = mac ? '⌥' : 'Alt ';
export function skillKey(own: KeyMap, s: Skill): string {
  switch (s) {
    case 'undo': return keyText('mod+z');
    case 'day': return '1–5';
    case 'steps': return '→';
    case 'move': return `${ARROWS}↑↓`;
    default: return keyText(keyFor(own, s));
  }
}

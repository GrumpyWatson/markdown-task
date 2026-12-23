/** Keys of the large window. A key is written like `E`, `⇧E`, `⌘3` on a Mac or `Ctrl 3` elsewhere, and stored as `e`, `shift+e`, `mod+3`. */
export const mac = /Mac/.test(navigator.platform);

/** How the Ctrl key is called on the keyboards of the user's language. */
export const ctrl = () => (document.documentElement.lang === 'de' ? 'Strg ' : 'Ctrl ');

/** Every command whose key can be changed starts with one of these or none. */
export const DEFAULT_KEYS: Record<string, string> = { new: 'n', done: 'e', wait: 'w', nest: 'u', prio: 'p', remind: 'r', progress: 'a', 'go:day': 'h', commands: '?' };
export type KeyMap = Record<string, string>;
export const keyFor = (own: KeyMap, id: string): string => own[id] ?? DEFAULT_KEYS[id] ?? '';

/** The key a keyboard event stands for, or undefined while only a modifier is held. */
export function pressed(e: KeyboardEvent): string | undefined {
  if (['Shift', 'Meta', 'Control', 'Alt', 'AltGraph', 'CapsLock', 'Dead', 'Process', 'Unidentified'].includes(e.key) || e.isComposing) return undefined;
  const key = e.key.toLowerCase();
  // Shift is part of a sign such as "?", but worth naming for letters and function keys.
  const shift = e.shiftKey && (/^\p{L}$/u.test(key) || key.length > 1);
  const mod = mac ? e.metaKey : e.ctrlKey;
  const other = mac ? e.ctrlKey : false;
  // Option writes a sign of its own on a Mac, and Alt Gr does elsewhere.
  if (e.altKey && (key.length > 1 || !mac)) return e.getModifierState('AltGraph') ? key : `alt+${key}`;
  return `${mod ? 'mod+' : ''}${other ? 'ctrl+' : ''}${shift ? 'shift+' : ''}${key}`;
}

/** Used by the system, by text fields or by the app itself. */
const TAKEN = new Set(['mod+q', 'mod+w', 'mod+h', 'mod+m', 'mod+c', 'mod+v', 'mod+x', 'mod+a', 'mod+z', 'mod+shift+z', 'mod+k', 'mod+,', 'mod+ ']);
/** Why a key cannot be given to a command, or undefined if it can. */
export function refuse(key: string): 'fixed' | 'taken' | undefined {
  if (TAKEN.has(key)) return 'taken';
  if (/^f([1-9]|1\d|2[0-4])$/.test(key) || /^(mod\+|ctrl\+)(shift\+)?[^\s+]$/.test(key) || /^(mod\+|ctrl\+)(shift\+)?\+$/.test(key)) return undefined;
  if (/^(shift\+)?\p{L}$/u.test(key) || /^[^\s\d\p{L}]$/u.test(key)) return undefined;
  // Digits plan a day, arrows and Enter move around.
  return 'fixed';
}

export const keyText = (key: string): string => {
  const parts = key.split('+').filter(Boolean);
  const last = key.endsWith('+') ? '+' : parts.pop() ?? '';
  const names: Record<string, string> = mac ? { mod: '⌘', ctrl: '⌃', shift: '⇧', alt: '⌥' } : { mod: ctrl(), ctrl: ctrl(), shift: '⇧ ', alt: 'Alt ' };
  return parts.map((p) => names[p] ?? '').join('') + last.toUpperCase();
};

/** Gives a key to a command and takes it from the one that had it. An empty key means none. */
export function assign(own: KeyMap, ids: string[], id: string, key: string): KeyMap {
  const next = { ...own };
  if (key) for (const other of new Set([...ids, ...Object.keys(DEFAULT_KEYS), ...Object.keys(own)])) if (other !== id && keyFor(own, other) === key) next[other] = '';
  next[id] = key;
  // What equals the default need not be kept.
  for (const [i, k] of Object.entries(next)) if (k === (DEFAULT_KEYS[i] ?? '')) delete next[i];
  return next;
}

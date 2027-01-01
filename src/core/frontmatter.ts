import { type Document, type Node, type Scalar, type YAMLSeq, isMap, isScalar, isSeq, parseDocument } from 'yaml';

/**
 * Editing the YAML header of a note without touching anything else in it.
 *
 * YAML is parsed only to read values and to learn where they stand. An edit replaces
 * the characters of one field, and the result is read again: if any other field
 * came out different, the edit is refused.
 */

/** List entries may be anything YAML can hold. Those that stay are never written again. */
export type Value = string | number | boolean | readonly unknown[] | undefined;
export type Fields = Record<string, unknown>;

export class BrokenFile extends Error {
  constructor(readonly reason: 'no-frontmatter' | 'invalid-yaml') { super(reason); }
}

/** The header is written in a way that cannot be edited without changing something else. */
export class UnsafeEdit extends Error {}

export interface NoteParts {
  /** the line `---` that opens the header */
  open: string;
  /** everything between the two `---` lines */
  head: string;
  /** the line `---` that ends the header */
  close: string;
  body: string;
  eol: '\n' | '\r\n';
}

export function splitNote(text: string): NoteParts {
  const open = /^\uFEFF?---[ \t]*\r?\n/.exec(text)?.[0];
  const rest = open === undefined ? '' : text.slice(open.length);
  const end = /^---[ \t]*(?:\r?\n|$(?![^]))/m.exec(rest);
  if (open === undefined || !end) throw new BrokenFile('no-frontmatter');
  return { open, head: rest.slice(0, end.index), close: end[0], body: rest.slice(end.index + end[0].length), eol: text.includes('\r\n') ? '\r\n' : '\n' };
}

export const joinNote = (p: NoteParts) => p.open + p.head + p.close + p.body;

export function readFields(text: string): Fields {
  const doc = parseDocument(splitNote(text).head);
  const value: unknown = doc.errors.length ? [] : doc.toJS();
  if (value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new BrokenFile('invalid-yaml');
  return value as Fields;
}

const json = (v: unknown) => JSON.stringify(v ?? null);
const lineStart = (s: string, at: number) => s.lastIndexOf('\n', at - 1) + 1;
/** Just behind the line break of the line that `at` is in. */
const lineEnd = (s: string, at: number) => { const i = s.indexOf('\n', at); return i < 0 ? s.length : i + 1; };

/** The whole lines of one top-level field. All positions count from the start of `text`. */
interface Slot { from: number; to: number; text: string; keyEnd: number; value: Node | null; /** moves a position in the header into `text` */ at: (offset: number) => number }

function findSlot(head: string, key: string): Slot | undefined {
  const doc: Document = parseDocument(head, { keepSourceTokens: true });
  if (doc.contents === null) return undefined;
  if (!isMap(doc.contents) || doc.contents.flow) throw new UnsafeEdit(key);
  const pair = doc.contents.items.find((i) => String(isScalar(i.key) ? i.key.value : i.key) === key);
  if (!pair) return undefined;
  const name = (pair.key as Scalar).range!;
  const value = pair.value as Node | null;
  const from = lineStart(head, name[0]);
  // Comments and blank lines behind the value are not part of the field.
  const used = value?.range ? head.slice(0, value.range[1]).trimEnd().length : 0;
  const to = lineEnd(head, Math.max(name[1], used));
  return { from, to, text: head.slice(from, to), keyEnd: name[1] - from, value, at: (offset) => offset - from };
}

/** Fields whose values are words of our own, which read better without quotes. */
const BARE = new Set(['type', 'status', 'priority', 'due', 'scheduled', 'waitingSince', 'completedDate', 'dateCreated', 'dateModified']);
const writeScalar = (key: string, v: string | number | boolean) =>
  typeof v !== 'string' || (BARE.has(key) && /^[\w:.+-]+$/.test(v)) ? String(v) : JSON.stringify(v);
const writeEntry = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? v : JSON.stringify(v));
const writeField = (key: string, v: Exclude<Value, undefined>, eol: string) =>
  typeof v === 'object' ? `${key}:${eol}${v.map((x) => `  - ${writeEntry(x)}${eol}`).join('')}` : `${key}: ${writeScalar(key, v)}${eol}`;

// ---------- lists ----------

/** One entry of the new list: the old place it comes from, and whether it stays exactly as written there. */
interface Placed { value: unknown; from?: number; keep: boolean }
/** Old places of the new entries, for entries that look the same. */
export type Places = readonly (number | undefined)[];

function placeEntries(old: unknown[], values: readonly unknown[], where: Places = []): Placed[] {
  const free = new Set(old.keys());
  const placed = values.map((value, i): Placed => {
    const from = where[i] ?? [...free].find((k) => json(old[k]) === json(value));
    if (from === undefined) return { value, keep: false };
    free.delete(from);
    return { value, from, keep: true };
  });
  // A new entry takes over the line of the old one that stood there, with its comment.
  placed.forEach((p, i) => { if (!p.keep && free.delete(i)) p.from = i; });
  return placed;
}

const special = (n: Node) => !!n.anchor || !!n.tag?.startsWith('!');

function editFlowList(slot: Slot, seq: YAMLSeq<Node>, placed: Placed[]): string {
  const { text, at } = slot;
  const [from, to] = [at(seq.range![0]), at(seq.range![1])];
  const spans = seq.items.map((n) => [at(n.range![0]), at(n.range![1])] as const);
  // Between the entries only commas and space are allowed, or a comment would get lost.
  const edges = [from, ...spans.flat(), to];
  let gaps = '';
  for (let i = 0; i < edges.length; i += 2) gaps += text.slice(edges[i], edges[i + 1]);
  if (!/^\[[\s,]*\]$/.test(gaps)) throw new UnsafeEdit('list');
  if (placed.length === spans.length && placed.every((p, i) => p.from === i)) {
    return placed.reduceRight((s, p, i) => (p.keep ? s : s.slice(0, spans[i]![0]) + writeEntry(p.value) + s.slice(spans[i]![1])), text);
  }
  const entries = placed.map((p) => (p.keep ? text.slice(...spans[p.from!]!) : writeEntry(p.value)));
  return `${text.slice(0, from)}[${entries.join(', ')}]${text.slice(to)}`;
}

function editBlockList(slot: Slot, seq: YAMLSeq<Node>, placed: Placed[], eol: string): string {
  const { text, at } = slot;
  const token = seq.srcToken as { type?: string; items?: { start: { type: string; offset: number }[] }[] } | undefined;
  const dashes = (token?.type === 'block-seq' ? token.items ?? [] : []).flatMap((i) => i.start.filter((t) => t.type === 'seq-item-ind').map((t) => at(t.offset)));
  const starts = dashes.map((d) => lineStart(text, d));
  if (!starts.length || starts.length !== seq.items.length || new Set(starts).size !== starts.length || starts[0] === 0) throw new UnsafeEdit('list');

  // One chunk per entry, from its dash to the next one. Comment lines behind an entry belong to the list.
  const chunks = starts.map((start, i) => {
    const node = seq.items[i]!;
    const whole = text.slice(start, starts[i + 1] ?? text.length);
    const [a, b] = [at(node.range![0]) - start, at(node.range![1]) - start];
    const cut = whole[b - 1] === '\n' ? b : lineEnd(whole, Math.max(b, 0));
    return { node, whole, a, b, comments: whole.slice(cut) };
  });
  const head = text.slice(0, starts[0]);
  if (!placed.length) return head.replace(/^([^\n#]*?:)/, '$1 []') + chunks.map((c) => c.comments).join('');
  const dash = /^[ \t]*-[ \t]+/.exec(chunks[0]!.whole)?.[0] ?? '  - ';
  const lines = placed.map((p) => {
    if (p.from === undefined) return `${dash}${writeEntry(p.value)}${eol}`;
    const { node, whole, a, b } = chunks[p.from]!;
    if (p.keep) return whole;
    if (special(node) || whole.slice(a, b).includes('\n')) throw new UnsafeEdit('list');
    return whole.slice(0, a) + writeEntry(p.value) + whole.slice(b);
  });
  const used = new Set(placed.map((p) => p.from));
  return head + lines.join('') + chunks.filter((_, i) => !used.has(i)).map((c) => c.comments).join('');
}

function editList(slot: Slot, was: unknown, values: readonly unknown[], where: Places | undefined, eol: string): string {
  const { text, value: node, at } = slot;
  if (node === null || (isScalar(node) && node.value === null)) {
    const bare = lineEnd(text, 0) === text.length && !(node?.range && node.range[1] > node.range[0]);
    if (!bare) throw new UnsafeEdit('list');
    return text + values.map((v) => `  - ${writeEntry(v)}${eol}`).join('');
  }
  if (special(node)) throw new UnsafeEdit('list');
  if (isScalar(node)) {
    // `labels: One` is a list of one without brackets.
    if (String(node.type).startsWith('BLOCK')) throw new UnsafeEdit('list');
    const [a, b] = [at(node.range![0]), at(node.range![1])];
    const old = text.slice(a, b);
    const quoteless = node.type === 'PLAIN' && /[,[\]{}]/.test(old);
    const entries = values.map((v) => (json(v) === json(was) && !quoteless ? old : writeEntry(v)));
    return `${text.slice(0, a)}[${entries.join(', ')}]${text.slice(b)}`;
  }
  if (!isSeq(node) || !Array.isArray(was) || node.items.some((n) => !(n as Node | null)?.range)) throw new UnsafeEdit('list');
  const seq = node as YAMLSeq<Node>;
  const placed = placeEntries(was, values, where);
  return seq.flow ? editFlowList(slot, seq, placed) : editBlockList(slot, seq, placed, eol);
}

/** Comments inside a list that is about to go, as lines of their own. */
function commentsOf({ text, value, keyEnd, at }: Slot, eol: string): string {
  if (!isSeq(value)) return '';
  const behind = text.slice(value.flow ? at(value.range![1]) : keyEnd);
  const beside = /^[^#\n]*[ \t](#[^\r\n]*)/.exec(behind)?.[1];
  const own = text.slice(lineEnd(text, 0)).match(/^[ \t]*#[^\n]*\n?/gm) ?? [];
  return (beside ? beside + eol : '') + own.join('');
}

// ---------- fields ----------

function editScalar(slot: Slot, key: string, value: string | number | boolean, eol: string): string {
  const { text, value: node, at, keyEnd } = slot;
  const oneLine = lineEnd(text, 0) === text.length;
  const range = node?.range;
  if (oneLine && isScalar(node) && range && range[1] > range[0]) return text.slice(0, at(range[0])) + writeScalar(key, value) + text.slice(at(range[1]));
  if (oneLine && (node === null || (isScalar(node) && node.value === null))) {
    const colon = text.indexOf(':', keyEnd) + 1;
    return `${text.slice(0, colon)} ${writeScalar(key, value)}${text.slice(colon)}`;
  }
  return writeField(key, value, eol);
}

/** Sets one field, or removes it for `undefined` and an empty list. Returns the same text if nothing changes. */
export function setField(text: string, key: string, value: Value, { keepEmpty = false, where }: { keepEmpty?: boolean; where?: Places } = {}): string {
  const note = splitNote(text);
  const slot = findSlot(note.head, key);
  const remove = value === undefined || (Array.isArray(value) && !value.length && !keepEmpty);
  if (remove && !slot) return text;
  const before = readFields(text);
  if (!remove && slot && json(before[key]) === json(value)) return text;

  const put = (from: number, to: number, piece: string) => note.head.slice(0, from) + piece + note.head.slice(to);
  let head: string;
  if (!slot) {
    const at = findSlot(note.head, 'dateCreated')?.from ?? note.head.length;
    head = put(at, at, writeField(key, value!, note.eol));
  } else {
    const piece = remove ? commentsOf(slot, note.eol)
      : Array.isArray(value) ? editList(slot, before[key], value, where, note.eol)
        : editScalar(slot, key, value as string | number | boolean, note.eol);
    head = put(slot.from, slot.to, piece);
  }

  const out = joinNote({ ...note, head });
  let after: Fields;
  try { after = readFields(out); } catch { throw new UnsafeEdit(key); }
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const wanted = k === key ? (remove ? undefined : value) : before[k];
    if (json(after[k]) !== json(wanted)) throw new UnsafeEdit(k);
  }
  return out;
}

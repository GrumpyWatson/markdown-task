import { type Document, type Node, type Pair, type Scalar, type YAMLSeq, isMap, isScalar, isSeq, parseDocument } from 'yaml';

/**
 * Lossless editing of a Markdown file with YAML frontmatter.
 * YAML is only used to read values. Every edit replaces the lines of one field
 * or one step, so unknown fields, order, comments and text stay as they are.
 */
/** Entries of a list may be anything YAML can hold: those that stay are never written again. */
export type Value = string | number | boolean | readonly unknown[] | undefined;

export class BrokenFile extends Error {
  constructor(readonly reason: 'no-frontmatter' | 'invalid-yaml') {
    super(reason);
  }
}

/** The header is built in a way that cannot be edited without touching something else. */
export class UnsafeEdit extends Error {}

interface Parts { lines: string[]; close: number; eol: string }

function split(text: string): Parts {
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  const lines = text.split(/(?<=\n)/);
  if (!/^\uFEFF?---[ \t]*\r?\n?$/.test(lines[0] ?? '')) throw new BrokenFile('no-frontmatter');
  const close = lines.findIndex((l, i) => i > 0 && /^---[ \t]*\r?\n?$/.test(l));
  if (close < 0) throw new BrokenFile('no-frontmatter');
  return { lines, close, eol };
}

export function readFields(text: string): Record<string, unknown> {
  const { lines, close } = split(text);
  const doc = parseDocument(lines.slice(1, close).join(''));
  const value = doc.errors.length ? null : doc.toJS();
  if (doc.errors.length || (value !== null && (typeof value !== 'object' || Array.isArray(value)))) throw new BrokenFile('invalid-yaml');
  return (value ?? {}) as Record<string, unknown>;
}

interface Field { start: number; end: number; pair: Pair; offset: number }

/** Line range of a top-level field, without the blank lines and comments that follow it. */
function field(p: Parts, key: string): Field | undefined {
  const head = p.lines.slice(1, p.close).join('');
  const doc: Document = parseDocument(head, { keepSourceTokens: true });
  if (doc.contents === null) return undefined;
  if (!isMap(doc.contents) || doc.contents.flow) throw new UnsafeEdit(key);
  const pair = doc.contents.items.find((i) => String(isScalar(i.key) ? i.key.value : i.key) === key) as Pair<Scalar> | undefined;
  if (!pair) return undefined;
  const lineAt = (offset: number) => head.slice(0, offset).split('\n').length;
  const start = lineAt(pair.key.range![0]);
  const range = (pair.value as Scalar | null)?.range;
  const used = range ? head.slice(0, range[1]).trimEnd().length : 0;
  const offset = p.lines.slice(1, start).join('').length;
  return { start, end: Math.max(start, lineAt(used)) + 1, pair, offset };
}

const PLAIN = new Set(['status', 'priority', 'due', 'scheduled', 'waitingSince', 'completedDate', 'dateCreated', 'dateModified', 'type']);

const scalar = (key: string, v: string | number | boolean) =>
  typeof v === 'string' && !(PLAIN.has(key) && /^[\w:.+-]+$/.test(v)) ? JSON.stringify(v) : String(v);
const item = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? v : JSON.stringify(v));

const render = (key: string, v: Exclude<Value, undefined>, eol: string) =>
  typeof v === 'object' ? [`${key}:${eol}`, ...v.map((x) => `  - ${item(x)}${eol}`)] : [`${key}: ${scalar(key, v)}${eol}`];

/** What to do for every new entry: keep an old one, write over an old one, or add one. */
function matchEntries(old: unknown[], values: readonly unknown[], where?: readonly (number | undefined)[]): { from?: number; keep: boolean; value: unknown }[] {
  const free = new Set(old.keys());
  const out = values.map((value, at) => {
    const from = where?.[at] ?? [...free].find((i) => plain(old[i]) === plain(value));
    if (from !== undefined) free.delete(from);
    return { from, keep: from !== undefined, value };
  });
  return out.map((o, i) => (!o.keep && free.delete(i) ? { ...o, from: i } : o));
}

/** Changes a list entry by entry. Entries that stay keep their spelling and comments, comments between entries stay as well. */
function editList(p: Parts, f: Field, key: string, values: readonly unknown[], was: unknown, where?: readonly (number | undefined)[]): string[] {
  const text = p.lines.slice(f.start, f.end).join('');
  const node = f.pair.value as Node | null;
  const inside = (offset: number) => offset - f.offset;
  if (node === null || (isScalar(node) && node.value === null)) {
    // Nothing there yet, maybe with a comment behind the name of the field.
    if (f.end - f.start !== 1 || (node?.range && node.range[1] > node.range[0])) throw new UnsafeEdit(key);
    return [text, ...values.map((v) => `  - ${item(v)}${p.eol}`)];
  }
  const range = node.range!;
  if (node.anchor || node.tag?.startsWith('!')) throw new UnsafeEdit(key);
  if (isScalar(node)) {
    if (String(node.type).startsWith('BLOCK')) throw new UnsafeEdit(key);
    const old = text.slice(inside(range[0]), inside(range[1]));
    return [text.slice(0, inside(range[0])) + `[${values.map((v) => (plain(v) === plain(was) ? (node.type === 'PLAIN' && /[,[\]{}]/.test(old) ? item(v) : old) : item(v))).join(', ')}]` + text.slice(inside(range[1]))];
  }
  if (!isSeq(node) || !Array.isArray(was)) throw new UnsafeEdit(key);
  const seq = node as YAMLSeq<Node>;
  const plan = matchEntries(was, values, where);
  if (seq.items.some((n) => !n?.range)) throw new UnsafeEdit(key);
  if (seq.flow) {
    const [from, to] = [inside(range[0]), inside(range[1])];
    const own = seq.items.map((n) => text.slice(inside(n.range![0]), inside(n.range![1])));
    // Between the entries there may only be commas and space, or a comment would get lost.
    let between = '';
    seq.items.forEach((n, i) => { between += text.slice(i ? inside(seq.items[i - 1]!.range![1]) : from, inside(n.range![0])); });
    between += text.slice(seq.items.length ? inside(seq.items.at(-1)!.range![1]) : from, to);
    if (!/^\[[\s,]*\]$/.test(between)) throw new UnsafeEdit(key);
    if (plan.length === own.length && plan.every((o, i) => o.from === i)) {
      let out = text;
      for (const [i, o] of [...plan.entries()].reverse()) if (!o.keep) out = out.slice(0, inside(seq.items[i]!.range![0])) + item(o.value) + out.slice(inside(seq.items[i]!.range![1]));
      return [out];
    }
    return [text.slice(0, from) + `[${plan.map((o) => (o.keep ? own[o.from!]! : item(o.value))).join(', ')}]` + text.slice(to)];
  }
  // One piece per entry, from its dash to the next one.
  const token = seq.srcToken as { type?: string; items?: { start: { type: string; offset: number }[] }[] } | undefined;
  const dashes = (token?.items ?? []).flatMap((it) => it.start.filter((t) => t.type === 'seq-item-ind').map((t) => inside(t.offset)));
  if (token?.type !== 'block-seq' || dashes.length !== seq.items.length || !dashes.length) throw new UnsafeEdit(key);
  const lineStart = (offset: number) => text.lastIndexOf('\n', offset - 1) + 1;
  const starts = dashes.map(lineStart);
  if (new Set(starts).size !== starts.length || starts[0] === 0) throw new UnsafeEdit(key);
  const pieces = starts.map((at, i) => {
    const whole = text.slice(at, starts[i + 1] ?? text.length);
    const [a, b] = [inside(seq.items[i]!.range![0]) - at, inside(seq.items[i]!.range![1]) - at];
    // Lines with nothing but a comment after the entry belong to the list, not to the entry.
    const rest = whole.slice(Math.max(b, 0));
    const tail = /(?:^[ \t]*(?:#[^\n]*)?\r?\n)*$/m.exec(whole[b - 1] === '\n' ? rest : rest.replace(/^[^\n]*\n/, ''))?.[0] ?? '';
    return { whole, own: whole.slice(0, whole.length - tail.length), tail, a, b };
  });
  const indent = /^[ \t]*-[ \t]+/.exec(pieces[0]!.own)?.[0] ?? '  - ';
  const used = new Set(plan.flatMap((o) => (o.from === undefined ? [] : [o.from])));
  const head = text.slice(0, starts[0]);
  if (!values.length) return [head.replace(/^([^\n#]*?:)/, '$1 []'), ...pieces.map((x) => x.tail)];
  const lines = plan.map((o) => {
    if (o.keep) return pieces[o.from!]!.whole;
    if (o.from === undefined) return `${indent}${item(o.value)}${p.eol}`;
    const { whole, a, b } = pieces[o.from]!;
    if (seq.items[o.from]!.anchor || seq.items[o.from]!.tag?.startsWith('!') || whole.slice(a, b).includes('\n')) throw new UnsafeEdit(key);
    return whole.slice(0, a) + item(o.value) + whole.slice(b);
  });
  return [head, ...lines, ...pieces.filter((_, i) => !used.has(i)).map((x) => x.tail)];
}

const plain = (v: unknown) => JSON.stringify(v ?? null);

/** Comments of a list that is about to go, as lines of their own. */
function listComments(p: Parts, f: Field): string[] {
  const node = f.pair.value as Node | null;
  if (!isSeq(node)) return [];
  const [first = '', ...more] = p.lines.slice(f.start, f.end);
  const last = p.lines[f.end - 1]!;
  // Behind the name of the field, or behind the closing bracket.
  const at = node.flow ? node.range![1] - p.lines.slice(1, f.end - 1).join('').length : (f.pair.key as Scalar).range![1] - f.offset;
  const beside = /^[^#]*?[ \t](#[^\r\n]*)/.exec((node.flow ? last : first).slice(at));
  return [...(beside ? [beside[1]! + p.eol] : []), ...more.filter((l) => /^\s*#/.test(l))];
}

/**
 * Sets or removes one field. Refuses if any other field would change its value.
 * `where` names the old places of the new entries, for entries that look the same.
 */
export function setField(text: string, key: string, value: Value, { keepEmpty = false, where }: { keepEmpty?: boolean; where?: readonly (number | undefined)[] } = {}): string {
  const p = split(text);
  const f = field(p, key);
  const empty = value === undefined || (Array.isArray(value) && !value.length && !keepEmpty);
  if (empty && !f) return text;
  const was = readFields(text);
  if (!empty && f && plain(was[key]) === plain(value)) return text;
  if (empty) p.lines.splice(f!.start, f!.end - f!.start, ...listComments(p, f!));
  else if (!f) p.lines.splice(field(p, 'dateCreated')?.start ?? p.close, 0, ...render(key, value!, p.eol));
  else if (Array.isArray(value)) p.lines.splice(f.start, f.end - f.start, ...editList(p, f, key, value, was[key], where));
  else {
    const v = f.pair.value as Scalar | null;
    const line = p.lines[f.start]!;
    const to = value as string | number | boolean;
    const one = f.end - f.start === 1;
    if (one && isScalar(v) && v.range && v.range[1] > v.range[0]) {
      p.lines[f.start] = line.slice(0, v.range[0] - f.offset) + scalar(key, to) + line.slice(v.range[1] - f.offset);
    } else if (one && (v === null || (isScalar(v) && v.value === null))) {
      const colon = line.indexOf(':', (f.pair.key as Scalar).range![1] - f.offset) + 1;
      p.lines[f.start] = `${line.slice(0, colon)} ${scalar(key, to)}${line.slice(colon)}`;
    } else p.lines.splice(f.start, f.end - f.start, ...render(key, value!, p.eol));
  }
  const out = p.lines.join('');
  let is: Record<string, unknown>;
  try { is = readFields(out); } catch { throw new UnsafeEdit(key); }
  for (const k of new Set([...Object.keys(was), ...Object.keys(is)])) {
    if (k === key ? plain(is[k]) !== plain(empty ? undefined : value) : plain(was[k]) !== plain(is[k])) throw new UnsafeEdit(k);
  }
  return out;
}

// ---------- body ----------

export interface Step {
  text: string;
  done: boolean;
  /** indented lines that belong to the step */
  below?: string;
  /** set for steps nested below another one */
  level?: number;
}
interface StepLine extends Step { line: number; indent: number }

const STEP = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)\[([ xX])\]([ \t]+)([^\r\n]*?)([ \t]*\r?\n?)$/;

/** Tells for every line whether it is inside a code fence, by the CommonMark rules. */
function fenced(lines: string[]): boolean[] {
  let open: { char: string; size: number } | undefined;
  return lines.map((l) => {
    const m = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(l);
    if (open) {
      if (m && m[1]![0] === open.char && m[1]!.length >= open.size && !m[2]!.trim()) open = undefined;
      return true;
    }
    if (m && !(m[1]![0] === '`' && m[2]!.includes('`'))) { open = { char: m[1]![0]!, size: m[1]!.length }; return true; }
    return false;
  });
}

/** Lines [start, end) below a `## name` heading. Headings in code fences do not count. */
function section(p: Parts, name: string): [number, number] | undefined {
  let start = -1;
  const code = fenced(p.lines.slice(p.close + 1));
  for (let i = p.close + 1; i < p.lines.length; i++) {
    const l = p.lines[i]!;
    if (code[i - p.close - 1]) continue;
    if (start >= 0 && /^#{1,2}\s/.test(l)) return [start, i];
    if (start < 0 && new RegExp(`^##[ \\t]+${name}[ \\t]*\\r?\\n?$`, 'i').test(l)) start = i + 1;
  }
  return start < 0 ? undefined : [start, p.lines.length];
}

function stepLines(p: Parts): StepLine[] {
  const s = section(p, 'Steps');
  if (!s) return [];
  const out: StepLine[] = [];
  const code = fenced(p.lines.slice(p.close + 1));
  for (let i = s[0]; i < s[1]; i++) {
    const m = STEP.exec(p.lines[i]!);
    if (m && !code[i - p.close - 1]) out.push({ line: i, indent: m[1]!.length, text: m[6]!, done: m[4] !== ' ' });
  }
  return out;
}

export function readSteps(text: string): Step[] {
  const all = stepLines(split(text));
  const indents = [...new Set(all.map((s) => s.indent))].sort((a, b) => a - b);
  return all.map(({ text, done, indent }) => ({ text, done, ...(indents.indexOf(indent) ? { level: indents.indexOf(indent) } : {}) }));
}

/** An important step ends with " !", the same sign as in quick entry. */
export const stepLabel = (text: string) => { const important = /\s!$/.test(text); return { label: important ? text.replace(/\s+!$/, '') : text, important }; };

export class StepGone extends Error {}

/** The step may have moved since it was shown: same place first, then a unique match by text. */
function findStep(p: Parts, index: number, text: string): StepLine {
  const all = stepLines(p);
  if (all[index]?.text === text) return all[index]!;
  const same = all.filter((s) => s.text === text);
  if (same.length !== 1) throw new StepGone(text);
  return same[0]!;
}

export function toggleStep(text: string, index: number, stepText: string, done: boolean): string {
  const p = split(text);
  const s = findStep(p, index, stepText);
  p.lines[s.line] = p.lines[s.line]!.replace(STEP, (_, a, b, c, _x, e, f, g) => `${a}${b}${c}[${done ? 'x' : ' '}]${e}${f}${g}`);
  return p.lines.join('');
}

function ensureNewline(p: Parts) {
  const last = p.lines.length - 1;
  if (last >= 0 && p.lines[last] !== '' && !p.lines[last]!.endsWith('\n')) p.lines[last] += p.eol;
  if (p.lines[last] === '') p.lines.pop();
}

const indentOf = (l: string) => /^[ \t]*/.exec(l)![0].length;

/** End of the block a step starts: deeper lines, also after blank ones. */
function blockEnd(p: Parts, line: number, indent: number, limit: number): number {
  let end = line + 1;
  for (let i = end; i < limit; i++) {
    if (!p.lines[i]!.trim()) continue;
    if (indentOf(p.lines[i]!) <= indent) break;
    end = i + 1;
  }
  return end;
}

function dedent(lines: string[]): string {
  const min = Math.min(...lines.filter((l) => l.trim()).map(indentOf));
  return lines.map((l) => (l.trim() ? l.slice(min) : l)).join('').replace(/\r\n/g, '\n').trimEnd();
}

export function addSteps(text: string, steps: Step[]): string {
  if (!steps.length) return text;
  const p = split(text);
  ensureNewline(p);
  const add = steps.flatMap((s) => [
    `- [${s.done ? 'x' : ' '}] ${s.text.replace(/\s+/g, ' ').trim()}${p.eol}`,
    ...(s.below ? s.below.split('\n').map((l) => (l.trim() ? `  ${l}` : '') + p.eol) : []),
  ]);
  const s = section(p, 'Steps');
  const existing = stepLines(p);
  if (existing.length) {
    // After the last top-level step, so nested ones keep their parent.
    const top = Math.min(...existing.map((e) => e.indent));
    const last = existing.filter((e) => e.indent === top).at(-1)!;
    const at = blockEnd(p, last.line, last.indent, s![1]);
    p.lines.splice(at, 0, ...add);
  } else if (s) {
    let at = s[0];
    while (at < s[1] && !p.lines[at]!.trim()) at++;
    p.lines.splice(s[0], at - s[0], p.eol, ...add, ...(at < p.lines.length ? [p.eol] : []));
  } else {
    const notes = section(p, 'Notes');
    const at = notes ? notes[0] - 1 : p.lines.length;
    const gap = p.lines[at - 1]?.trim() ? [p.eol] : [];
    p.lines.splice(at, 0, ...gap, `## Steps${p.eol}`, p.eol, ...add, ...(at < p.lines.length ? [p.eol] : []));
  }
  return p.lines.join('');
}

/** Removes a step together with the lines indented below it, and returns those lines. */
export function removeStep(text: string, index: number, stepText: string): { text: string; step: Step } {
  const p = split(text);
  const s = findStep(p, index, stepText);
  const end = blockEnd(p, s.line, s.indent, section(p, 'Steps')![1]);
  const below = p.lines.splice(s.line, end - s.line).slice(1);
  return { text: p.lines.join(''), step: { text: s.text, done: s.done, ...(below.length ? { below: dedent(below) } : {}) } };
}

/** Without empty lines around it. The first line keeps its indent, which can mean code. */
const trimNotes = (s: string) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();

export function readNotes(text: string): string {
  const p = split(text);
  const s = section(p, 'Notes');
  return s ? trimNotes(p.lines.slice(s[0], s[1]).join('').replace(/\r\n/g, '\n')) : '';
}

/** A large heading would end the section, so the rest of the notes would vanish from view. */
export function cleanNotes(notes: string): string {
  const rows = trimNotes(notes.replace(/\r\n/g, '\n')).split('\n');
  const code = fenced(rows);
  return rows.map((l, i) => (code[i] ? l : l.replace(/^#{1,2}(?=\s)/, '###'))).join('\n');
}

export function setNotes(text: string, notes: string): string {
  const p = split(text);
  ensureNewline(p);
  const clean = cleanNotes(notes).replace(/\n/g, p.eol);
  const body = clean ? [p.eol, clean + p.eol] : [];
  const s = section(p, 'Notes');
  if (s) p.lines.splice(s[0], s[1] - s[0], ...body, ...(s[1] < p.lines.length ? [p.eol] : []));
  else p.lines.push(...(p.lines.at(-1)?.trim() ? [p.eol] : []), `## Notes${p.eol}`, ...body);
  return p.lines.join('');
}

export const bodyOf = (text: string): string => {
  const p = split(text);
  return p.lines.slice(p.close + 1).join('');
};

export const withBody = (text: string, body: string): string => {
  const p = split(text);
  return p.lines.slice(0, p.close + 1).join('') + body;
};

/** Marks a step as important or takes the mark away. */
export function markStep(text: string, index: number, stepText: string): string {
  const p = split(text);
  const s = findStep(p, index, stepText);
  const { label, important } = stepLabel(stepText);
  p.lines[s.line] = p.lines[s.line]!.replace(STEP, (_, a, b, c, x, e, _f, g) => `${a}${b}${c}[${x}]${e}${important ? label : `${label} !`}${g}`);
  return p.lines.join('');
}

/** Puts a step, with everything below it, before or after another one of the same level. */
export function arrangeStep(text: string, from: { index: number; text: string }, to: { index: number; text: string }, after: boolean): string {
  const p = split(text);
  const [a, b] = [findStep(p, from.index, from.text), findStep(p, to.index, to.text)];
  if (a.line === b.line || a.indent !== b.indent) return text;
  ensureNewline(p);
  const limit = section(p, 'Steps')![1];
  const [endA, endB] = [blockEnd(p, a.line, a.indent, limit), blockEnd(p, b.line, b.indent, limit)];
  const at = after ? endB : b.line;
  const block = p.lines.slice(a.line, endA);
  if (at > a.line) { p.lines.splice(at, 0, ...block); p.lines.splice(a.line, block.length); }
  else { p.lines.splice(a.line, block.length); p.lines.splice(at, 0, ...block); }
  return p.lines.join('');
}

/** Lines below a heading, without those inside code fences. */
export function sectionLines(text: string, name: string): string[] {
  const p = split(text);
  const s = section(p, name);
  if (!s) return [];
  const code = fenced(p.lines.slice(p.close + 1));
  return p.lines.slice(s[0], s[1]).filter((_, i) => !code[s[0] + i - p.close - 1]).map((l) => l.replace(/\r?\n$/, ''));
}

/** Adds a line at the end of a section. Undefined if the section does not exist. */
export function insertInSection(text: string, name: string, line: string): string | undefined {
  const p = split(text);
  ensureNewline(p);
  const s = section(p, name);
  if (!s) return undefined;
  let at = s[1];
  while (at > s[0] && !p.lines[at - 1]!.trim()) at--;
  p.lines.splice(at, 0, ...(at === s[0] ? [p.eol] : []), line + p.eol, ...(at === s[1] && at < p.lines.length ? [p.eol] : []));
  return p.lines.join('');
}

/** Replaces everything below a heading, or adds the section at the end. */
export function setSection(text: string, name: string, lines: string[]): string {
  const p = split(text);
  ensureNewline(p);
  const s = section(p, name);
  const body = [p.eol, ...lines.map((l) => l + p.eol)];
  if (s) p.lines.splice(s[0], s[1] - s[0], ...body, ...(s[1] < p.lines.length ? [p.eol] : []));
  else p.lines.push(...(p.lines.at(-1)?.trim() ? [p.eol] : []), `## ${name}${p.eol}`, ...body);
  return p.lines.join('');
}

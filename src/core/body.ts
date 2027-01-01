import { type NoteParts, joinNote, splitNote } from './frontmatter';

/** Editing the text below the header: sections, steps and notes. Only the lines concerned are replaced. */

export interface Step {
  text: string;
  done: boolean;
  /** indented lines that belong to the step */
  below?: string;
  /** set for steps nested below another one */
  level?: number;
}
interface StepLine extends Step { line: number; indent: number }

/** The step is no longer where it was shown. */
export class StepGone extends Error {}

const STEP = /^([ \t]*)((?:[-*+]|\d+[.)])[ \t]+)\[([ xX])\]([ \t]+)([^\r\n]*?)([ \t]*\r?\n?)$/;
const blank = (line: string) => !line.trim();
const indentOf = (line: string) => /^[ \t]*/.exec(line)![0].length;
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** For every line whether it is inside a code fence, by the rules of CommonMark. */
function fenced(lines: string[]): boolean[] {
  let fence = '';
  return lines.map((line) => {
    const [, marks = '', rest = ''] = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(line) ?? [];
    if (fence) {
      if (marks[0] === fence[0] && marks.length >= fence.length && blank(rest)) fence = '';
      return true;
    }
    if (marks && !(marks[0] === '`' && rest.includes('`'))) fence = marks;
    return !!fence;
  });
}

interface Section { /** the line of the heading */ heading: number; from: number; to: number }

class Page {
  lines: string[];
  readonly eol: string;
  constructor(private parts: NoteParts) {
    this.lines = parts.body ? parts.body.split(/(?<=\n)/) : [];
    this.eol = parts.eol;
  }
  static of = (text: string) => new Page(splitNote(text));
  toString = () => joinNote({ ...this.parts, body: this.lines.join('') });

  /** Makes sure that something can be added behind the last line. */
  open(): this {
    if (!this.parts.close.endsWith('\n')) this.parts = { ...this.parts, close: this.parts.close + this.eol };
    const last = this.lines.at(-1);
    if (last !== undefined && !last.endsWith('\n')) this.lines[this.lines.length - 1] = last + this.eol;
    return this;
  }
  /** An empty line, if there is none before this one. */
  gap = (at: number) => (at === 0 || !blank(this.lines[at - 1]!) ? [this.eol] : []);

  section(name: string): Section | undefined {
    const code = fenced(this.lines);
    const wanted = new RegExp(`^##[ \\t]+${name}[ \\t]*\\r?\\n?$`, 'i');
    const heading = this.lines.findIndex((l, i) => !code[i] && wanted.test(l));
    if (heading < 0) return undefined;
    const to = this.lines.findIndex((l, i) => i > heading && !code[i] && /^#{1,2}\s/.test(l));
    return { heading, from: heading + 1, to: to < 0 ? this.lines.length : to };
  }

  /** Replaces what is below a heading, or adds the section at the end. */
  putSection(name: string, body: string[]) {
    const s = this.section(name);
    const filled = body.length ? [this.eol, ...body] : [];
    if (s) this.lines.splice(s.from, s.to - s.from, ...filled, ...(s.to < this.lines.length ? [this.eol] : []));
    else this.lines.push(...this.gap(this.lines.length), `## ${name}${this.eol}`, ...filled);
  }

  steps(): StepLine[] {
    const s = this.section('Steps');
    if (!s) return [];
    const code = fenced(this.lines);
    const out: StepLine[] = [];
    for (let line = s.from; line < s.to; line++) {
      const m = code[line] ? null : STEP.exec(this.lines[line]!);
      if (m) out.push({ line, indent: m[1]!.length, text: m[5]!, done: m[3] !== ' ' });
    }
    return out;
  }
  /** The step may have moved since it was shown: the same place counts first, then a text that exists only once. */
  step(index: number, text: string): StepLine {
    const all = this.steps();
    if (all[index]?.text === text) return all[index]!;
    const same = all.filter((s) => s.text === text);
    if (same.length !== 1) throw new StepGone(text);
    return same[0]!;
  }
  /** Where the lines below a step end: everything deeper than the step, also behind empty lines. */
  endOf(step: StepLine): number {
    const limit = this.section('Steps')!.to;
    let end = step.line + 1;
    for (let i = end; i < limit; i++) {
      if (blank(this.lines[i]!)) continue;
      if (indentOf(this.lines[i]!) <= step.indent) break;
      end = i + 1;
    }
    return end;
  }
  rewrite(step: StepLine, to: { done?: boolean; text?: string }) {
    this.lines[step.line] = this.lines[step.line]!.replace(STEP, (_, indent, bullet, box, space, text, end) =>
      `${indent}${bullet}[${to.done === undefined ? box : to.done ? 'x' : ' '}]${space}${to.text ?? text}${end}`);
  }
}

// ---------- steps ----------

export function readSteps(text: string): Step[] {
  const all = Page.of(text).steps();
  const depths = [...new Set(all.map((s) => s.indent))].sort((a, b) => a - b);
  return all.map((s) => {
    const level = depths.indexOf(s.indent);
    return { text: s.text, done: s.done, ...(level ? { level } : {}) };
  });
}

/** An important step ends with " !", the same sign as in quick entry. */
export function stepLabel(text: string): { label: string; important: boolean } {
  const label = text.replace(/\s+!$/, '');
  return { label, important: label !== text };
}

export function toggleStep(text: string, index: number, stepText: string, done: boolean): string {
  const page = Page.of(text);
  page.rewrite(page.step(index, stepText), { done });
  return page.toString();
}

/** Marks a step as important, or takes the mark away. */
export function markStep(text: string, index: number, stepText: string): string {
  const page = Page.of(text);
  const { label, important } = stepLabel(stepText);
  page.rewrite(page.step(index, stepText), { text: important ? label : `${label} !` });
  return page.toString();
}

export function addSteps(text: string, steps: Step[]): string {
  if (!steps.length) return text;
  const page = Page.of(text).open();
  const { eol } = page;
  const added = steps.flatMap((s) => [
    `- [${s.done ? 'x' : ' '}] ${oneLine(s.text)}${eol}`,
    ...(s.below ? s.below.split('\n').map((l) => (blank(l) ? eol : `  ${l}${eol}`)) : []),
  ]);
  const gapAfter = (at: number) => (at < page.lines.length ? [eol] : []);
  const existing = page.steps();
  const section = page.section('Steps');
  if (existing.length) {
    // Behind the last step of the top level, so that nested ones keep their parent.
    const top = Math.min(...existing.map((s) => s.indent));
    page.lines.splice(page.endOf(existing.findLast((s) => s.indent === top)!), 0, ...added);
  } else if (section) {
    let text = section.from;
    while (text < section.to && blank(page.lines[text]!)) text++;
    page.lines.splice(section.from, text - section.from, eol, ...added, ...gapAfter(text));
  } else {
    const at = page.section('Notes')?.heading ?? page.lines.length;
    page.lines.splice(at, 0, ...page.gap(at), `## Steps${eol}`, eol, ...added, ...gapAfter(at));
  }
  return page.toString();
}

/** Takes a step out, together with the lines below it, and returns both. */
export function removeStep(text: string, index: number, stepText: string): { text: string; step: Step } {
  const page = Page.of(text);
  const step = page.step(index, stepText);
  const end = page.endOf(step);
  const below = page.lines.splice(step.line, end - step.line).slice(1);
  const indent = Math.min(...below.filter((l) => !blank(l)).map(indentOf));
  const inner = below.map((l) => (blank(l) ? l : l.slice(indent))).join('').replace(/\r\n/g, '\n').trimEnd();
  return { text: page.toString(), step: { text: step.text, done: step.done, ...(inner ? { below: inner } : {}) } };
}

/** Puts a step and everything below it before or after another step of the same level. */
export function arrangeStep(text: string, from: { index: number; text: string }, to: { index: number; text: string }, after: boolean): string {
  const page = Page.of(text);
  const [moved, target] = [page.step(from.index, from.text), page.step(to.index, to.text)];
  if (moved.line === target.line || moved.indent !== target.indent) return text;
  page.open();
  const end = page.endOf(moved);
  const at = after ? page.endOf(target) : target.line;
  const block = page.lines.splice(moved.line, end - moved.line);
  page.lines.splice(at > moved.line ? at - block.length : at, 0, ...block);
  return page.toString();
}

// ---------- notes and other sections ----------

/** Without empty lines around it. The first line keeps its indent, which can mean code. */
const trimLines = (s: string) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();

export function readNotes(text: string): string {
  const page = Page.of(text);
  const s = page.section('Notes');
  return s ? trimLines(page.lines.slice(s.from, s.to).join('').replace(/\r\n/g, '\n')) : '';
}

/** Large headings become smaller ones: they would end the section, and the rest of the notes would vanish from view. */
export function cleanNotes(notes: string): string {
  const lines = trimLines(notes.replace(/\r\n/g, '\n')).split('\n');
  const code = fenced(lines);
  return lines.map((l, i) => (code[i] ? l : l.replace(/^#{1,2}(?=\s)/, '###'))).join('\n');
}

export function setNotes(text: string, notes: string): string {
  const page = Page.of(text).open();
  const clean = cleanNotes(notes);
  page.putSection('Notes', clean ? [clean.replace(/\n/g, page.eol) + page.eol] : []);
  return page.toString();
}

export function setSection(text: string, name: string, lines: string[]): string {
  const page = Page.of(text).open();
  page.putSection(name, lines.map((l) => l + page.eol));
  return page.toString();
}

/** The lines below a heading, without those in code fences. */
export function sectionLines(text: string, name: string): string[] {
  const page = Page.of(text);
  const s = page.section(name);
  if (!s) return [];
  const code = fenced(page.lines);
  return page.lines.slice(s.from, s.to).filter((_, i) => !code[s.from + i]).map((l) => l.replace(/\r?\n$/, ''));
}

/** Adds a line at the end of a section. Undefined if there is no such section. */
export function insertInSection(text: string, name: string, line: string): string | undefined {
  const page = Page.of(text).open();
  const s = page.section(name);
  if (!s) return undefined;
  let at = s.to;
  while (at > s.from && blank(page.lines[at - 1]!)) at--;
  const more = at === s.to && at < page.lines.length;
  page.lines.splice(at, 0, ...(at === s.from ? [page.eol] : []), line + page.eol, ...(more ? [page.eol] : []));
  return page.toString();
}

export const bodyOf = (text: string): string => splitNote(text).body;
export const withBody = (text: string, body: string): string => joinNote({ ...splitNote(text), body });

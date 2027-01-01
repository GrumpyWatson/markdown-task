import { UnsafeEdit, insertInSection, readFields, sectionLines, setField, setSection } from './document';

/** A way of working that is used again and again: a note of type Procedure with a list under `## Steps`. */
export interface Flow {
  name: string;
  summary: string;
  steps: string[];
  /** set for flows made in the app: their file is next to the tasks and can be changed there */
  file?: string;
}
export type NewFlow = Omit<Flow, 'file'>;

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const numbered = (steps: string[]) => steps.map(tidy).filter(Boolean).map((s, i) => `${i + 1}. ${s}`);

export const isFlowNote = (fields: Record<string, unknown>) => String(fields.type).toLowerCase() === 'procedure';

export const flowText = (f: NewFlow): string =>
  `---\ntype: Procedure\ntitle: ${JSON.stringify(tidy(f.name))}\nsummary: ${JSON.stringify(tidy(f.summary))}\n---\n\n## Steps\n\n${numbered(f.steps).join('\n')}\n`;

export function changeFlow(text: string, f: NewFlow): string {
  const named = setField(setField(text, 'title', tidy(f.name)), 'summary', tidy(f.summary));
  return setSection(named, 'Steps', numbered(f.steps));
}

/** Undefined for other notes, for flows without steps, and for deleted ones unless they are asked for. */
export function parseFlow(name: string, text: string, evenHidden = false): Flow | undefined {
  try {
    const f = readFields(text);
    if (!isFlowNote(f) || (f.hidden === true && !evenHidden)) return undefined;
    const steps = sectionLines(text, 'Steps').flatMap((l) => /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(\S.*?)\s*$/.exec(l)?.[1] ?? []);
    return steps.length ? { name, summary: typeof f.summary === 'string' ? f.summary : '', steps } : undefined;
  } catch { return undefined; }
}

/** Adds one line to the ideas of a project, under `## Open` of its backlog. */
export function addIdea(text: string, idea: string): string {
  const out = insertInSection(text, 'Open', `- [ ] ${tidy(idea)}`);
  if (out === undefined) throw new UnsafeEdit('Open');
  return out;
}

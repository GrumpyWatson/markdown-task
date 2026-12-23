import { UnsafeEdit, insertInSection, readFields, sectionLines, setField, setSection } from './document';

/** A note of type Procedure with a list under `## Steps`. */
export interface Flow {
  name: string;
  summary: string;
  steps: string[];
  /** set for flows made in the app, which live in the task folder and can be changed there */
  file?: string;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const rows = (steps: string[]) => steps.map(clean).filter(Boolean).map((s, i) => `${i + 1}. ${s}`);

export const flowText = (f: Omit<Flow, 'file'>) =>
  `---\ntype: Procedure\ntitle: ${JSON.stringify(clean(f.name))}\nsummary: ${JSON.stringify(clean(f.summary))}\n---\n\n## Steps\n\n${rows(f.steps).join('\n')}\n`;

export const changeFlow = (text: string, f: Omit<Flow, 'file'>) =>
  setSection(setField(setField(text, 'title', clean(f.name)), 'summary', clean(f.summary)), 'Steps', rows(f.steps));

export function parseFlow(name: string, text: string, evenHidden = false): Flow | undefined {
  try {
    const f = readFields(text);
    if (String(f.type).toLowerCase() !== 'procedure' || (f.hidden === true && !evenHidden)) return undefined;
    const steps = sectionLines(text, 'Steps').flatMap((l) => {
      const m = /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(\S.*?)\s*$/.exec(l);
      return m ? [m[1]!] : [];
    });
    return steps.length ? { name, summary: typeof f.summary === 'string' ? f.summary : '', steps } : undefined;
  } catch { return undefined; }
}

/** Adds one line to the ideas of a project, under `## Open`. */
export function addIdea(text: string, idea: string): string {
  const out = insertInSection(text, 'Open', `- [ ] ${idea.replace(/\s+/g, ' ').trim()}`);
  if (out === undefined) throw new UnsafeEdit('Open');
  return out;
}

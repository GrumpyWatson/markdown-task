import type { Lang } from './i18n';
import { inLanguage } from './samples-en';
import type { FileInfo } from '../core/store';
import { newTaskText } from '../core/task';
import type { Surroundings } from '../core/brain-folder';
import { type Flow, parseFlow } from '../core/flows';
import { type Day, addDays, stripDays } from '../core/dates';

type Dir = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: string }): Promise<PermissionState>;
  requestPermission(o: { mode: string }): Promise<PermissionState>;
};
declare global { interface Window { showDirectoryPicker?(o: { id?: string; mode: string }): Promise<Dir> } }

/** A real folder, opened through the browser. Writing swaps in the finished file at once. */
export class DiskFolder implements Surroundings {
  projects: string[] = [];
  activeProjects: string[] = [];
  flows: Flow[] = [];
  private backlogs = new Map<string, FileSystemFileHandle>();
  private constructor(readonly root: Dir, private tasks: FileSystemDirectoryHandle, readonly label: string, private brain?: Dir) {}

  static async open(root: Dir): Promise<DiskFolder> {
    // Picking the whole brain works too: tasks/ is written, the rest is only read.
    const tasks = await root.getDirectoryHandle('tasks').catch(() => undefined);
    const f = new DiskFolder(root, tasks ?? root, tasks ? `${root.name}/tasks` : root.name, tasks ? root : undefined);
    if (f.brain) await f.readBrain(f.brain);
    return f;
  }

  async list(): Promise<FileInfo[]> {
    const jobs: Promise<FileInfo>[] = [];
    for await (const h of this.tasks.values()) {
      if (h.kind === 'file' && /\.md$/i.test(h.name)) {
        jobs.push((h as FileSystemFileHandle).getFile().then((x) => ({ name: h.name, version: `${x.lastModified}/${x.size}` }), () => ({ name: h.name, version: '?' })));
      }
    }
    return Promise.all(jobs);
  }
  async read(name: string) {
    const buf = await (await (await this.handle(name)).getFile()).arrayBuffer();
    // Strict and with BOM kept: a file that is not UTF-8 must not be rewritten.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
  }
  async write(name: string, text: string) {
    const w = await (await this.handle(name)).createWritable();
    try { await w.write(text); await w.close(); } catch (e) { await w.abort().catch(() => undefined); throw e; }
  }
  async create(name: string, text: string) {
    const exists = await this.tasks.getFileHandle(name).then(() => true, (e) => { if (e?.name === 'NotFoundError') return false; throw e; });
    if (exists) throw new Error('exists');
    const h = await this.tasks.getFileHandle(name, { create: true });
    const w = await h.createWritable();
    await w.write(text);
    await w.close();
  }
  async otherNames() {
    const names = new Set<string>();
    if (this.brain) await walk(this.brain, async (h) => { names.add(h.name.toLowerCase()); });
    return names;
  }
  /** Outside of tasks/ only known backlogs can be reached. */
  private async handle(name: string) {
    if (!name.startsWith('backlog:')) return this.tasks.getFileHandle(name);
    const h = this.backlogs.get(name.slice(8));
    if (!h) throw new Error('missing');
    return h;
  }
  backlogOf(project: string) { const n = `${project} Backlog`; return this.backlogs.has(n) ? `backlog:${n}` : undefined; }

  private async readBrain(brain: Dir) {
    const skip = new Set(['tasks', 'inbox', 'archive', 'type', 'meetings', 'wiki', 'people']);
    await walk(brain, async (h) => {
      const name = h.name.slice(0, -3);
      if (/ Backlog$/.test(name)) { this.backlogs.set(name, h); return; }
      const file = await h.getFile();
      const head = await file.slice(0, 600).text().catch(() => '');
      const type = /^---[\s\S]*?^type:\s*["']?(Project|Area|Procedure)\b/m.exec(head)?.[1];
      if (type === 'Procedure') { const flow = parseFlow(name, await file.text().catch(() => '')); if (flow) this.flows.push(flow); return; }
      if (!type || /^status:\s*Done/m.test(head)) return;
      this.projects.push(name);
      if (type === 'Project' && /^status:\s*Building/m.test(head)) this.activeProjects.push(name);
    }, skip);
    for (const l of [this.projects, this.activeProjects]) l.sort((a, b) => a.localeCompare(b));
    this.flows.sort((a, b) => a.name.localeCompare(b.name));
  }
}

async function walk(dir: FileSystemDirectoryHandle, visit: (h: FileSystemFileHandle) => Promise<void>, skip = new Set<string>(), depth = 0): Promise<void> {
  for await (const h of dir.values()) {
    if (h.name.startsWith('.')) continue;
    if (h.kind === 'directory') { if (depth < 5 && !skip.has(h.name)) await walk(h as FileSystemDirectoryHandle, visit, skip, depth + 1); }
    else if (/\.md$/i.test(h.name)) await visit(h as FileSystemFileHandle);
  }
}

const SAMPLE_FLOWS: Flow[] = [
  { name: 'Angebot erstellen', summary: 'Vom ersten Gespräch bis zum Verschicken', steps: ['Umfang mit dem Kunden klären', 'Aufwand schätzen lassen', 'Entwurf schreiben', 'Intern freigeben', 'Verschicken'] },
  { name: 'Führungstreffen vorbereiten', summary: 'Alle zwei Wochen', steps: ['Offene Punkte sammeln', 'Agenda verschicken', 'Zusagen nachhalten'] },
  { name: 'Neue Person im Team', summary: 'Startet drei Wochen vor dem ersten Tag', steps: ['Zugänge beantragen', 'Gerät bestellen', 'Patin oder Paten festlegen', 'Ersten Tag planen'] },
];

export class DemoFolder implements Surroundings {
  projects: string[];
  activeProjects: string[];
  flows: Flow[];
  backlogOf(project: string) { return `backlog:${project} Backlog`; }
  private files = new Map<string, { text: string; v: number }>();
  private v = 0;
  constructor(today: Day, lang: Lang) {
    this.projects = inLanguage(lang, ['KI-Assistent', 'Kundenportal', 'Management', 'Wissensdatenbank']);
    this.activeProjects = inLanguage(lang, ['Wissensdatenbank']);
    this.flows = inLanguage(lang, SAMPLE_FLOWS);
    for (const [n, t] of Object.entries(sampleFiles(today, lang))) this.files.set(n, { text: t, v: ++this.v });
  }
  async list() { return [...this.files].filter(([name]) => !name.startsWith('backlog:')).map(([name, f]) => ({ name, version: String(f.v) })); }
  async read(name: string) { const f = this.files.get(name); if (!f && name.startsWith('backlog:')) return '---\ntype: Note\n---\n\n## Open\n\n## Done\n'; if (!f) throw new Error('missing'); return f.text; }
  async write(name: string, text: string) { this.files.set(name, { text, v: ++this.v }); }
  async remove(name: string) { this.files.delete(name); }
  async create(name: string, text: string) { if (this.files.has(name)) throw new Error('exists'); await this.write(name, text); }
}

/** Invented tasks, dated relative to today. */
export function sampleFiles(today: Day, lang: Lang): Record<string, string> {
  const [, d1, d2] = stripDays(today) as [Day, Day, Day];
  const s = (text: string, done = false) => ({ text, done });
  const made = addDays(today, -4);
  const make = (title: string, n: Partial<Parameters<typeof newTaskText>[0]>, extra = '', waitingDays = 0) => {
    let text = newTaskText({ title, ...n }, `${made}T10:35:00+01:00`);
    if (extra) text = text.replace('dateCreated:', `${extra}\ndateCreated:`);
    if (waitingDays) text = text.replace(/waitingSince: .*/, `waitingSince: ${addDays(today, -waitingDays)}`);
    return [`${made} ${title}.md`, text] as const;
  };
  return inLanguage(lang, Object.fromEntries([
    make('Angebot für Phase 2 abstimmen', { project: 'Kundenportal', scheduled: today, due: addDays(today, 24), source: `[[${addDays(today, -1)} Weekly sync]]`, steps: [s('Zahlen holen', true), s('Entwurf an das Team schicken', true), s('Rückmeldungen einarbeiten !'), s('An den Kunden schicken')], notes: 'Muss vor dem Lenkungskreis beim Kunden sein.' }),
    make('Rückmeldung zum Lizenzmodell', { project: 'Kundenportal', scheduled: addDays(today, -1), notes: 'Preis pro Nutzer oder Pauschale.' }, 'postponed: 3'),
    make('Agenda für das Führungstreffen', { project: 'Management', scheduled: today }),
    make('Feedback zum Pilot aufschreiben', { project: 'KI-Assistent', scheduled: today, steps: [s('Notizen durchgehen'), s('Drei Punkte festhalten')] }),
    make('Protokoll verschicken', { project: 'Kundenportal', scheduled: d1 }),
    make('Budgetfrage klären', { project: 'Management', scheduled: d2 }),
    make('Zugänge prüfen', { project: 'Kundenportal', due: d2, priority: 'high' }),
    make('Wochenbericht schreiben', { project: 'Management', scheduled: today }, 'recurrence: "FREQ=WEEKLY"'),
    make('Vorlage für Statusberichte', { project: 'Management' }),
    make('Schnittstelle mit dem Betrieb klären', { project: 'Kundenportal', source: 'Weekly sync', notes: '„Kannst du das mit dem Betrieb klären?“ „Ja, mache ich.“' }, 'needsReview: true'),
    make('Dashboard auch für das Handy', { project: 'Kundenportal', source: 'Weekly sync', notes: '„Irgendwann wäre das auch auf dem Handy schön.“' }, 'needsReview: true'),
    make('Zahlen für Q1', { project: 'Management', status: 'waiting', waitingFor: 'Controlling', scheduled: today }, '', 5),
    make('Freigabe der Testumgebung', { project: 'Kundenportal', status: 'waiting', waitingFor: 'Plattform-Team', scheduled: d2 }, '', 2),
  ]));
}

// The chosen folder is remembered in this browser only.
const db = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('markdown-task', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
export const rememberFolder = async (h: Dir) => { const d = await db(); d.transaction('kv', 'readwrite').objectStore('kv').put(h, 'folder'); };
export const lastFolder = async (): Promise<Dir | undefined> => {
  const d = await db();
  return new Promise((ok) => { const r = d.transaction('kv').objectStore('kv').get('folder'); r.onsuccess = () => ok(r.result as Dir | undefined); r.onerror = () => ok(undefined); });
};
export type { Dir };

/** The same samples as a whole folder, to see how the files belong together. */
export function sampleBrain(today: Day, lang: Lang): Record<string, string> {
  const project = (name: string, goal: string, status: string) => ({
    [`projects/${name}.md`]: `---\ntype: Project\nstatus: Building\nsummary: ${goal}\narea: Projects\n---\n\n# ${name}\n\n## Goal\n\n${goal}\n\n## Current Status\n\n${status}\n`,
    [`projects/${name} Backlog.md`]: `---\ntype: Note\nbelongs_to: "[[${name}]]"\n---\n\n# ${name} Backlog\n\n## Open\n\n- [ ] Eine Idee ohne Zusage\n\n## Done\n`,
  });
  return inLanguage(lang, {
    'Start hier.md': '---\ntype: Note\n---\n\n# Start hier\n\nAlles in diesem Ordner ist erfunden. Probier aus, was du willst.\n\n- `tasks/`: eine Datei je Aufgabe. Hier schreibt die App.\n- `projects/`: je Projekt eine Datei und ein Backlog mit Ideen. „Idee“ im Eingang hängt dort eine Zeile an.\n- `procedures/`: Abläufe. Die Liste unter „## Steps“ wird zu den Schritten einer neuen Aufgabe.\n\nÖffne eine Aufgabe in einem Texteditor und änder etwas: Die App zeigt es nach ein paar Sekunden.\n',
    ...project('Kundenportal', 'Kunden sehen ihre Aufträge selbst ein.', 'Phase 1 ist abgenommen, das Angebot für Phase 2 läuft.'),
    ...project('KI-Assistent', 'Ein Assistent beantwortet häufige Fragen.', 'Der Pilot läuft mit einer kleinen Gruppe.'),
    ...project('Wissensdatenbank', 'Anleitungen liegen an einem Ort.', 'Gerade gestartet, es fehlt ein nächster Schritt.'),
    'management/Management.md': '---\ntype: Area\nsummary: Team, Treffen und Budget\narea: Management\n---\n\n# Management\n\n## Goal\n\nTeam, Treffen und Budget.\n',
    ...Object.fromEntries(SAMPLE_FLOWS.map((f) => [`procedures/${f.name}.md`, `---\ntype: Procedure\nsummary: ${f.summary}\n---\n\n# ${f.name}\n\n## Steps\n\n${f.steps.map((t, i) => `${i + 1}. ${t}\n`).join('')}`])),
    ...Object.fromEntries(Object.entries(sampleFiles(today, 'de')).map(([n, t]) => [`tasks/${n}`, t])),
  });
}

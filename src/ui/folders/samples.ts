import type { Surroundings } from '../../core/brain-folder';
import { type Day, addDays, stripDays } from '../../core/dates';
import type { Flow } from '../../core/flows';
import { type NewTask, newTaskText } from '../../core/task';
import type { Lang } from '../i18n';
import { inLanguage } from './samples-en';

/** Everything in here is invented. It is written in German and translated by `inLanguage`. */
const PROJECTS = [
  { name: 'KI-Assistent', goal: 'Ein Assistent beantwortet häufige Fragen.', status: 'Der Pilot läuft mit einer kleinen Gruppe.' },
  { name: 'Kundenportal', goal: 'Kunden sehen ihre Aufträge selbst ein.', status: 'Phase 1 ist abgenommen, das Angebot für Phase 2 läuft.' },
  { name: 'Wissensdatenbank', goal: 'Anleitungen liegen an einem Ort.', status: 'Gerade gestartet, es fehlt ein nächster Schritt.' },
];
const FLOWS: Flow[] = [
  { name: 'Angebot erstellen', summary: 'Vom ersten Gespräch bis zum Verschicken', steps: ['Umfang mit dem Kunden klären', 'Aufwand schätzen lassen', 'Entwurf schreiben', 'Intern freigeben', 'Verschicken'] },
  { name: 'Führungstreffen vorbereiten', summary: 'Alle zwei Wochen', steps: ['Offene Punkte sammeln', 'Agenda verschicken', 'Zusagen nachhalten'] },
  { name: 'Neue Person im Team', summary: 'Startet drei Wochen vor dem ersten Tag', steps: ['Zugänge beantragen', 'Gerät bestellen', 'Patin oder Paten festlegen', 'Ersten Tag planen'] },
];

type Sample = Omit<NewTask, 'steps'> & {
  steps?: string[];
  /** how many steps are already done */
  ticked?: number;
  postponed?: number;
  /** how many days someone has been waited for */
  waited?: number;
};
function tasks(today: Day): Sample[] {
  const [, next, after] = stripDays(today) as [Day, Day, Day];
  const yesterday = addDays(today, -1);
  const [portal, assistant, management] = ['Kundenportal', 'KI-Assistent', 'Management'];
  return [
    { title: 'Angebot für Phase 2 abstimmen', project: portal, scheduled: today, due: addDays(today, 24), source: `[[${yesterday} Weekly sync]]`, steps: ['Zahlen holen', 'Entwurf an das Team schicken', 'Rückmeldungen einarbeiten !', 'An den Kunden schicken'], ticked: 2, notes: 'Muss vor dem Lenkungskreis beim Kunden sein.' },
    { title: 'Rückmeldung zum Lizenzmodell', project: portal, scheduled: yesterday, postponed: 3, notes: 'Preis pro Nutzer oder Pauschale.' },
    { title: 'Agenda für das Führungstreffen', project: management, scheduled: today },
    { title: 'Feedback zum Pilot aufschreiben', project: assistant, scheduled: today, steps: ['Notizen durchgehen', 'Drei Punkte festhalten'] },
    { title: 'Protokoll verschicken', project: portal, scheduled: next },
    { title: 'Budgetfrage klären', project: management, scheduled: after },
    { title: 'Zugänge prüfen', project: portal, due: after, priority: 'high' },
    { title: 'Wochenbericht schreiben', project: management, scheduled: today, recurrence: 'FREQ=WEEKLY' },
    { title: 'Vorlage für Statusberichte', project: management },
    { title: 'Schnittstelle mit dem Betrieb klären', project: portal, needsReview: true, source: 'Weekly sync', notes: '„Kannst du das mit dem Betrieb klären?“ „Ja, mache ich.“' },
    { title: 'Dashboard auch für das Handy', project: portal, needsReview: true, source: 'Weekly sync', notes: '„Irgendwann wäre das auch auf dem Handy schön.“' },
    { title: 'Zahlen für Q1', project: management, status: 'waiting', waitingFor: 'Controlling', waited: 5, scheduled: today },
    { title: 'Freigabe der Testumgebung', project: portal, status: 'waiting', waitingFor: 'Plattform-Team', waited: 2, scheduled: after },
  ];
}

/** Sample tasks as files, dated relative to today. */
export function sampleFiles(today: Day, lang: Lang): Record<string, string> {
  const made = addDays(today, -4);
  const files = tasks(today).map(({ steps = [], ticked = 0, postponed, waited, ...task }) => {
    let text = newTaskText({ ...task, steps: steps.map((step, i) => ({ text: step, done: i < ticked })) }, `${made}T10:35:00+01:00`);
    if (postponed) text = text.replace('dateCreated:', `postponed: ${postponed}\ndateCreated:`);
    if (waited) text = text.replace(/waitingSince: .*/, `waitingSince: ${addDays(today, -waited)}`);
    return [`${made} ${task.title}.md`, text];
  });
  return inLanguage(lang, Object.fromEntries(files));
}

/** The same tasks inside a whole folder, to see how the files belong together. */
export function sampleBrain(today: Day, lang: Lang): Record<string, string> {
  const files: Record<string, string> = {
    'Start hier.md': `---
type: Note
---

# Start hier

Alles in diesem Ordner ist erfunden. Probier aus, was du willst.

- \`tasks/\`: eine Datei je Aufgabe. Hier schreibt die App.
- \`projects/\`: je Projekt eine Datei und ein Backlog mit Ideen. „Idee“ im Eingang hängt dort eine Zeile an.
- \`procedures/\`: Abläufe. Die Liste unter „## Steps“ wird zu den Schritten einer neuen Aufgabe.

Öffne eine Aufgabe in einem Texteditor und änder etwas: Die App zeigt es nach ein paar Sekunden.
`,
    'management/Management.md': '---\ntype: Area\nsummary: Team, Treffen und Budget\narea: Management\n---\n\n# Management\n\n## Goal\n\nTeam, Treffen und Budget.\n',
  };
  for (const { name, goal, status } of PROJECTS) {
    files[`projects/${name}.md`] = `---\ntype: Project\nstatus: Building\nsummary: ${goal}\narea: Projects\n---\n\n# ${name}\n\n## Goal\n\n${goal}\n\n## Current Status\n\n${status}\n`;
    files[`projects/${name} Backlog.md`] = `---\ntype: Note\nbelongs_to: "[[${name}]]"\n---\n\n# ${name} Backlog\n\n## Open\n\n- [ ] Eine Idee ohne Zusage\n\n## Done\n`;
  }
  for (const { name, summary, steps } of FLOWS) {
    files[`procedures/${name}.md`] = `---\ntype: Procedure\nsummary: ${summary}\n---\n\n# ${name}\n\n## Steps\n\n${steps.map((s, i) => `${i + 1}. ${s}\n`).join('')}`;
  }
  for (const [name, text] of Object.entries(sampleFiles(today, 'de'))) files[`tasks/${name}`] = text;
  return inLanguage(lang, files);
}

const EMPTY_BACKLOG = '---\ntype: Note\n---\n\n## Open\n\n## Done\n';
/** The samples in memory only. Whatever is done to them is gone after closing. */
export class DemoFolder implements Surroundings {
  projects: string[];
  activeProjects: string[];
  flows: Flow[];
  private files = new Map<string, { text: string; version: number }>();
  private version = 0;
  constructor(today: Day, lang: Lang) {
    this.projects = inLanguage(lang, ['KI-Assistent', 'Kundenportal', 'Management', 'Wissensdatenbank']);
    this.activeProjects = inLanguage(lang, ['Wissensdatenbank']);
    this.flows = inLanguage(lang, FLOWS);
    for (const [name, text] of Object.entries(sampleFiles(today, lang))) this.put(name, text);
  }
  private put(name: string, text: string) { this.files.set(name, { text, version: ++this.version }); }
  async list() { return [...this.files].filter(([name]) => !name.startsWith('backlog:')).map(([name, f]) => ({ name, version: String(f.version) })); }
  async read(name: string) {
    const text = this.files.get(name)?.text ?? (name.startsWith('backlog:') ? EMPTY_BACKLOG : undefined);
    if (text === undefined) throw new Error('missing');
    return text;
  }
  async write(name: string, text: string) { this.put(name, text); }
  async create(name: string, text: string) {
    if (this.files.has(name)) throw new Error('exists');
    this.put(name, text);
  }
  async remove(name: string) { this.files.delete(name); }
  backlogOf(project: string) { return `backlog:${project} Backlog`; }
}

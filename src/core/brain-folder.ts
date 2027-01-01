import { type Flow, parseFlow } from './flows';
import type { FileInfo, TaskFolder } from './store';
import { linkName } from './task';

/** The first few hundred characters of a note. */
export interface NoteHead { path: string; head: string }

/**
 * Plain file access below one chosen folder, done by the desktop app or by Node.
 * Paths are relative and use "/". `scan` leaves out folders that never hold projects.
 */
export interface Disk {
  id?: string;
  label: string;
  /** the chosen folder has a folder `tasks`, so it is the whole collection of notes */
  brain: boolean;
  list(): Promise<FileInfo[]>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
  create(path: string, text: string): Promise<void>;
  scan(): Promise<NoteHead[]>;
  names(): Promise<string[]>;
  /** into the trash of the computer; only the desktop app can */
  remove?(path: string): Promise<void>;
}

/** What the interface may know about the notes around the tasks. */
export interface Surroundings extends TaskFolder { label?: string; projects: string[]; activeProjects: string[]; flows: Flow[] }

/**
 * `AGENTS.md` may say that the tasks of some projects are in another tool, such as Jira.
 * Their next step is there, so they get no suggestion here.
 */
export function elsewhere(agents: string): (project: string) => boolean {
  const lines = agents.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('**Task tool**'));
  if (start < 0) return () => false;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^(?:\*\*|#|\|)/.test(l));
  const block = end < 0 ? rest : rest.slice(0, end);
  const isAway = (tool: string) => !/^`?brain\b/i.test(tool.trim());

  const standard = block.map((l) => /^\s*[-*]\s*Default:\s*(\S.*)$/i.exec(l)?.[1]).find(Boolean);
  const exceptions = new Map<string, boolean>();
  for (const line of block) {
    for (const part of line.replace(/^\s*[-*]\s*(?:Exceptions:)?/i, '').split(';')) {
      const [names, tool] = part.split('→');
      if (names?.trim() && tool?.trim()) exceptions.set(linkName(names.replace(/`/g, '').trim()).toLowerCase(), isAway(tool));
    }
  }
  return (project) => exceptions.get(project.toLowerCase()) ?? (!!standard && isAway(standard));
}

const byName = (a: string, b: string) => a.localeCompare(b);
const noteName = (path: string) => path.split('/').at(-1)!.replace(/\.md$/i, '');
const BACKLOG = 'backlog:';

export class BrainFolder implements Surroundings {
  projects: string[] = [];
  activeProjects: string[] = [];
  flows: Flow[] = [];
  /** path by name of the note */
  private backlogs = new Map<string, string>();
  private constructor(private disk: Disk) {}

  static async open(disk: Disk): Promise<BrainFolder> {
    const folder = new BrainFolder(disk);
    if (disk.brain) await folder.lookAround();
    return folder;
  }

  private async lookAround() {
    const { disk } = this;
    const away = elsewhere((await disk.read('AGENTS.md').catch(() => '')) ?? '');
    for (const { path, head } of await disk.scan()) {
      const name = noteName(path);
      if (name.endsWith(' Backlog')) { this.backlogs.set(name, path); continue; }
      const type = /^\uFEFF?---[^]*?^type:\s*["']?(Project|Area|Procedure)\b/m.exec(head)?.[1];
      if (type === 'Procedure') {
        const flow = parseFlow(name, await disk.read(path).catch(() => ''));
        if (flow) this.flows.push(flow);
      } else if (type && !/^status:\s*Done/m.test(head)) {
        this.projects.push(name);
        if (type === 'Project' && /^status:\s*Building/m.test(head) && !away(name)) this.activeProjects.push(name);
      }
    }
    this.projects.sort(byName);
    this.activeProjects.sort(byName);
    this.flows.sort((a, b) => byName(a.name, b.name));
  }

  get id() { return this.disk.id; }
  get label() { return this.disk.label; }

  private path(name: string): string {
    if (!name.startsWith(BACKLOG)) return this.disk.brain ? `tasks/${name}` : name;
    const path = this.backlogs.get(name.slice(BACKLOG.length));
    if (!path) throw new Error('missing');
    return path;
  }
  list = () => this.disk.list();
  read = async (name: string) => this.disk.read(this.path(name));
  write = async (name: string, text: string) => this.disk.write(this.path(name), text);
  create = async (name: string, text: string) => this.disk.create(this.path(name), text);
  get remove() {
    const { disk } = this;
    return disk.remove && ((name: string) => disk.remove!(this.path(name)));
  }
  otherNames = async () => new Set(this.disk.brain ? (await this.disk.names()).map((n) => n.toLowerCase()) : []);
  backlogOf(project: string) {
    const name = `${project} Backlog`;
    return this.backlogs.has(name) ? BACKLOG + name : undefined;
  }
}

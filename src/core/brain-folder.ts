import { type Flow, parseFlow } from './flows';
import { linkName } from './task';
import type { FileInfo, TaskFolder } from './store';

export interface NoteHead { path: string; head: string }

/**
 * Plain file access below one chosen folder, implemented by the desktop app and by Node.
 * Paths are relative and use "/". `scan` skips folders that never hold projects.
 */
export interface Disk {
  id?: string;
  label: string;
  /** true if the chosen folder holds a `tasks` folder, i.e. it is the whole brain */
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

/** What the interface may know about the rest of the brain. */
export interface Surroundings extends TaskFolder { label?: string; projects: string[]; activeProjects: string[]; flows: Flow[] }

/**
 * Where tasks live according to `AGENTS.md`: the brain itself, or for some projects another tool such as Jira.
 * Projects of another tool have their next step there, so they get no suggestion here.
 */
export function elsewhere(agents: string): (project: string) => boolean {
  const lines = agents.split(/\r?\n/);
  const at = lines.findIndex((l) => /^\*\*Task tool\*\*/.test(l));
  if (at < 0) return () => false;
  const end = lines.findIndex((l, i) => i > at && /^(\*\*|#|\|)/.test(l));
  const block = lines.slice(at + 1, end < 0 ? undefined : end);
  const inBrain = (tool: string) => /^`?brain\b/i.test(tool.trim());
  const main = block.map((l) => /^\s*[-*]\s*Default:\s*(\S.*)$/i.exec(l)?.[1]).find(Boolean);
  const rules = new Map<string, boolean>();
  for (const l of block) for (const m of l.replace(/^\s*[-*]\s*(?:Exceptions:)?/i, '').matchAll(/(?:^|;)\s*([^;→]+?)\s*→\s*([^;]+)/g)) rules.set(linkName(m[1]!.replace(/`/g, '').trim()).toLowerCase(), !inBrain(m[2]!));
  return (project) => rules.get(project.toLowerCase()) ?? (!!main && !inBrain(main));
}

export class BrainFolder implements Surroundings {
  projects: string[] = [];
  activeProjects: string[] = [];
  flows: Flow[] = [];
  private backlogs = new Map<string, string>();
  private constructor(private disk: Disk) {}

  static async open(disk: Disk): Promise<BrainFolder> {
    const f = new BrainFolder(disk);
    if (!disk.brain) return f;
    const away = elsewhere((await disk.read('AGENTS.md').catch(() => '')) ?? '');
    for (const { path, head } of await disk.scan()) {
      const name = path.split('/').pop()!.replace(/\.md$/i, '');
      if (/ Backlog$/.test(name)) { f.backlogs.set(name, path); continue; }
      const type = /^\uFEFF?---[\s\S]*?^type:\s*["']?(Project|Area|Procedure)\b/m.exec(head)?.[1];
      if (type === 'Procedure') {
        const flow = parseFlow(name, await disk.read(path).catch(() => ''));
        if (flow) f.flows.push(flow);
      } else if (type && !/^status:\s*Done/m.test(head)) {
        f.projects.push(name);
        if (type === 'Project' && /^status:\s*Building/m.test(head) && !away(name)) f.activeProjects.push(name);
      }
    }
    f.projects.sort((a, b) => a.localeCompare(b));
    f.activeProjects.sort((a, b) => a.localeCompare(b));
    f.flows.sort((a, b) => a.name.localeCompare(b.name));
    return f;
  }

  get label() { return this.disk.label; }
  private path(name: string): string {
    if (name.startsWith('backlog:')) {
      const p = this.backlogs.get(name.slice(8));
      if (!p) throw new Error('missing');
      return p;
    }
    return this.disk.brain ? `tasks/${name}` : name;
  }
  list = () => this.disk.list();
  read = async (name: string) => this.disk.read(this.path(name));
  write = async (name: string, text: string) => this.disk.write(this.path(name), text);
  create = async (name: string, text: string) => this.disk.create(this.path(name), text);
  get id() { return this.disk.id; }
  get remove() { const { remove } = this.disk; return remove && ((name: string) => remove(this.path(name))); }
  otherNames = async () => new Set(this.disk.brain ? (await this.disk.names()).map((n) => n.toLowerCase()) : []);
  backlogOf(project: string) { const n = `${project} Backlog`; return this.backlogs.has(n) ? `backlog:${n}` : undefined; }
}

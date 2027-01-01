import type { TaskFolder } from '../src/core/store';
import { TaskStore } from '../src/core/store';
import { type Task, parseTask } from '../src/core/task';

export const TODAY = '2026-12-22'; // a Tuesday
export const NOW = new Date(2026, 11, 22, 14, 0);

/** A folder in memory that can also fail. */
export class MemoryFolder implements TaskFolder {
  files = new Map<string, string>();
  others = new Set<string>();
  /** files that cannot be written */
  locked = new Set<string>();
  written: string[] = [];
  removed: string[] = [];
  constructor(files: Record<string, string> = {}) { for (const [name, text] of Object.entries(files)) this.files.set(name, text); }
  async list() { return [...this.files].filter(([name]) => !name.startsWith('backlog:')).map(([name, text]) => ({ name, version: text })); }
  async read(name: string) {
    const text = this.files.get(name);
    if (text === undefined) throw new Error('missing');
    return text;
  }
  async write(name: string, text: string) {
    if (this.locked.has(name) || !this.files.has(name)) throw new Error('locked');
    this.written.push(name);
    this.files.set(name, text);
  }
  async create(name: string, text: string) {
    if (this.files.has(name)) throw new Error('exists');
    this.written.push(name);
    this.files.set(name, text);
  }
  async remove(name: string) { this.removed.push(name); this.files.delete(name); }
  async otherNames() { return this.others; }
  backlogOf(project: string) { const name = `backlog:${project}`; return this.files.has(name) ? name : undefined; }
}

export const note = (title: string, fields = '', body = '\n## Steps\n\n## Notes\n') =>
  `---\ntype: Task\ntitle: "${title}"\nstatus: open\n${fields}dateCreated: 2026-12-01T10:00:00+01:00\n---\n${body}`;
export const task = (title: string, fields = '', body?: string): Task => parseTask(`2026-12-01 ${title}.md`, note(title, fields, body))!;
/** The same with other fields, for rules that do not read files. */
export const like = (title: string, over: Partial<Task> = {}): Task => ({ ...task(title), ...over });

export async function open(files: Record<string, string>, now = () => NOW) {
  const folder = new MemoryFolder(files);
  const store = new TaskStore(folder, now);
  await store.refresh();
  const find = (title: string) => store.tasks.find((t) => t.title === title)!;
  return { folder, store, find };
}

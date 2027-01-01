import type { Surroundings } from '../../core/brain-folder';
import { type Flow, parseFlow } from '../../core/flows';
import type { FileInfo } from '../../core/store';

export type Dir = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: string }): Promise<PermissionState>;
  requestPermission(o: { mode: string }): Promise<PermissionState>;
};
declare global { interface Window { showDirectoryPicker?(o: { id?: string; mode: string }): Promise<Dir> } }

const isNote = (h: FileSystemHandle): h is FileSystemFileHandle => h.kind === 'file' && /\.md$/i.test(h.name);
const byName = (a: string, b: string) => a.localeCompare(b);
/** Folders without projects or flows. */
const SKIP = new Set(['tasks', 'inbox', 'archive', 'type', 'meetings', 'wiki', 'people']);
const DEEPEST = 5;

async function* notesIn(dir: FileSystemDirectoryHandle, skip: ReadonlySet<string> = new Set(), depth = 0): AsyncGenerator<FileSystemFileHandle> {
  for await (const h of dir.values()) {
    if (h.name.startsWith('.')) continue;
    if (isNote(h)) yield h;
    else if (h.kind === 'directory' && depth < DEEPEST && !skip.has(h.name)) yield* notesIn(h as FileSystemDirectoryHandle, skip, depth + 1);
  }
}

/** Swaps in the finished file at once. */
async function fill(file: FileSystemFileHandle, text: string) {
  const w = await file.createWritable();
  try { await w.write(text); await w.close(); } catch (e) { await w.abort().catch(() => undefined); throw e; }
}

/** A real folder, opened through the browser. Besides the tasks only known backlogs can be reached. */
export class BrowserFolder implements Surroundings {
  projects: string[] = [];
  activeProjects: string[] = [];
  flows: Flow[] = [];
  private backlogs = new Map<string, FileSystemFileHandle>();
  private constructor(readonly label: string, private tasks: FileSystemDirectoryHandle, private brain?: Dir) {}

  /** Takes the folder of the tasks, or the one around it: then `tasks/` is written and the rest only read. */
  static async open(root: Dir): Promise<BrowserFolder> {
    const tasks = await root.getDirectoryHandle('tasks').catch(() => undefined);
    if (!tasks) return new BrowserFolder(root.name, root);
    const folder = new BrowserFolder(`${root.name}/tasks`, tasks, root);
    await folder.look(root);
    return folder;
  }

  private async look(brain: Dir) {
    for await (const h of notesIn(brain, SKIP)) {
      const name = h.name.slice(0, -3);
      if (name.endsWith(' Backlog')) { this.backlogs.set(name, h); continue; }
      const file = await h.getFile();
      const head = await file.slice(0, 600).text().catch(() => '');
      const type = /^---[\s\S]*?^type:\s*["']?(Project|Area|Procedure)\b/m.exec(head)?.[1];
      if (type === 'Procedure') {
        const flow = parseFlow(name, await file.text().catch(() => ''));
        if (flow) this.flows.push(flow);
      } else if (type && !/^status:\s*Done/m.test(head)) {
        this.projects.push(name);
        if (type === 'Project' && /^status:\s*Building/m.test(head)) this.activeProjects.push(name);
      }
    }
    this.projects.sort(byName);
    this.activeProjects.sort(byName);
    this.flows.sort((a, b) => byName(a.name, b.name));
  }

  async list(): Promise<FileInfo[]> {
    const files: Promise<FileInfo>[] = [];
    for await (const h of this.tasks.values()) {
      if (isNote(h)) files.push(h.getFile().then((f) => ({ name: h.name, version: `${f.lastModified}/${f.size}` }), () => ({ name: h.name, version: '?' })));
    }
    return Promise.all(files);
  }
  async read(name: string) {
    const bytes = await (await (await this.find(name)).getFile()).arrayBuffer();
    // A file that is not UTF-8 must not be rewritten, and a byte order mark has to stay.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  }
  async write(name: string, text: string) { await fill(await this.find(name), text); }
  async create(name: string, text: string) {
    const taken = await this.tasks.getFileHandle(name).then(() => true, (e) => { if (e?.name === 'NotFoundError') return false; throw e; });
    if (taken) throw new Error('exists');
    await fill(await this.tasks.getFileHandle(name, { create: true }), text);
  }
  async otherNames() {
    const names = new Set<string>();
    if (this.brain) for await (const h of notesIn(this.brain)) names.add(h.name.toLowerCase());
    return names;
  }
  backlogOf(project: string) {
    const name = `${project} Backlog`;
    return this.backlogs.has(name) ? `backlog:${name}` : undefined;
  }
  private async find(name: string): Promise<FileSystemFileHandle> {
    if (!name.startsWith('backlog:')) return this.tasks.getFileHandle(name);
    const h = this.backlogs.get(name.slice('backlog:'.length));
    if (!h) throw new Error('missing');
    return h;
  }
}

// ---------- the folder from last time, remembered in this browser only ----------

const settled = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function table(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const opening = indexedDB.open('markdown-task', 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore('kv');
  return (await settled(opening)).transaction('kv', mode).objectStore('kv');
}
export const rememberFolder = async (dir: Dir): Promise<void> => { (await table('readwrite')).put(dir, 'folder'); };
export const lastFolder = async (): Promise<Dir | undefined> => settled<Dir | undefined>((await table('readonly')).get('folder')).catch(() => undefined);

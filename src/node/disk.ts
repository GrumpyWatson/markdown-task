import { randomBytes } from 'node:crypto';
import { type Stats, constants, promises as fs, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { Disk } from '../core/brain-folder';

/** Folders that never hold notes of projects. */
const SKIP: ReadonlySet<string> = new Set(['tasks', 'inbox', 'archive', 'type', 'meetings', 'wiki', 'people']);
const DEEPEST = 5;
const HEAD_BYTES = 600;
/** macOS marks files that exist only in the cloud. Reading one would download it. */
const DATALESS = 0x40000000;

const isNote = (name: string) => /\.md$/i.test(name) && !name.startsWith('.');
const isOnlineOnly = (s: Stats) => process.platform === 'darwin' && ((((s as { flags?: number }).flags ?? 0) & DATALESS) !== 0 || (s.size > 0 && s.blocks === 0));

/** Writes a hidden file next to the target, hands it over, and never leaves it behind. */
async function viaTemp(target: string, text: string, mode: number | undefined, place: (temp: string) => Promise<void>) {
  const temp = join(dirname(target), `.${randomBytes(6).toString('hex')}.tmp`);
  try {
    const handle = await fs.open(temp, 'wx', mode);
    try { await handle.writeFile(text); await handle.sync(); } finally { await handle.close(); }
    await place(temp);
  } finally { await fs.rm(temp, { force: true }); }
}

async function* notesBelow(dir: string, skip: ReadonlySet<string> = new Set(), rel = '', depth = 0): AsyncGenerator<{ path: string; full: string }> {
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const [path, full] = [`${rel}${e.name}`, join(dir, e.name)];
    if (e.name.startsWith('.')) continue;
    if (!e.isDirectory()) { if (isNote(e.name)) yield { path, full }; }
    else if (depth < DEEPEST && !skip.has(e.name)) yield* notesBelow(full, skip, `${path}/`, depth + 1);
  }
}

async function readHead(full: string): Promise<string | undefined> {
  try {
    if (isOnlineOnly(await fs.stat(full))) return undefined;
    const handle = await fs.open(full, 'r');
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0);
      return buffer.toString('utf8', 0, bytesRead);
    } finally { await handle.close(); }
  } catch { return undefined; }
}

/** The chosen folder for programs that run in Node. `src-tauri/src/disk.rs` does the same for the app. */
export async function openDisk(root: string): Promise<Disk> {
  const brain = await fs.stat(join(root, 'tasks')).then((s) => s.isDirectory(), () => false);
  const tasks = brain ? join(root, 'tasks') : root;
  await fs.access(tasks, constants.R_OK);

  const inside = (path: string): string[] => {
    const parts = path.split('/');
    if (!isNote(path) || parts.some((p) => !p || p.startsWith('.') || p.includes('\\'))) throw new Error('forbidden');
    return parts;
  };
  /** Only tasks and the backlogs of projects may be written. */
  const writable = (path: string): string => {
    const parts = inside(path);
    const isTask = brain ? parts.length === 2 && parts[0] === 'tasks' : parts.length === 1;
    if (!isTask && !(brain && path.endsWith(' Backlog.md'))) throw new Error('forbidden');
    return join(root, ...parts);
  };

  return {
    label: brain ? `${basename(root)}/tasks` : basename(root),
    brain,
    list: async () => Promise.all((await fs.readdir(tasks)).filter(isNote).map(async (name) => {
      const s = await fs.stat(join(tasks, name)).catch(() => undefined);
      return { name, version: s ? `${s.mtimeMs}/${s.size}` : '?' };
    })),
    read: async (path) => {
      const full = join(root, ...inside(path));
      if (isOnlineOnly(await fs.stat(full))) throw new Error('online-only');
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await fs.readFile(full));
    },
    write: async (path, text) => {
      const full = writable(path);
      const now = await fs.lstat(full);
      // Replacing the file would turn a link into a copy, and what it points to may be outside of the folder.
      if (now.isSymbolicLink()) throw new Error('forbidden');
      await viaTemp(full, text, now.mode, (temp) => fs.rename(temp, full));
    },
    create: async (path, text) => {
      const full = writable(path);
      // Unlike renaming, linking fails if the name is taken. Some volumes cannot link.
      await viaTemp(full, text, undefined, (temp) => fs.link(temp, full).catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'EEXIST') throw e;
        return fs.copyFile(temp, full, constants.COPYFILE_EXCL);
      }));
    },
    scan: async () => {
      const out = [];
      for await (const { path, full } of notesBelow(root, SKIP)) {
        const head = await readHead(full);
        if (head !== undefined) out.push({ path, head });
      }
      return out;
    },
    names: async () => {
      const out = [];
      for await (const { full } of notesBelow(root)) out.push(basename(full));
      return out;
    },
  };
}

// ---------- settings shared with the desktop app ----------

export interface SharedConfig { folder?: string; lang?: 'de' | 'en'; mcp?: 'off' | 'read' | 'suggest' | 'write' }

function configFolder(): string {
  const home = homedir();
  if (process.platform === 'darwin') return join(home, 'Library', 'Application Support');
  if (process.platform === 'win32') return process.env.APPDATA ?? join(home, 'AppData', 'Roaming');
  return process.env.XDG_CONFIG_HOME ?? join(home, '.config');
}
export const configPath = () => process.env.MARKDOWN_TASK_CONFIG ?? join(configFolder(), 'io.github.jnbp.markdown-task', 'config.json');
export function readConfigNow(): SharedConfig {
  try { return JSON.parse(readFileSync(configPath(), 'utf8')) as SharedConfig; } catch { return {}; }
}
export const readConfig = async (): Promise<SharedConfig> => readConfigNow();

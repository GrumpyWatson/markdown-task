import { randomBytes } from 'node:crypto';
import { constants, readFileSync, promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import type { Disk, NoteHead } from '../core/brain-folder';

const SKIP = new Set(['tasks', 'inbox', 'archive', 'type', 'meetings', 'wiki', 'people']);
/** macOS marks files that exist only in the cloud; reading one would download it. */
const DATALESS = 0x40000000;

export async function openDisk(root: string): Promise<Disk> {
  const brain = await fs.stat(join(root, 'tasks')).then((s) => s.isDirectory(), () => false);
  const tasks = brain ? join(root, 'tasks') : root;
  await fs.access(tasks, constants.R_OK);

  const allowed = (path: string) => {
    const parts = path.split('/');
    if (parts.some((p) => !p || p.startsWith('.') || p.includes('\\')) || !/\.md$/i.test(path)) throw new Error('forbidden');
    return parts;
  };
  /** Only tasks, and backlogs of projects, may be written. */
  const writable = (path: string) => {
    const parts = allowed(path);
    const task = brain ? parts.length === 2 && parts[0] === 'tasks' : parts.length === 1;
    if (!task && !(brain && / Backlog\.md$/.test(path))) throw new Error('forbidden');
    return join(root, ...parts);
  };
  async function walk(dir: string, rel: string, depth: number, skip: Set<string>, visit: (path: string, full: string) => Promise<void>): Promise<void> {
    for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.')) continue;
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (depth < 5 && !skip.has(e.name)) await walk(join(dir, e.name), path, depth + 1, skip, visit); }
      else if (/\.md$/i.test(e.name)) await visit(path, join(dir, e.name));
    }
  }
  return {
    label: brain ? `${basename(root)}/tasks` : basename(root),
    brain,
    async list() {
      const names = (await fs.readdir(tasks)).filter((n) => /\.md$/i.test(n) && !n.startsWith('.'));
      return Promise.all(names.map(async (name) => {
        const s = await fs.stat(join(tasks, name)).catch(() => undefined);
        return { name, version: s ? `${s.mtimeMs}/${s.size}` : '?' };
      }));
    },
    async read(path) {
      const full = join(root, ...allowed(path));
      const s = (await fs.stat(full)) as unknown as { flags?: number; size: number; blocks?: number };
      if (((s.flags ?? 0) & DATALESS) || (process.platform === 'darwin' && s.size > 0 && s.blocks === 0)) throw new Error('online-only');
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await fs.readFile(full));
    },
    async write(path, text) {
      const full = writable(path);
      // Swapping the file would turn a link into a copy, and what it points to may be outside of the folder.
      if ((await fs.lstat(full)).isSymbolicLink()) throw new Error('forbidden');
      const { mode } = await fs.stat(full);
      const temp = `${full.slice(0, -basename(full).length)}.${randomBytes(6).toString('hex')}.tmp`;
      try {
        const h = await fs.open(temp, 'wx', mode);
        try { await h.writeFile(text); await h.sync(); } finally { await h.close(); }
        await fs.rename(temp, full);
      } catch (e) { await fs.rm(temp, { force: true }); throw e; }
    },
    async create(path, text) {
      const full = writable(path);
      const temp = join(full, '..', `.${randomBytes(6).toString('hex')}.tmp`);
      try {
        const h = await fs.open(temp, 'wx');
        try { await h.writeFile(text); await h.sync(); } finally { await h.close(); }
        // Unlike renaming, linking fails if the name is taken. Some volumes cannot link.
        await fs.link(temp, full).catch((e: NodeJS.ErrnoException) => { if (e.code === 'EEXIST') throw e; return fs.copyFile(temp, full, constants.COPYFILE_EXCL); });
      } finally { await fs.rm(temp, { force: true }); }
    },
    async scan() {
      const out: NoteHead[] = [];
      await walk(root, '', 0, SKIP, async (path, full) => {
        const s = await fs.stat(full).catch(() => undefined);
        if (!s || (process.platform === 'darwin' && s.size > 0 && s.blocks === 0)) return;
        const h = await fs.open(full, 'r').catch(() => undefined);
        if (!h) return;
        const { buffer, bytesRead } = await h.read(Buffer.alloc(600), 0, 600, 0).finally(() => h.close());
        out.push({ path, head: buffer.subarray(0, bytesRead).toString('utf8') });
      });
      return out;
    },
    async names() {
      const out: string[] = [];
      await walk(root, '', 0, new Set(), async (path) => { out.push(basename(path)); });
      return out;
    },
  };
}

/** Settings the desktop app shares with Raycast and the MCP server. */
export interface SharedConfig { folder?: string; lang?: 'de' | 'en'; mcp?: 'off' | 'read' | 'suggest' | 'write' }

export const configPath = () => process.env.MARKDOWN_TASK_CONFIG ?? join(
  process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : process.platform === 'win32' ? process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming') : process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'),
  'io.github.jnbp.markdown-task', 'config.json');

export const readConfig = async (): Promise<SharedConfig> => fs.readFile(configPath(), 'utf8').then((t) => JSON.parse(t) as SharedConfig, () => ({}));
export const readConfigNow = (): SharedConfig => { try { return JSON.parse(readFileSync(configPath(), 'utf8')) as SharedConfig; } catch { return {}; } };

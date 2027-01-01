import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { buildSync } from 'esbuild';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BrainFolder } from '../src/core/brain-folder';
import { TaskStore } from '../src/core/store';
import { openDisk } from '../src/node/disk';
import { note } from './helpers';

const ONE = '2026-12-01 One.md';
function brain() {
  const root = mkdtempSync(join(tmpdir(), 'brain-'));
  const put = (path: string, text: string) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  put(`tasks/${ONE}`, note('One', 'x: 1\n'));
  put('projects/portal/Portal.md', '---\ntype: Project\nstatus: Building\n---\n');
  put('projects/portal/Portal Backlog.md', '---\ntype: Note\n---\n\n## Open\n');
  put('projects/Release.md', '---\ntype: Procedure\n---\n\n## Steps\n\n1. Build\n');
  return { root, put, read: (path: string) => readFileSync(join(root, path), 'utf8') };
}

describe('a folder on disk', () => {
  it('knows projects and flows around the tasks', async () => {
    const { root, read } = brain();
    const folder = await BrainFolder.open(await openDisk(root));
    expect(folder).toMatchObject({ projects: ['Portal'], activeProjects: ['Portal'], flows: [{ name: 'Release', steps: ['Build'] }] });
    const store = new TaskStore(folder);
    await store.refresh();
    await store.setProject(store.tasks[0]!, 'Portal');
    await store.toIdea(store.tasks[0]!);
    expect(read('projects/portal/Portal Backlog.md')).toContain('- [ ] One');
  });
  it('lets nothing be written outside of the tasks and backlogs', async () => {
    const { root, read } = brain();
    const disk = await openDisk(root);
    const before = read('projects/Release.md');
    for (const path of ['projects/Release.md', '../x.md', 'tasks/../projects/Release.md', 'tasks/a.txt', '/etc/x.md', 'tasks/.x.md']) await expect(disk.write(path, 'x'), path).rejects.toThrow('forbidden');
    symlinkSync(join(root, 'projects/Release.md'), join(root, 'tasks/link.md'));
    await expect(disk.write('tasks/link.md', 'x')).rejects.toThrow();
    await expect(disk.create(`tasks/${ONE}`, 'x')).rejects.toThrow();
    expect(read('projects/Release.md')).toBe(before);
    expect(readdirSync(join(root, 'tasks')).sort()).toEqual([ONE, 'link.md']);
  });
});

describe('the MCP server', () => {
  const client = new Client({ name: 'test', version: '1' });
  let here: ReturnType<typeof brain>;
  let config: string;
  const level = (mcp?: string) => writeFileSync(config, JSON.stringify({ folder: here.root, mcp }));
  const call = async (name: string, args = {}) => {
    const r = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] };
    return { failed: !!r.isError, text: r.content[0]!.text };
  };
  beforeAll(async () => {
    here = brain();
    config = join(here.root, 'config.json');
    level();
    const outfile = join(here.root, 'server.mjs');
    buildSync({ entryPoints: ['src/mcp/server.ts'], bundle: true, platform: 'node', format: 'esm', outfile, banner: { js: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);" } });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [outfile], env: { MARKDOWN_TASK_CONFIG: config } }));
  });
  afterAll(() => client.close());

  it('does only what its level allows, and sees a new level at once', async () => {
    const allowed = async () => [!(await call('search_tasks')).failed, !(await call('create_task', { title: 'T' })).failed, !(await call('add_step', { id: ONE, text: 's' })).failed];
    expect(await allowed()).toEqual([false, false, false]);
    level('read');
    expect(await allowed()).toEqual([true, false, false]);
    level('suggest');
    expect(await allowed()).toEqual([true, true, false]);
    level('write');
    expect(await allowed()).toEqual([true, true, true]);
  });
  it('marks a suggestion for the inbox', async () => {
    level('suggest');
    const { id } = JSON.parse((await call('create_task', { title: 'Two', label: 'portal', notes: '## Big' })).text);
    expect(here.read(`tasks/${id}`)).toMatch(/needsReview: true[\s\S]*### Big/);
  });
  it('refuses nonsense without touching the file', async () => {
    level('write');
    const odd = note('Odd', 'due: &d 2027-01-01\nother: *d\n');
    here.put('tasks/Odd.md', odd);
    for (const [name, args] of [
      ['update_task', { id: ONE, due: '2027-02-30' }], ['create_task', { title: '  ' }], ['get_task', { id: '../projects/Release.md' }], ['update_task', { id: 'Odd.md', title: 'New', due: '2027-02-01' }],
    ] as const) expect((await call(name, args)).failed, name).toBe(true);
    expect(here.read('tasks/Odd.md')).toBe(odd);
  });
  it('finishes a task and keeps foreign fields', async () => {
    level('write');
    await call('complete_task', { id: ONE });
    expect(here.read(`tasks/${ONE}`)).toMatch(/status: done\nx: 1/);
  });
});

describe('settings', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    Object.assign(globalThis, { window: globalThis, localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
  });
  it('come back from a file, and only what fits', async () => {
    const { loadSettings, readSettings, settingsText } = await import('../src/ui/settings');
    const mine = { ...loadSettings(), quick: 'slim' as const, own: ['Home'], colors: { Portal: '#112233' }, remindAt: '08:30' };
    expect(readSettings(settingsText(mine))).toEqual(mine);
    for (const bad of ['', '[]', 'null', '{"app":"other","settings":{}}']) expect(readSettings(bad), bad).toBeUndefined();
    const odd = { look: 'dark', quick: 'huge', own: [1], colors: { a: 'url(x)' }, remindAt: '99:00', accent: 'red', extra: 1 };
    expect(readSettings(JSON.stringify({ app: 'markdown-task', settings: odd }))).toEqual({ ...loadSettings(), look: 'dark' });
  });
  it('a key belongs to one command', async () => {
    const { assign, keyFor, refuse } = await import('../src/ui/keys');
    const own = assign({}, [], 'go:week', 'e');
    expect([keyFor(own, 'go:week'), keyFor(own, 'done')]).toEqual(['e', '']);
    expect(assign(own, [], 'done', 'e')).toEqual({});
    expect([refuse('1'), refuse('arrowdown'), refuse('b')]).toEqual(['fixed', 'fixed', undefined]);
  });
  it('samples are valid tasks in both languages', async () => {
    const { sampleBrain } = await import('../src/ui/folders');
    const { parseTask } = await import('../src/core/task');
    const of = (lang: 'de' | 'en') => Object.entries(sampleBrain('2026-12-22', lang)).filter(([name]) => name.startsWith('tasks/'));
    for (const lang of ['de', 'en'] as const) for (const [name, text] of of(lang)) expect(parseTask(name, text), name).toBeTruthy();
    expect(of('de')).toHaveLength(of('en').length);
  });
});

// Checks a whole brain folder against the app: npm run check:brain -- <folder>
// Works on a copy that is removed afterwards, never writes to the folder, and prints numbers only, no names or texts.
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BrainFolder } from '../src/core/brain-folder';
import { readFields } from '../src/core/document';
import { TaskStore } from '../src/core/store';
import { addDays } from '../src/core/dates';
import { isOpen } from '../src/core/task';
import { openDisk } from '../src/node/disk';

const root = process.argv[2]!;
const out = (k: string, v: unknown) => console.log(`${k.padEnd(44)} ${typeof v === 'object' ? JSON.stringify(v) : v}`);
const count = (all: string[]) => all.reduce<Record<string, number>>((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {});
const files = async (dir: string, rel = ''): Promise<string[]> => (await Promise.all((await fs.readdir(join(dir, rel), { withFileTypes: true })).filter((e) => !e.name.startsWith('.')).map((e) => (e.isDirectory() ? files(dir, join(rel, e.name)) : [join(rel, e.name)])))).flat();
/** Files that OneDrive keeps online only would be downloaded by reading them. */
const here = async (f: string) => { const s = (await fs.stat(f)) as unknown as { size: number; blocks?: number }; return !(process.platform === 'darwin' && s.size > 0 && s.blocks === 0); };
const print = async (dir: string) => { const h = createHash('sha256'); for (const f of (await files(dir)).filter((f) => f.endsWith('.md')).sort()) if (await here(join(dir, f))) h.update(f).update(await fs.readFile(join(dir, f))); return h.digest('hex'); };

const temp = await fs.mkdtemp(join(tmpdir(), 'brain-check-'));
try {
  const before = await print(root);
  const all = (await files(root)).filter((f) => f.endsWith('.md'));
  let online = 0;
  for (const f of all) { if (!(await here(join(root, f)))) { online++; continue; } await fs.mkdir(join(temp, f, '..'), { recursive: true }); await fs.copyFile(join(root, f), join(temp, f)); }
  await fs.mkdir(join(temp, 'tasks'), { recursive: true });
  out('notes', all.length); out('notes that are only online', online); out('folder "tasks" present', all.some((f) => f.startsWith('tasks/')) || (await fs.stat(join(root, 'tasks')).catch(() => undefined)) !== undefined);
  const agents = await fs.readFile(join(temp, 'AGENTS.md'), 'utf8').catch(() => '');
  out('template version', /Template version:\s*(v\d+(?:\.\d+)*)/.exec(agents)?.[1] ?? 'unknown');
  const folder = await BrainFolder.open(await openDisk(temp));
  const store = new TaskStore(folder); await store.refresh();
  out('tasks', store.tasks.length); out('by status', count(store.tasks.map((t) => t.status))); out('tasks with a problem', count(store.problems.map((p) => p.reason)));
  out('projects and areas', folder.projects.length); out('running projects', folder.activeProjects.length); out('flows', folder.flows.length);
  out('projects with a backlog of their own', folder.projects.filter((p) => folder.backlogOf(p)).length);
  out('open tasks whose label is no known project', store.tasks.filter((t) => isOpen(t) && t.project && !folder.projects.includes(t.project)).length);
  const known = new Set('type title status priority due scheduled labels projects waitingFor waitingSince parent source recurrence complete_instances dateCreated dateModified completedDate needsReview postponed sortOrder contexts remindAt'.split(' '));
  out('fields the app does not know, kept as they are', count((await Promise.all(store.tasks.map(async (t) => Object.keys(readFields(await folder.read(t.file))).filter((k) => !known.has(k))))).flat()));
  // Every kind of change on every task, then taken back: the file must be the same to the last character.
  const failed: string[] = []; let tried = 0;
  const today = store.today;
  for (const { file } of [...store.tasks]) {
    const t = () => store.tasks.find((x) => x.file === file)!;
    const steps: [string, () => Promise<unknown>][] = [
      ['done or reopen', () => store.toggleDone(t())], ['plan', () => store.schedule(t(), addDays(today, 3))], ['remind', () => store.setReminder(t(), `${today}T14:00`)],
      ['repeat', () => store.setRecurrence(t(), 'FREQ=WEEKLY;BYDAY=FR')], ['area', () => store.setArea(t(), 'Test', true)], ['delete', () => store.discard(t())], ['wait', () => store.wait(t(), 'Test')],
    ];
    for (const [name, run] of steps) {
      if (name === 'wait' && !isOpen(t())) continue;
      const text = await folder.read(file); tried++;
      try { await run(); await store.undo(); if ((await folder.read(file)) !== text) failed.push(`${name}: not the same after undo`); } catch (e) { failed.push(`${name}: ${(e as Error).name}`); await folder.write(file, text); await store.refresh(); }
    }
  }
  out('changes tried and taken back', tried); out('of these failed', count(failed));
  const made = await store.create({ title: 'Test task', project: folder.projects[0] }); out('new task', store.tasks.some((t) => t.file === made) ? 'ok' : 'FAILED');
  const ideas: string[] = [];
  for (const p of folder.projects) {
    const b = folder.backlogOf(p);
    if (!b) continue;
    const text = await folder.read(b);
    const one = await store.create({ title: 'Test idea', project: p });
    try { await store.toIdea(store.tasks.find((t) => t.file === one)!); await store.undo(); ideas.push((await folder.read(b)) === text ? 'ok' : 'not the same after undo'); } catch (e) { ideas.push((e as Error).name); }
  }
  out('idea into a backlog', count(ideas));
  // Codex once saved every note again without a change. That must not look like news.
  const flat = () => JSON.stringify(Object.entries(store.marks()).sort());
  const seen = flat();
  for (const f of (await files(temp)).filter((f) => f.endsWith('.md'))) { const s = await fs.readFile(join(temp, f)); await fs.writeFile(join(temp, f), s); }
  await store.refresh(); out('saving everything again unchanged', seen === flat() ? 'no false news' : 'FALSE NEWS');
  out('your folder is untouched', (await print(root)) === before);
} finally { await fs.rm(temp, { recursive: true, force: true }); }

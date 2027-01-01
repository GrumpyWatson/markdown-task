// Tries every kind of change on a copy of a real folder and takes it back: npm run check:folder -- "<folder>"
// The folder itself is only read. What is printed are numbers, no names and no texts.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

const source = process.argv[2];
if (!source || !existsSync(source)) { console.error('Usage: npm run check:folder -- "<folder>"'); process.exit(1); }
const temp = mkdtempSync(join(tmpdir(), 'folder-check-'));
try {
  const copy = join(temp, 'copy');
  cpSync(source, copy, { recursive: true, filter: (path) => !/\/(\.[^/]+|node_modules)$/.test(path) });
  const outfile = join(temp, 'core.mjs');
  const code = "export { TaskStore } from './src/core/store'; export { BrainFolder } from './src/core/brain-folder'; export { openDisk } from './src/node/disk'; export { addDays } from './src/core/dates';";
  await build({ stdin: { contents: code, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'warning', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  const { BrainFolder, TaskStore, addDays, openDisk } = await import(outfile);

  const store = new TaskStore(await BrainFolder.open(await openDisk(copy)));
  await store.refresh();
  const dir = existsSync(join(copy, 'tasks')) ? join(copy, 'tasks') : copy;
  const all = () => new Map(readdirSync(dir).filter((n) => n.endsWith('.md')).map((n) => [n, readFileSync(join(dir, n), 'utf8')]));
  const before = all();
  const changes = {
    finish: (t) => store.toggleDone(t), schedule: (t) => store.schedule(t, addDays(store.today, 3)), deadline: (t) => store.setDue(t, addDays(store.today, 9)), wait: (t) => store.wait(t, 'Kim'),
    rename: (t) => store.rename(t, `${t.title} "x"`), priority: (t) => store.setPriority(t, t.priority === 'high' ? 'low' : 'high'), label: (t) => store.setProject(t, 'Other'), area: (t) => store.setArea(t, 'Area', true),
    notes: (t) => store.setNotes(t, 'one\n\ntwo'), step: (t) => store.addStep(t, 'step'), discard: (t) => store.discard(t),
  };
  const result = Object.fromEntries(Object.keys(changes).map((name) => [name, { done: 0, refused: 0, different: 0 }]));
  for (const { file } of [...store.tasks]) {
    for (const [name, change] of Object.entries(changes)) {
      const last = store.lastChange;
      try { await change(store.tasks.find((t) => t.file === file)); } catch { result[name].refused++; continue; }
      if (store.lastChange !== last) await store.undo();
      result[name][readFileSync(join(dir, file), 'utf8') === before.get(file) ? 'done' : 'different']++;
    }
  }
  console.log('tasks', store.tasks.length, '· files that need the user', store.problems.length);
  console.table(result);
  const same = JSON.stringify([...before]) === JSON.stringify([...all()]);
  console.log(same ? 'After undo, every file is the same as before.' : 'Some files are DIFFERENT.');
  process.exitCode = same ? 0 : 1;
} finally { rmSync(temp, { recursive: true, force: true }); }

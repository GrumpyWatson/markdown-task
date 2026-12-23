// Drives the real desktop program on Linux through WebKit's own driver.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const root = mkdtempSync(join(tmpdir(), 'brain-'));
const conf = mkdtempSync(join(tmpdir(), 'conf-'));
for (const d of ['tasks', 'projects']) mkdirSync(join(root, d));
const day = new Date().toLocaleDateString('sv');
const T = (t, x = '') => `---\ntype: Task\ntitle: "${t}"\nstatus: open\nfoo: [1,  2] # keep\n${x}dateCreated: 2026-12-01T10:00:00+01:00\n---\n\n## Notes\n`;
writeFileSync(join(root, 'tasks/2026-12-01 One.md'), T('One', `scheduled: ${day}\n`));
writeFileSync(join(root, 'tasks/2026-12-01 Two.md'), T('Two', `scheduled: ${day}\n`));
const gone = (t, d) => writeFileSync(join(root, `tasks/${t}.md`), T(t, `completedDate: ${d}\n`).replace('status: open', 'status: cancelled'));
// Deleted long ago means that nobody has touched the file since.
const longAgo = (t) => utimesSync(join(root, `tasks/${t}.md`), new Date('2026-01-03'), new Date('2026-01-03'));
gone('Old', '2026-01-02'); gone('Fresh', day); gone('Touched', '2026-01-02'); longAgo('Old');
writeFileSync(join(root, 'projects/Portal.md'), '---\ntype: Project\nstatus: Building\n---\n');
mkdirSync(join(conf, 'io.github.jnbp.markdown-task'));
const config = join(conf, 'io.github.jnbp.markdown-task/config.json');
writeFileSync(config, JSON.stringify({ folder: root, keep: 1 }));
const driver = spawn('WebKitWebDriver', ['--port=4555'], { env: { ...process.env, XDG_CONFIG_HOME: conf, XDG_DATA_HOME: conf, LANG: 'de_DE.UTF-8', TAURI_AUTOMATION: 'true', TAURI_WEBVIEW_AUTOMATION: 'true' }, stdio: 'inherit' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(800);
const wd = async (method, path, body) => { const r = await fetch(`http://127.0.0.1:4555${path}`, { method, body: body && JSON.stringify(body) }); const j = await r.json(); if (j.value?.error) throw new Error(`${path}: ${j.value.message}`); return j.value; };
let s;
try {
  const { sessionId } = await wd('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: `${process.cwd()}/src-tauri/target/${process.env.PROFILE ?? 'release'}/markdown-task` } } } });
  s = `/session/${sessionId}`;
  console.log('session'); await sleep(2500);
  const handles = await wd('GET', `${s}/window/handles`);
  const wins = {};
  for (const h of handles) { await wd('POST', `${s}/window`, { handle: h }); wins[(await wd('POST', `${s}/execute/sync`, { script: 'return location.hash', args: [] })) || 'main'] = h; }
  const use = (n) => wd('POST', `${s}/window`, { handle: wins[n] });
  const js = (script, ...args) => wd('POST', `${s}/execute/sync`, { script, args });
  const until = async (script, what) => { for (let i = 0; i < 60; i++) { if (await js(script)) return; await sleep(100); } throw new Error(`waited for: ${what}`); };
  const shot = async (n) => writeFileSync(`/tmp/shots/${n}.png`, Buffer.from(await wd('GET', `${s}/screenshot`), 'base64'));
  const keys = async (text) => wd('POST', `${s}/actions`, { actions: [{ type: 'key', id: 'k', actions: [...text].flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }] });
  const ok = (n) => console.log('ok  ', n);
  const file = (n) => readFileSync(join(root, 'tasks', n), 'utf8');
  await use('main');
  await until('return document.querySelectorAll(".row").length === 2', 'the folder opens by itself'); await sleep(400); await shot('a1-main'); ok('opens the folder it knows');
  await keys('e'); await sleep(700); assert.match(readdirSync(join(root, 'tasks')).map(file).join(), /status: done\nfoo: \[1,  2\] # keep/); await shot('a2-done'); ok('E finishes a task on disk');
  await keys('n'); await keys('Neu 01.02.2027 #por\uE004'); await sleep(200); await keys('\uE007'); await sleep(700);
  const made = readdirSync(join(root, 'tasks')).find((n) => n.endsWith('Neu.md')); assert.match(file(made), /scheduled: 2027-02-01\nlabels:\n  - "\[\[Portal\]\]"/); ok('new task with date and label');
  await keys('\uE00Cn/'); await sleep(300); await shot('a3-calendar'); await keys('\uE00C\uE00C'); 
  writeFileSync(join(root, 'tasks/2026-12-02 Agent.md'), T('Vom Agenten', `scheduled: ${day}\n`));
  await until('return [...document.querySelectorAll("nav button")].some((b) => /Von außen geändert\\s*1/.test(b.textContent))', 'outside change'); ok('shows what changed outside');
  // drag with the mouse, as WebKit does it
  const box = (sel) => js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]`);
  await keys('h'); await sleep(400);
  const x11 = (...a) => execFileSync('xdotool', a.map(String)).toString().trim();
  // A real mouse: the driver cannot start a drag in WebKit.
  const drag = async (from, to) => {
    const [a, b] = [await box(from), await box(to)];
    const id = x11('search', '--onlyvisible', '--name', '^Markdown Task$').split('\n')[0];
    const at = async (p) => { x11('mousemove', '--window', id, p[0], p[1]); await sleep(60); };
    await at(a); x11('mousedown', 1); await sleep(120);
    for (let i = 1; i <= 12; i++) await at([Math.round(a[0] + (b[0] - a[0]) * i / 12), Math.round(a[1] + (b[1] - a[1]) * i / 12)]);
    for (const d of [2, 0, 1]) await at([b[0] + d, b[1]]);
    await sleep(200); await shot('a3-drag'); x11('mouseup', 1); await sleep(1000);
  };
  const titles = () => js('return [...document.querySelectorAll(".row .txt")].map((n) => n.textContent)');
  const before = await titles();
  await drag('.row:not(.is-done) .pick', '.days button:nth-child(5)'); assert.equal((await titles()).length, before.length - 1); ok('drag to a day in WebKit');
  await js('document.querySelectorAll(".row")[1].id = "last"'); const order = await titles();
  await drag('#last .pick', '.row .check i'); assert.notDeepEqual(await titles(), order); ok('drag to reorder in WebKit');
  await js('[...document.querySelectorAll("nav button")].find((b) => b.textContent === "Papierkorb").click()'); await until('return document.querySelectorAll(".row").length === 3', 'trash');
  await js('const s = document.querySelector(".purgebar select"); s.value = "30"; s.dispatchEvent(new Event("change", { bubbles: true }))'); await until('return !!document.querySelector("dialog .danger")', 'question'); await sleep(300); await shot('a5-purge');
  assert.ok(existsSync(join(root, 'tasks/Old.md'))); await js('document.querySelector("dialog .danger").click()'); await sleep(900); await shot('a6-purged');
  assert.deepEqual([existsSync(join(root, 'tasks/Old.md')), existsSync(join(root, 'tasks/Fresh.md')), existsSync(join(conf, 'Trash/files/Old.md'))], [false, true, true]); ok('old files go to the trash of the system');
  gone('Later', '2026-01-03'); longAgo('Later'); await js('window.location.reload()'); await sleep(8500); assert.equal(existsSync(join(root, 'tasks/Later.md')), false); assert.ok(existsSync(join(root, 'tasks/Touched.md'))); assert.ok(existsSync(join(root, 'tasks/Fresh.md'))); ok('and by themselves after the next start');
  await js('[...document.querySelectorAll("nav button")].find((b) => b.textContent === "Einstellungen").click()'); await sleep(500);
  await js('const s = [...document.querySelectorAll("dialog select")].find((s) => [...s.options].some((o) => o.value === "suggest")); s.value = "suggest"; s.dispatchEvent(new Event("change", { bubbles: true })); s.scrollIntoView()'); await sleep(500); await shot('a4-settings');
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), { folder: root, mcp: 'suggest', lang: 'de', keep: 1 }); ok('AI access is set only here');
  await use('#quick'); await js('window.dispatchEvent(new Event("focus"))');
  await until('return !!document.querySelector(".quick .entry")', 'small window'); // The hidden window takes no real keys, so the events are sent to the page.
  await js('window.__type = (v) => { const i = document.querySelector(".entry input"); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); }; window.__key = (key) => document.querySelector(".entry input").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))');
  await js('window.__type("Anruf /")'); await until('return !!document.querySelector(".cal")', 'calendar'); await js('window.__key("Enter")'); await sleep(200); await js('window.__key("Enter")'); await sleep(800);
  assert.ok(readdirSync(join(root, 'tasks')).some((n) => n.endsWith('Anruf.md'))); ok('small window adds a task');
  assert.ok(!readdirSync(join(root, 'tasks')).some((n) => n.startsWith('.'))); ok('no temporary files left');
  await use('main'); await js('document.querySelector("dialog")?.close()'); await sleep(300); await js('[...document.querySelectorAll("nav button")].find((b) => b.textContent.startsWith("Heute")).click()'); await sleep(400);
  await js('document.querySelector(".row .pick").click()'); await sleep(300);
  await js('const t = document.querySelector("aside textarea"); t.focus(); t.value = "typed just before"; t.dispatchEvent(new Event("input", { bubbles: true })); window.__TAURI_INTERNALS__.invoke("quit")'); await sleep(1300);
  assert.ok(readdirSync(join(root, 'tasks')).map(file).some((t) => t.includes('typed just before'))); assert.equal(await js('return 1').then(() => 'runs', () => 'gone'), 'gone'); s = undefined; ok('quitting saves what is being typed');
} finally { if (s) await wd('DELETE', s).catch(() => undefined); driver.kill(); }

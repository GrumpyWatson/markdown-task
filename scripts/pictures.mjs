// Takes the pictures of the README from the built interface, with the invented samples. Run `npm run build` first.
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';

mkdirSync('docs', { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
// A Tuesday, so the samples spread over the week.
const NOW = new Date(2026, 11, 22, 10);
const scale = { deviceScaleFactor: 2, locale: 'en-GB' };
const large = new URL('../dist/Markdown Task Test.html', import.meta.url).href;
const wait = (p, ms = 700) => p.waitForTimeout(ms);
const data = (png) => `data:image/png;base64,${png.toString('base64')}`;

/** The large window with the samples, without the note that they are samples. */
async function open(look, size = { width: 1180, height: 890 }) {
  const p = await (await b.newContext({ ...scale, viewport: size })).newPage();
  await p.clock.install({ time: NOW });
  await p.addInitScript((look) => { Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }); localStorage.setItem('markdown-task', JSON.stringify({ lang: 'en', look, setup: true, practised: true, tips: true, read: ['day', 'week', 'month', 'table', 'review', 'waiting', 'flows', 'project', 'trash', 'board', 'area'], offered: ['calendar', 'raycast', 'daily', 'login'], morning: false, keys: { 'go:project:Customer Portal': 'b', 'go:week': 'mod+shift+w' }, known: { done: 3, undo: 3, day: 3, new: 3, steps: 3, wait: 3, nest: 3, move: 3, prio: 3, commands: 3 } })); }, look);
  await p.goto(large); await p.getByText('Try it with samples').click(); await p.waitForSelector('.row');
  await p.addStyleTag({ content: '.demo,.coach{display:none!important}' }); await wait(p);
  if (await p.locator('.coach button').count()) { await p.evaluate(() => [...document.querySelectorAll('.coach button')].at(-1)?.click()); await wait(p); }
  return p;
}
async function small(look) {
  const p = await (await b.newContext({ ...scale, viewport: { width: 520, height: 560 } })).newPage();
  await p.clock.install({ time: NOW });
  await p.addInitScript((look) => {
    localStorage.setItem('markdown-task', JSON.stringify({ lang: 'en', look, quick: 'day', calendar: true }));
    const day = new Date().toLocaleDateString('sv');
    const task = (title, label, extra = '') => `---\ntype: Task\ntitle: "${title}"\nstatus: open\nscheduled: ${day}\nlabels:\n  - "[[${label}]]"\n${extra}---\n`;
    const done = (t) => t.replace('open', `done\ncompletedDate: ${day}`);
    const files = { 'a.md': task('Agree the offer for phase 2', 'Customer Portal'), 'b.md': task('Agenda for the leadership meeting', 'Management'), 'c.md': task('Write up feedback on the pilot', 'AI Assistant'), 'd.md': done(task('Send the minutes', 'Customer Portal')), 'e.md': done(task('Check access rights', 'Customer Portal')) };
    let cb = 0;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = { transformCallback: (f) => { window[`_${++cb}`] = f; return cb; }, invoke: async (c, a) => {
      if (c === 'plugin:event|listen') { (window.__on ??= {})[a.event] = window[`_${a.handler}`]; return cb; }
      if (c === 'calendar_access') return 'granted';
      if (c === 'events') { const now = Date.now(); return [{ title: 'Weekly sync', start: now + 25 * 6e4, end: now + 55 * 6e4, all_day: false, place: '', text: '' }]; }
      return { folder: { id: '1', label: 'tasks', brain: true }, list: Object.keys(files).map((name) => ({ name, version: '1' })), read: files[(a?.path ?? '').replace('tasks/', '')], scan: [], names: [] }[c] ?? null;
    } };
  }, look);
  await p.goto(`${new URL('../dist/app/index.html', import.meta.url).href}#quick`); await p.waitForFunction(() => window.__on?.['quick-shown']);
  await p.evaluate(() => window.__on['quick-shown']({ payload: { at: 260, up: false } })); await wait(p, 1200);
  return p.screenshot({ omitBackground: true });
}
/** Puts pictures onto a soft background. */
async function stage(name, look, width, height, html) {
  const p = await (await b.newContext({ ...scale, viewport: { width, height } })).newPage();
  const dark = look === 'dark';
  await p.setContent(`<style>*{box-sizing:border-box}body{margin:0;width:${width}px;height:${height}px;overflow:hidden;position:relative;background:${dark ? 'radial-gradient(120% 120% at 20% 0,#27345f,#141722 60%)' : 'radial-gradient(120% 120% at 20% 0,#dbe5ff,#eef1f8 60%)'}}
    .w{position:absolute;border-radius:14px;overflow:hidden;box-shadow:0 30px 70px #0b163b${dark ? 'aa' : '3d'},0 0 0 1px ${dark ? '#ffffff1f' : '#0b163b1a'};background:${dark ? '#1c1f28' : '#fff'}}.b{height:32px;display:flex;align-items:center;gap:8px;padding-left:14px}.b i{width:12px;height:12px;border-radius:50%}
    .w img,.p{display:block}.p{position:absolute}</style>${html}`);
  await p.waitForTimeout(200); await p.screenshot({ path: `docs/${name}.png` });
}
const win = (png, x, y, w) => `<div class="w" style="left:${x}px;top:${y}px;width:${w}px"><div class="b"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></div><img src="${data(png)}" width="${w}"></div>`;

for (const look of ['light', 'dark']) {
  const p = await open(look);
  await p.locator('.row', { hasText: 'phase 2' }).locator('.pick').click(); await p.keyboard.press('ArrowRight'); await wait(p); await p.evaluate(() => document.activeElement?.blur());
  const main = await p.screenshot();
  await stage(`main-${look}`, look, 1280, 990, win(main, 50, 34, 1180));
  await stage(`small-${look}`, look, 620, 520, `<img class="p" src="${data(await small(look))}" width="520" style="left:50px;top:4px">`);
}
for (const name of ['week', 'month', 'table']) {
  const p = await open('light');
  await p.locator('nav button', { hasText: name[0].toUpperCase() + name.slice(1) }).click(); await wait(p, 900);
  if (name === 'table') { await p.locator('.btn.details').click(); await p.getByRole('button', { name: 'Columns' }).click(); await p.locator('.pop label', { hasText: 'Steps' }).click(); await wait(p); }
  await stage(name, 'light', 1280, 990, win(await p.screenshot(), 50, 34, 1180));
}
{
  const p = await open('light', { width: 1100, height: 760 });
  await p.keyboard.press('n'); await p.keyboard.type('Call Kim about the offer by Friday 2pm #cust !'); await wait(p);
  const top = await p.locator('.entry').first().boundingBox();
  const clip = { x: top.x - 8, y: top.y - 8, width: top.width + 16, height: top.height + 16 };
  await stage('entry', 'light', 620, 520, `<div class="w" style="left:30px;top:130px;width:560px;border-radius:18px"><img src="${data(await p.screenshot({ clip }))}" width="560"></div>`);
  await p.screenshot({ path: '/tmp/shots/entry-full.png' });
}
{
  const p = await open('light', { width: 760, height: 700 });
  await p.keyboard.press('Meta+k'); await wait(p); await p.keyboard.type('Go to'); await wait(p);
  await stage('keys', 'light', 620, 520, `<img class="p" style="left:100px;top:22px;border-radius:14px;box-shadow:0 30px 70px #0b163b3d" width="420" src="${data(await p.locator('dialog').screenshot())}">`);
}
await b.close();

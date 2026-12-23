// Opens the small window in Chrome, with a stand-in for the desktop shell, in every look and language.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('/tmp/shots', { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const errors = [];
for (const [quick, lang, look] of [['day', 'de', 'light'], ['slim', 'en', 'dark'], ['input', 'de', 'light']]) {
  const p = await (await b.newContext({ viewport: { width: 520, height: 660 } })).newPage();
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.addInitScript((s) => {
    localStorage.setItem('markdown-task', JSON.stringify(s));
    const day = new Date().toLocaleDateString('sv');
    const task = (t, x) => `---\ntype: Task\ntitle: "${t}"\nstatus: open\nscheduled: ${day}\n${x}---\n`;
    const quickRing = s.quick === 'day' ? 'remindAt: 2020-01-01T08:00\n' : '';
    const files = { 'a.md': task('Review the offer', quickRing + 'projects:\n  - "[[Portal]]"\n'), 'b.md': task('Agenda for Monday', ''), 'c.md': task('Weekly report', '').replace('open', `done\ncompletedDate: ${day}`) };
    let cb = 0; window.__calls = [];
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = { transformCallback: (f) => { window[`_${++cb}`] = f; return cb; }, invoke: async (c, a) => {
      window.__calls.push(c);
      if (c === 'take_text') { const t = window.__text; window.__text = null; return t ?? null; }
      if (c === 'calendar_access') return 'granted';
      if (c === 'events') { const now = Date.now(); return [{ title: 'Team call', start: now + 5 * 6e4, end: now + 65 * 6e4, all_day: false, place: '', text: 'https://teams.microsoft.com/l/x' }]; }
      const name = (a?.path ?? '').replace('tasks/', '');
      if (c === 'plugin:event|listen') { (window.__on ??= {})[a.event] = window[`_${a.handler}`]; return cb; }
      if (c === 'write' || c === 'create') { files[name] = a.content ?? a.text; return null; }
      return { folder: { label: 'tasks', brain: true }, list: Object.entries(files).map(([n, t]) => ({ name: n, version: String(t.length) + t.slice(40, 90) })), read: files[name], scan: [], names: [] }[c] ?? null;
    } };
  }, { quick, lang, look, calendar: quick === 'day' });
  await p.goto(`${new URL('../dist/app/index.html', import.meta.url).href}#quick`); await p.waitForFunction(() => window.__on?.['quick-shown']); await p.waitForTimeout(200);
  assert.ok(!(await p.locator('.quick').isVisible()), 'empty until it is opened');
  await p.evaluate(() => window.__on['quick-shown']({ payload: { at: 260, up: false } })); await p.waitForTimeout(90); await p.screenshot({ path: `/tmp/shots/q-${quick}-0.png` }); await p.waitForTimeout(900);
  assert.equal(await p.evaluate(() => document.activeElement.tagName), 'INPUT');
  assert.equal(await p.locator('.agenda').count(), quick === 'day' ? 1 : 0); if (quick === 'day') assert.match(await p.locator('.agenda').innerText(), /Team call[\s\S]*Beitreten/);
  if (quick === 'day') { assert.equal(await p.locator('.ringone').count(), 1); await p.screenshot({ path: '/tmp/shots/r4-quick.png' }); await p.locator('.ringone').getByText('Okay').click(); await p.waitForTimeout(500); assert.equal(await p.locator('.ringone').count(), 0); }
  if (quick === 'input') { assert.equal(await p.locator('.row').count(), 0); await p.keyboard.press('ArrowDown'); }
  assert.equal(await p.locator('.row').count(), 2); await p.waitForTimeout(500); await p.screenshot({ path: `/tmp/shots/q-${quick}-1.png` });
  await p.locator('.row .check').first().click(); await p.waitForTimeout(800); assert.equal(await p.locator('.row.is-done').count(), 1);
  if (quick === 'day') assert.equal(await p.locator('.ring span').innerText(), '2/3');
  await p.locator('input').click(); await p.keyboard.type('Call Kim !'); await p.waitForTimeout(400); await p.screenshot({ path: `/tmp/shots/q-${quick}-2.png` }); await p.keyboard.press('Enter'); await p.waitForTimeout(500); assert.equal(await p.locator('.row').count(), 3);
  if (quick === 'slim') {
    await p.evaluate(() => { window.__text = 'Hello Kim,\nplease look at https://example.org/x'; window.__on['quick-text']({ payload: null }); }); await p.waitForTimeout(300);
    assert.equal(await p.locator('input').inputValue(), 'Hello Kim,'); assert.match(await p.locator('.chips').innerText(), /With a note, 2 lines/); await p.screenshot({ path: '/tmp/shots/q-text.png' });
    await p.keyboard.press('Enter'); await p.waitForTimeout(500); assert.equal(await p.locator('input').inputValue(), ''); assert.equal(await p.locator('.chips').count(), 0); await p.keyboard.type('/'); await p.waitForTimeout(400); await p.screenshot({ path: '/tmp/shots/q-cal.png' }); await p.keyboard.press('Escape'); }
  await p.keyboard.press('Escape'); assert.ok((await p.evaluate(() => window.__calls)).includes('hide_quick'));
  await p.evaluate(() => window.__on['quick-closing']({ payload: null })); await p.waitForTimeout(250); assert.ok(!(await p.locator('.quick').isVisible()));
  console.log('ok  ', quick, lang);
}
console.log('errors', errors); await b.close();

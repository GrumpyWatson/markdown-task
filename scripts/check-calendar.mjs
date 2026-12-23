// The large window with a stand-in for the desktop shell and its calendar: off, asked, allowed and refused.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('/tmp/shots', { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const errors = [];
const shell = (answer) => {
    const day = new Date().toLocaleDateString('sv');
    const files = Object.fromEntries(['Review the offer', 'Agenda for Monday', 'Weekly report'].map((t, i) => [`${i}.md`, `---\ntype: Task\ntitle: "${t}"\nstatus: open\nscheduled: ${day}\n---\n`]));
    let cb = 0; let access = 'ask'; window.__calls = [];
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = { transformCallback: (f) => { window[`_${++cb}`] = f; return cb; }, invoke: async (c, a) => {
      window.__calls.push(c);
      if (c === 'plugin:event|listen') { (window.__on ??= {})[a.event] = window[`_${a.handler}`]; return cb; }
      if (c === 'check_update') throw 'none';
      if (c === 'keep_settings') { sessionStorage.setItem('kept', a.text); return null; }
      if (c === 'kept_settings') return sessionStorage.getItem('kept') ?? JSON.stringify({ app: 'markdown-task', settings: { lang: 'de', look: 'light', setup: true } });
      if (c === 'calendar_ask') return (access = answer);
      if (c === 'events') { const now = Date.now(); const e = (title, from, to, text = '') => ({ title, start: now + from * 6e4, end: now + to * 6e4, all_day: false, place: '', text }); return [{ ...e('Urlaub Kim', -600, 600), all_day: true }, e('Stand-up', -50, -35), e('Abstimmung Phase 2', 10, 70, 'https://teams.microsoft.com/l/x'), e('Teamrunde mit einem recht langen Namen, der nicht ganz in die Zeile passt', 90, 150)]; }
      return { calendar_access: access, calendars: [{ id: '1', title: 'Arbeit', account: 'Exchange' }, { id: '2', title: 'Geburtstage', account: 'Andere' }], preferences: { mcp: 'off', server: '/x', shortcut: '', autostart: false, login_window: false, version: '0.1.0' }, raycast_status: 'ready', language: 'de', folder: { label: 'tasks', brain: true }, list: Object.entries(files).map(([name, t]) => ({ name, version: String(t.length) })), read: files[(a?.path ?? '').replace('tasks/', '')], scan: [], names: [] }[c] ?? null;
    } };
  };
for (const answer of ['granted', 'denied']) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await p.addInitScript(shell, answer);
  await p.goto(new URL('../dist/app/index.html', import.meta.url).href); await p.waitForSelector('.row'); await p.waitForTimeout(600);
  assert.equal(await p.locator('.agenda').count(), 0); assert.ok(!(await p.evaluate(() => window.__calls)).includes('events'), 'off means never read');
  await p.getByText('Einstellungen', { exact: true }).click(); await p.locator('summary', { hasText: 'Erinnern' }).click(); await p.waitForTimeout(300);
  assert.ok(!(await p.evaluate(() => window.__calls)).includes('calendar_ask'), 'asks only after the switch');
  await p.locator('.switch', { hasText: 'Termine des Tages zeigen' }).locator('input').check(); await p.waitForTimeout(400);
  await p.locator('.switch', { hasText: 'Termine des Tages zeigen' }).scrollIntoViewIfNeeded(); await p.screenshot({ path: `/tmp/shots/c-${answer}-settings.png` });
  if (answer === 'granted') assert.ok(await p.getByText('Geburtstage').isVisible()); else assert.ok(await p.getByText('Systemeinstellungen öffnen').isVisible());
  await p.locator('dialog > .acts .btn.main').click(); await p.waitForTimeout(400);
  await p.evaluate(() => dispatchEvent(new Event('focus'))); await p.waitForTimeout(300);
  if (answer === 'denied') { assert.match(await p.locator('.agenda').innerText(), /Kein Zugriff/); await p.locator('.agenda').click(); await p.waitForTimeout(500); assert.ok(await p.getByText('Systemeinstellungen öffnen').isVisible()); console.log('ok   refused'); continue; }
  assert.match(await p.locator('.agenda').innerText(), /Abstimmung Phase 2[\s\S]*danach 1 weiterer, noch 2 Std\. Termine[\s\S]*Beitreten/); await p.screenshot({ path: '/tmp/shots/c-line.png' });
  await p.locator('.agenda .grow').click(); await p.waitForTimeout(200); assert.equal(await p.locator('.agenda li').count(), 4); await p.screenshot({ path: '/tmp/shots/c-open.png' });
  await p.locator('nav button', { hasText: 'Woche' }).click(); await p.waitForTimeout(200); assert.equal(await p.locator('.agenda').count(), 0); console.log('ok   allowed');
}
{
  // The offer inside the app: once, for one thing, and gone after an answer.
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.addInitScript(shell, 'granted');
  await p.goto(new URL('../dist/app/index.html', import.meta.url).href); await p.waitForSelector('.offer'); assert.equal(await p.locator('.offer').count(), 1); assert.match(await p.locator('.offer').innerText(), /Deine Termine hier sehen/); await p.waitForTimeout(400); await p.screenshot({ path: '/tmp/shots/o-offer.png' });
  assert.ok(!(await p.evaluate(() => window.__calls)).includes('calendar_ask')); await p.locator('.offer .btn.main').click(); await p.waitForSelector('.agenda .evname'); assert.equal(await p.locator('.offer').count(), 0); console.log('ok   offer accepted');
  const kept = JSON.parse(await p.evaluate(() => localStorage.getItem('markdown-task'))); assert.deepEqual([kept.calendar, kept.offered], [true, ['calendar']]);
  await p.reload(); await p.waitForSelector('.row'); await p.waitForTimeout(700); assert.equal(await p.locator('.offer').count(), 0, 'one a day');
  await p.evaluate(() => localStorage.setItem('markdown-task-offer', '2020-01-01')); await p.reload(); await p.waitForSelector('.offer'); assert.match(await p.locator('.offer').innerText(), /Raycast/); await p.locator('.offer .plain').click();
  await p.evaluate(() => localStorage.setItem('markdown-task-offer', '2020-01-01')); await p.reload(); await p.waitForSelector('.offer'); assert.match(await p.locator('.offer').innerText(), /Morgens kurz erinnern/); console.log('ok   never the same offer twice');
}
console.log('errors', errors); await b.close();

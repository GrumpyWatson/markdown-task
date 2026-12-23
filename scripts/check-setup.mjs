// Walks through the first start of the desktop app in Chrome, with a stand-in for the desktop shell.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const c = await b.newContext({ viewport: { width: 1240, height: 820 }, locale: 'de-DE' }); const p = await c.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.addInitScript(() => { let cb = 0; const day = new Date().toLocaleDateString('sv'); const files = { 'a.md': `---\ntype: Task\ntitle: "Echte Aufgabe"\nstatus: open\nscheduled: ${day}\n---\n` }; let folder = null; let newer = null; window.__calls = []; window.__newer = (v) => { newer = v; };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = { transformCallback: (f) => { window[`_${++cb}`] = f; return cb; }, invoke: async (c, a) => { window.__calls.push(c); if (c === 'plugin:event|listen') { (window.__on ??= {})[a.event] = window[`_${a.handler}`]; return cb; } if (c === 'pick_folder') return (folder = { label: 'brain/tasks', brain: true }); if (c === 'check_update') { if (!newer) throw 'none'; return { current: '0.1.0', newer }; } if (c === 'calendar_access') return 'ask'; return { folder, language: 'de', raycast_status: 'ready', list: Object.entries(files).map(([name, t]) => ({ name, version: String(t.length) })), read: files[(a?.path ?? '').replace('tasks/', '')], scan: [], names: [], preferences: { mcp: 'off', server: '/x', shortcut: 'Control+Alt+Space', autostart: false, version: '0.1.0' } }[c] ?? null; } }; });
await p.goto(new URL('../dist/app/index.html', import.meta.url).href); await p.getByText('Wo liegen deine Aufgaben?').waitFor();
await p.getByText('Ordner wählen').click(); 
await p.getByText('Weiter', { exact: true }).click(); await p.locator('.options label').nth(1).click(); 
await p.getByText('Weiter', { exact: true }).click(); 
await p.getByText('Was soll die App übernehmen?').waitFor(); await p.locator('.switch', { hasText: 'Um 9 Uhr' }).locator('input').check(); await p.waitForTimeout(400); await p.screenshot({ path: '/tmp/shots/o-setup.png' }); await p.getByText('Weiter', { exact: true }).click();
assert.ok(!(await p.evaluate(() => window.__calls)).includes('check_update'), 'no network before the setup is finished');
await p.getByText('Weiter', { exact: true }).click(); await p.waitForTimeout(400); await p.getByText('Kurz üben').click(); await p.locator('.coach').waitFor(); await p.getByText('Überspringen').click(); await p.getByText('Echte Aufgabe').first().waitFor(); console.log('ok   setup, practice, then the real folder');
await p.waitForTimeout(400); await p.evaluate(() => window.__on['check-update']({ payload: null })); await p.getByText('Es ist noch keine Version veröffentlicht.').waitFor();
await p.evaluate(() => window.__newer('0.2.0')); await p.locator('.card', { hasText: 'Updates' }).getByText('Nach Updates suchen', { exact: true }).click(); await p.getByText('Version 0.2.0 herunterladen').waitFor(); await p.waitForTimeout(200); await p.locator('.card').first().scrollIntoViewIfNeeded();  console.log('ok   updates');
await p.reload(); await p.getByText('Echte Aufgabe').first().waitFor().catch(() => 0); console.log('errors', errors); await b.close();

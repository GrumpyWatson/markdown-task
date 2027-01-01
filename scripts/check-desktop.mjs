// The parts that only the desktop app has, in Chrome with a stand-in for the shell: first start, small window, calendar, offers.
import assert from 'node:assert/strict';
import { TODAY, finish, ok, open, page, settle, shell, taskFile } from './browser.mjs';

const files = { '1.md': taskFile('Angebot prüfen'), '2.md': taskFile('Agenda schreiben', `scheduled: ${TODAY}\nremindAt: ${TODAY}T09:00\n`), '3.md': taskFile('Später', '') };
const kept = (settings) => JSON.stringify({ app: 'markdown-task', settings: { setup: true, practised: true, offered: ['calendar', 'raycast', 'daily', 'login'], ...settings } });
const calls = (p, name) => p.evaluate((n) => window.calls.filter((c) => c[0] === n).map((c) => c[1]), name);

// ---------- first start ----------
let p = await open();
await p.addInitScript(shell, { answers: { folder: null, pick_folder: { id: '1', label: 'notes', brain: false } }, files });
await p.goto(page('app/index.html'));
await p.locator('.setup').waitFor();
await p.locator('.setupstep button', { hasText: /wählen/ }).first().click();
await p.locator('.picked').waitFor();
// The last step has no "next", but the choice to practise first.
const next = p.locator('.setupnav > .btn:last-child:not(:first-child), .setupnav > span + .btn');
while (await next.count() && await p.locator('.setupnav').evaluate((n) => n.childElementCount > 1)) { await next.click(); await settle(p); }
await p.locator('.setupstep .btn.main').click();
await p.locator('.coach').waitFor();
await p.getByText('Überspringen').click();
await settle(p);
assert.ok(await p.locator('.row', { hasText: 'Angebot prüfen' }).isVisible());
ok('setup, practice, then the own folder');

// ---------- small window ----------
for (const quick of ['day', 'slim', 'input']) {
  p = await open({ viewport: { width: 520, height: 660 } });
  await p.addInitScript((text) => localStorage.setItem('markdown-task', JSON.stringify(JSON.parse(text).settings)), kept({ quick, lang: 'en' }));
  await p.addInitScript(shell, { files });
  await p.goto(`${page('app/index.html')}#quick`);
  await settle(p);
  await p.evaluate(() => window.tell('quick-shown', { at: 260, up: false }));
  await settle(p, 600);
  assert.ok(await p.locator('.quick.open').isVisible());
  assert.ok(await p.locator('.ringing').isVisible(), 'a reminder that is due');
  assert.equal(await p.locator('.qlist .row').count(), quick === 'input' ? 0 : 2);
  assert.ok(await p.locator('.entry input').evaluate((e) => e === document.activeElement));
  await p.keyboard.type('Call Kim tomorrow');
  await p.keyboard.press('Enter');
  await settle(p);
  assert.match((await calls(p, 'create')).at(-1).text, /title: "Call Kim"[\s\S]*scheduled: 2026-12-16/);
  await p.evaluate(() => window.tell('undo'));
  await settle(p);
  assert.match((await calls(p, 'write')).at(-1).text, /status: cancelled/);
  await p.keyboard.press('Escape');
  assert.equal((await calls(p, 'hide_quick')).length, 1);
  ok(`small window: ${quick}`);
}

// ---------- calendar ----------
const start = async (answers, settings = {}) => {
  p = await open();
  await p.addInitScript(shell, { files, answers: { kept_settings: kept(settings), ...answers } });
  await p.goto(page('app/index.html'));
  await p.locator('.row').first().waitFor();
  await settle(p);
};
const clockNow = new Date(`${TODAY}T10:00`).getTime();
const event = (title, from, to, text = '') => ({ title, start: clockNow + from * 60_000, end: clockNow + to * 60_000, all_day: false, place: '', text });
const events = [event('Stand-up', -60, -30), event('Abstimmung', 15, 60, 'https://teams.microsoft.com/l/x'), event('Runde', 90, 150)];
await start({ calendar_access: 'granted', events });
assert.equal(await p.locator('.agenda').count(), 0);
assert.equal((await calls(p, 'events')).length, 0, 'off means never read');
await start({ calendar_access: 'granted', events }, { calendar: true });
assert.match(await p.locator('.agenda').innerText(), /Abstimmung[\s\S]*Beitreten/);
await p.locator('.agenda .grow').click();
assert.equal(await p.locator('.agenda li').count(), 3);
await start({ calendar_access: 'denied' }, { calendar: true });
assert.match(await p.locator('.agenda').innerText(), /Kein Zugriff/);
ok('events of the day');

// ---------- offers and quitting ----------
await start({ calendar_access: 'ask' }, { offered: [] });
await p.locator('.offer').waitFor();
await p.locator('.offer .plain').click();
await settle(p);
assert.equal(await p.locator('.offer').count(), 0);
assert.match((await calls(p, 'keep_settings')).at(-1).text, /"offered": \[\s*"calendar"/);
ok('an offer comes once');

await p.locator('.row .pick').first().click();
await p.locator('aside textarea').fill('typed just before');
await p.evaluate(() => window.tell('quitting'));
await settle(p, 600);
assert.match((await calls(p, 'write')).at(-1).text, /typed just before/);
assert.equal((await calls(p, 'quit_now')).length, 1);
ok('quitting saves first');
await finish();

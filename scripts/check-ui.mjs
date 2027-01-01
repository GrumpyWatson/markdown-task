// Drives the built file in Chrome, with a private browser folder standing in for a real one.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const html = readFileSync('dist/Markdown Task Test.html');
const server = createServer((_, r) => { r.setHeader('content-type', 'text/html'); r.end(html); }).listen(0);
const url = `http://localhost:${server.address().port}/`;
mkdirSync('/tmp/shots', { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
// A Tuesday: the samples spread over the week, so what is on screen must not depend on when this runs.
const NOW = new Date(2026, 11, 22, 10);
const page = async (opt = {}) => { const c = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE', ...opt }); await c.clock.install({ time: NOW }); const p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); return p; };
const ok = (n) => console.log('ok  ', n);
const h1 = (p) => p.locator('h1').innerText();
const names = (p) => p.locator('.row .name').allInnerTexts();
const toast = (p) => p.locator('.toast p').innerText();

// 1. demo, opened as a plain file
let p = await page();
await p.goto(pathToFileURL('dist/Markdown Task Test.html').href);
await p.screenshot({ path: '/tmp/shots/0-start.png' });
await p.getByText('Mit Beispielen ausprobieren').click();
await p.waitForSelector('.row');
// the practice round, driven like a person would
await p.waitForTimeout(500); await p.screenshot({ path: '/tmp/shots/1-light.png' });
const card = () => p.locator('.coach h2').innerText();
assert.match(await card(), /Abhaken/); await p.keyboard.press('e'); await p.waitForTimeout(150); await p.screenshot({ path: '/tmp/shots/m1.png' }); await p.waitForTimeout(400);
assert.match(await card(), /Rückgängig/); await p.keyboard.press('Control+z'); await p.waitForTimeout(500);
assert.match(await card(), /Tag legen/); await p.keyboard.press('2'); await p.waitForTimeout(200); await p.screenshot({ path: '/tmp/shots/m2.png' }); await p.waitForTimeout(500);
assert.match(await card(), /Neue Aufgabe/); await p.keyboard.press('n'); await p.waitForTimeout(50); await p.keyboard.type('Üben'); await p.keyboard.press('Enter'); await p.locator('h1').click(); await p.waitForTimeout(400);
assert.match(await card(), /Schritte/); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400); await p.keyboard.press('Escape');
assert.match(await card(), /Alles andere/); await p.keyboard.press('?'); await p.waitForSelector('.cmds'); await p.waitForTimeout(250); await p.screenshot({ path: '/tmp/shots/8-commands.png' });
await p.keyboard.type('Woche'); await p.keyboard.press('Enter'); await p.waitForTimeout(500); assert.equal(await h1(p), 'Woche'); await p.screenshot({ path: '/tmp/shots/9-week.png' });
await p.locator('.coach .btn').click(); await p.keyboard.press('h'); await p.waitForTimeout(100); for (let i = 0; i < 4; i++) { await p.keyboard.press('Control+z'); await p.waitForTimeout(60); } await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(500); ok('practice round and command list');
const row = (t) => p.locator('.row', { hasText: t });
const n0 = (await names(p)).length;
await row('Agenda').locator('.check').first().click();
await p.waitForSelector('.row.is-done'); assert.equal(await toast(p), 'Erledigt');
await p.keyboard.press('Control+z'); await p.waitForFunction(() => !document.querySelector('.row.is-done')); ok('check off and undo');
await row('Wochenbericht').locator('.check').first().click(); await p.waitForTimeout(100); assert.match(await toast(p), /Nächstes Mal/); await p.locator('.toast button').click(); await p.waitForTimeout(100);
assert.equal((await names(p)).length, n0); ok('repeating task moves on');
await p.keyboard.press('n'); await p.waitForSelector('.help'); await p.waitForTimeout(250); await p.screenshot({ path: '/tmp/shots/14-help.png' });
await p.locator('.help button').first().click(); await p.keyboard.type('kun'); await p.waitForTimeout(80); await p.screenshot({ path: '/tmp/shots/15-tag.png' }); await p.keyboard.press('Tab'); assert.equal(await p.locator('.entry input').inputValue(), '#Kundenportal '); await p.keyboard.press('Escape'); ok('help and project names while typing');
await p.keyboard.press('n'); await p.locator('.entry input').fill(''); await p.keyboard.type('01.02.2027'); assert.match(await p.locator('.chips').innerText(), /1\. Feb\. 2027/); await p.locator('.entry input').fill(''); await p.keyboard.type('Messe planen /'); await p.waitForSelector('.cal'); await p.keyboard.press('PageDown'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(250); await p.screenshot({ path: '/tmp/shots/16-cal.png' });
await p.keyboard.press('Enter'); await p.keyboard.type('/'); await p.waitForSelector('.cal'); await p.locator('.cal .help button').nth(2).click(); assert.match(await p.locator('.entry input').inputValue(), /^Messe planen bis \d\d\.\d\d\.\d{4} am \d\d\.\d\d\.\d{4} $/); assert.equal(await p.locator('.chips button').count(), 2);
await p.keyboard.press('Enter'); await p.waitForTimeout(400); assert.equal(await h1(p), 'Später'); await p.keyboard.press('Escape'); await p.locator('h1').click(); await p.keyboard.press('Control+z'); await p.waitForTimeout(100); await p.keyboard.press('h'); ok('dates and calendar');
await p.keyboard.press('n'); await p.locator('.entry input').focus(); await p.locator('.entry input').fill(''); await p.keyboard.type('Angebot prüfen bis Freitag #Kundenportal !');
await p.screenshot({ path: '/tmp/shots/2-entry.png' });
assert.equal(await p.locator('.chips button').count(), 3);
await p.keyboard.press('Enter'); await p.waitForTimeout(150); assert.equal(await toast(p), 'Aufgabe angelegt'); assert.ok((await names(p)).some((x) => x.includes('Angebot prüfen'))); ok('quick entry');
await p.locator('[data-nav=today]').click();
// steps
await row('Feedback').locator('.tog').click(); await row('Feedback').locator('.steps input').fill('Neu'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
assert.equal(await row('Feedback').locator('.step').count(), 3); await row('Feedback').locator('.step .check').first().click(); await p.waitForTimeout(100); assert.match(await row('Feedback').locator('.tog').innerText(), /1\/3/); ok('steps');
// drag
const drag = async (from, to, pos) => { await from.dragTo(to, pos ? { targetPosition: pos } : {}); await p.waitForTimeout(200); };
await drag(row('Agenda').locator('.pick'), p.locator('.days button').nth(1)); assert.ok(!(await names(p)).some((x) => x.includes('Agenda'))); assert.match(await toast(p), /Liegt jetzt/); ok('drag to a day');
const before = await names(p);
await drag(row(before.at(-1)).locator('.pick'), p.locator('.row').first(), { x: 200, y: 4 }); assert.equal((await names(p))[0], before.at(-1)); ok('drag to reorder');
await drag(row('Feedback').locator('.step').nth(1), p.locator('[data-nav=today]')); assert.ok((await names(p)).includes('Drei Punkte festhalten')); ok('drag a step out');
await drag(row('Drei Punkte').locator('.pick'), row('Feedback').locator('.steps'), { x: 200, y: 15 });
assert.ok(await p.getByText('Zum Schritt machen?').isVisible()); await p.locator('dialog .btn.main').click(); await p.waitForTimeout(200);
assert.ok(!(await names(p)).includes('Drei Punkte festhalten')); assert.equal(await row('Feedback').locator('.step').count(), 3); ok('drag into a task, asks first');
await drag(row('Lizenzmodell').locator('.pick'), p.locator('[data-nav=waiting]')); assert.equal(await h1(p), 'Warten auf'); await p.keyboard.type('Kim'); await p.keyboard.press('Enter'); await p.waitForTimeout(150); assert.match(await row('Lizenzmodell').innerText(), /Kim/); ok('waiting for');
await p.screenshot({ path: '/tmp/shots/3-waiting.png' });
await p.locator('nav button', { hasText: 'Kundenportal' }).click(); await p.screenshot({ path: '/tmp/shots/4-project.png' });
await p.keyboard.press('h'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('5'); await p.waitForTimeout(100); ok('number keys');
for (let i = 0; i < 40; i++) { await p.keyboard.press('Control+z'); await p.waitForTimeout(25); } assert.equal((await names(p)).length, n0); ok('undo all the way back');
await p.waitForTimeout(300);
await p.locator('nav button', { hasText: 'Eingang' }).click(); await p.waitForTimeout(500); await p.screenshot({ path: '/tmp/shots/n3.png' }); assert.equal(await p.locator('.row').count(), 2);
await p.keyboard.press('3'); await p.waitForTimeout(500); assert.match(await toast(p), /Backlog/); await p.keyboard.press('1'); await p.waitForTimeout(500); assert.ok(await p.getByText('Der Eingang ist leer.').isVisible()); ok('clarify');
await p.locator('nav button', { hasText: 'Abläufe' }).click(); await p.waitForTimeout(300); await p.screenshot({ path: '/tmp/shots/11-flows.png' }); await p.locator('.flow .btn').first().dblclick(); await p.waitForTimeout(500); assert.equal(await row('Angebot erstellen').count(), 1); assert.equal(await row('Angebot erstellen').locator('.step').count(), 5); ok('flow becomes a task with steps');
await p.locator('nav button', { hasText: 'Woche' }).click(); await p.waitForTimeout(400); await p.locator('.wcard', { hasText: 'Protokoll' }).dragTo(p.locator('.wcol').nth(4)); await p.waitForTimeout(500); assert.match(await p.locator('.wcol').nth(4).innerText(), /Protokoll/); ok('week, drag to another day');
await p.keyboard.press('h'); await p.waitForTimeout(300);
while (!(await p.locator('.tip', { hasText: 'Führungstreffen' }).count())) { await p.locator('.tip .plain').first().click(); await p.waitForTimeout(80); }
await p.locator('.tip', { hasText: 'Führungstreffen' }).locator('.btn').click(); await p.waitForTimeout(500); assert.equal(await row('Agenda').locator('.step').count(), 3); ok('suggestion adds the steps of a flow');
if (await p.locator('.tip').count()) { const first = await p.locator('.tip b').first().innerText(); await p.locator('.tip .plain').first().click(); await p.waitForTimeout(100); assert.ok(!(await p.locator('.tip b').allInnerTexts()).includes(first)); } ok('a no is remembered');
await p.keyboard.press('h'); await p.waitForTimeout(400); while (await p.locator('.row:not(.is-done) > .line .check').count()) { const t = await p.locator('.row:not(.is-done) .name').first().innerText(); await p.locator('.row:not(.is-done) > .line .check').first().click(); await p.waitForTimeout(400); if (t.includes('Wochenbericht')) continue; }
await p.waitForTimeout(900); assert.ok(await p.getByText('Alles geschafft').isVisible()); await p.screenshot({ path: '/tmp/shots/12-finished.png' }); ok('all done');
await p.keyboard.press('Control+z'); await p.waitForTimeout(300);
// order and importance of steps, priority by key
const steps = () => row('Angebot für Phase 2').locator('.step .txt').allInnerTexts();
await row('Angebot für Phase 2').locator('.pick').click(); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400);
const s0 = await steps(); assert.equal(s0.length, 4); await p.keyboard.press('ArrowUp'); await p.waitForTimeout(80); await p.keyboard.press('Alt+ArrowUp'); await p.waitForTimeout(400);
assert.deepEqual(await steps(), [s0[0], s0[1], s0[3], s0[2]]); await p.keyboard.press('p'); await p.waitForTimeout(300); assert.equal(await row('Angebot für Phase 2').locator('.mark.on').count(), 2); await p.screenshot({ path: '/tmp/shots/n1.png' });
await row('Angebot für Phase 2').locator('.step').nth(3).dragTo(row('Angebot für Phase 2').locator('.step').first(), { targetPosition: { x: 200, y: 4 } }); await p.waitForTimeout(400); assert.deepEqual(await steps(), [s0[2], s0[0], s0[1], s0[3]]); ok('steps: order by key and mouse, important');
await p.locator('h1').click(); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('p'); await p.waitForTimeout(300); assert.equal(await toast(p), 'Priorität: hoch'); ok('priority by key');
await p.getByText('Einstellungen').click(); await p.locator('summary', { hasText: 'Bereiche' }).click(); await p.locator('dialog input[aria-label=Board][type=checkbox]').check(); await p.locator('dialog .btn.main').click(); await p.locator('nav button', { hasText: 'Board' }).click(); await p.waitForTimeout(500); await p.screenshot({ path: '/tmp/shots/n2.png' });
await p.locator('.wcard', { hasText: 'Protokoll' }).dragTo(p.locator('[data-status=in-progress]')); await p.waitForTimeout(500); assert.match(await p.locator('[data-status=in-progress]').innerText(), /Protokoll/); await p.locator('.wcard', { hasText: 'Protokoll' }).click(); await p.keyboard.press('4'); await p.waitForTimeout(500); assert.match(await p.locator('[data-status=done]').innerText(), /Protokoll/); ok('board');
await p.getByText('Verstanden').click(); await p.keyboard.press('h'); await p.waitForTimeout(200);
const type = async (s) => { await p.keyboard.press('n'); await p.locator('.entry input').fill(s); await p.waitForTimeout(80); };
assert.equal(await p.locator('.days .key').count(), 5); assert.equal(await p.locator('.warn').count(), 0);
await type('Logo als Datei @Kim'); await p.screenshot({ path: '/tmp/shots/a1-waiting.png' }); await p.keyboard.press('Enter'); await p.waitForTimeout(400); assert.equal(await h1(p), 'Warten auf'); assert.match(await row('Logo als Datei').innerText(), /Kim/); await p.locator('h1').click(); ok('waiting while typing');
await type('Messe besuchen ?'); await p.keyboard.press('Enter'); await p.waitForTimeout(400); assert.equal(await h1(p), 'Eingang'); await p.locator('h1').click(); ok('inbox while typing');
await p.locator('.addarea').click(); await p.waitForSelector('dialog[open]'); await p.keyboard.type('Einkaufen'); await p.screenshot({ path: '/tmp/shots/a2-area.png' }); await p.keyboard.press('Enter'); await p.waitForTimeout(400); assert.equal(await h1(p), 'Einkaufen');
await type('Milch'); await p.keyboard.press('Enter'); await p.waitForTimeout(400); assert.equal(await row('Milch').count(), 1); await p.locator('h1').click(); await p.keyboard.press('h'); await type('Brot #einkaufen'); await p.keyboard.press('Enter'); await p.waitForTimeout(400); await p.locator('h1').click(); await row('Brot').locator('.pick').click(); await p.waitForTimeout(200); await p.screenshot({ path: '/tmp/shots/a3-today.png' });
await p.locator('nav button', { hasText: 'Einkaufen' }).click(); await p.waitForTimeout(300); assert.equal(await p.locator('.row').count(), 2); await p.screenshot({ path: '/tmp/shots/a4-own.png' }); ok('own area');
await p.locator('aside .danger').click(); await p.waitForTimeout(400); assert.equal(await p.locator('.row').count(), 1); await p.locator('nav button', { hasText: 'Papierkorb' }).click(); await p.waitForTimeout(300); await p.screenshot({ path: '/tmp/shots/a5-trash.png' }); const n1 = await p.locator('.row').count(); await p.locator('.restore').first().click(); await p.waitForTimeout(400); assert.equal(await p.locator('.row').count(), n1 - 1); assert.equal(await toast(p), 'Wieder offen'); ok('trash and back');
await p.locator('nav button', { hasText: 'Abläufe' }).click(); await p.locator('header .btn.main').click(); await p.waitForSelector('dialog[open]'); await p.keyboard.type('Neue Kundin'); await p.locator('dialog textarea').fill('Vertrag\nTermin'); await p.screenshot({ path: '/tmp/shots/a6-flow.png' }); await p.locator('dialog .btn.main').click(); await p.waitForTimeout(400); assert.match(await p.locator('.flow', { hasText: 'Neue Kundin' }).innerText(), /Termin/); await p.screenshot({ path: '/tmp/shots/a7-flows.png' }); ok('own flow');
await p.locator('.flow', { hasText: 'Angebot erstellen' }).getByText('Entfernen').click(); await p.waitForTimeout(200); assert.equal(await p.locator('.flow', { hasText: 'Angebot erstellen' }).count(), 0); assert.ok(await p.getByText('1 entfernten Ablauf wieder zeigen').isVisible());
await p.locator('.flow', { hasText: 'Führungstreffen vorbereiten' }).getByText('Ändern').click(); await p.waitForSelector('dialog[open]'); await p.locator('dialog textarea').fill('Nur ein Punkt'); await p.locator('dialog .btn.main').click(); await p.waitForTimeout(400); assert.equal(await p.locator('.flow', { hasText: 'Führungstreffen vorbereiten' }).count(), 1); assert.match(await p.locator('.flow', { hasText: 'Führungstreffen vorbereiten' }).innerText(), /Nur ein Punkt/); await p.screenshot({ path: '/tmp/shots/a9-flows.png' });
await p.locator('.toast button').click(); await p.waitForTimeout(400); assert.match(await p.locator('.flow', { hasText: 'Führungstreffen vorbereiten' }).innerText(), /Agenda verschicken/); await p.locator('.flow', { hasText: 'Neue Kundin' }).getByText('Entfernen').click(); await p.waitForTimeout(400); assert.equal(await p.locator('.flow').count(), 2); ok('flows from the folder can be changed and removed');
await p.getByText('Einstellungen').click(); await p.screenshot({ path: '/tmp/shots/s1-groups.png' }); await p.locator('summary', { hasText: 'Bereiche' }).click(); await p.locator('dialog input[placeholder=Eingang]').fill('Sammeln'); await p.locator('dialog input[aria-label=Woche][type=checkbox]').uncheck(); await p.locator('dialog .card').first().scrollIntoViewIfNeeded(); await p.waitForTimeout(200); await p.screenshot({ path: '/tmp/shots/a8-areas.png' }); await p.locator('dialog > * .btn.main, dialog .btn.main').last().click(); assert.match(await p.locator('nav').innerText(), /Sammeln/); assert.doesNotMatch(await p.locator('nav').innerText(), /Woche/); ok('areas on, off and renamed');
await p.keyboard.press('h'); await p.waitForTimeout(300); await type('Kim zurückrufen in 2 Stunden'); await p.screenshot({ path: '/tmp/shots/r1-entry.png' }); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
const today1 = await row('Kim zurückrufen').count(); if (!today1) await p.keyboard.press('2');
if (today1) {
  await p.locator('h1').click(); await row('Kim zurückrufen').locator('.pick').click(); assert.match(await row('Kim zurückrufen').innerText(), /\d\d:\d\d/); await p.keyboard.press('r'); await p.waitForTimeout(150); assert.equal(await p.evaluate(() => document.activeElement.type), 'datetime-local');
  await p.locator('#remind input').fill('2020-01-01T08:00'); await p.locator('#remind input').blur(); await p.waitForTimeout(400); assert.equal(await p.locator('.ringing[role=alert] .ringone').count(), 1); await p.screenshot({ path: '/tmp/shots/r2-ring.png' });
  await p.locator('.ringing[role=alert] .ringone').getByText('In 1 Std.').click(); await p.waitForTimeout(400); assert.equal(await p.locator('.ringing[role=alert] .ringone').count(), 0); assert.match(await toast(p), /Erinnerung gesetzt/);
  await p.locator('#remind .link').click(); await p.waitForTimeout(300); assert.ok(await p.locator('#remind').getByText('Morgen 9:00').isVisible()); await p.screenshot({ path: '/tmp/shots/r3-pick.png' });
}
ok('reminders');
await p.keyboard.press('Escape'); await p.locator('h1').click(); await p.keyboard.press('h'); await p.waitForTimeout(300);
assert.equal(await p.locator('.chasing .ringone').count() > 0, true); await p.screenshot({ path: '/tmp/shots/f1-chase.png' });
const chased = await p.locator('.chasing .ringone').count(); await p.locator('.chasing').getByText('Weiter warten').first().click(); await p.waitForTimeout(400); assert.match(await toast(p), /Ich melde mich wieder am/); assert.equal(await p.locator('.chasing .ringone').count(), chased - 1); ok('chasing');
await type('Wochenbericht jeden Freitag 14 Uhr'); await p.screenshot({ path: '/tmp/shots/f2-repeat.png' }); assert.match(await p.locator('.chips').innerText(), /jeden Freitag/); await p.keyboard.press('Enter'); await p.waitForTimeout(500); await p.locator('h1').click(); await row('Wochenbericht').last().locator('.pick').click(); assert.match(await p.locator('aside').innerText(), /Wiederholen/); assert.equal(await p.locator('aside select').first().inputValue(), 'FREQ=WEEKLY;BYDAY=FR'); await p.screenshot({ path: '/tmp/shots/f3-details.png' }); ok('repeating while typing');
await p.keyboard.press('h'); await p.waitForTimeout(200); await p.keyboard.press('n'); await p.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', 'Angebot von Kim ansehen\nSiehe https://example.org/angebot und file:///etc/hosts'); document.querySelector('.entry input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }); await p.waitForTimeout(150);
assert.equal(await p.locator('.entry input').inputValue(), 'Angebot von Kim ansehen'); assert.match(await p.locator('.chips').innerText(), /Mit Notiz, 2 Zeilen/); await p.keyboard.press('Enter'); await p.waitForTimeout(500); await p.locator('h1').click(); await row('Angebot von Kim').locator('.pick').click(); await p.waitForTimeout(150);
assert.equal(await p.locator('.links .link').count(), 1); assert.match(await p.locator('.links').innerText(), /example\.org\/angebot/); await p.screenshot({ path: '/tmp/shots/f4-links.png' }); ok('pasted text with a link');
await p.evaluate(() => localStorage.setItem('x', '1')); await row('Angebot von Kim').locator('.check').click(); await p.waitForTimeout(400);
await p.keyboard.press('?'); await p.waitForSelector('dialog[open]'); await p.keyboard.type('Rückblick'); await p.keyboard.press('Enter'); await p.waitForTimeout(400); assert.match(await p.locator('dialog').innerText(), /Angebot von Kim ansehen/); await p.screenshot({ path: '/tmp/shots/f5-recap.png' }); await p.locator('dialog').getByText('Text kopieren').click(); await p.waitForTimeout(300); assert.match(await toast(p), /Zwischenablage/); ok('week in review');
await p.locator('nav button', { hasText: 'Board' }).click(); assert.ok(await p.getByText('Was ist das?').isVisible()); await p.keyboard.press('h'); ok('explanations');
await p.getByText('Einstellungen').click(); await p.locator('dialog .switch input').first().uncheck(); await p.waitForTimeout(150); assert.ok(await p.evaluate(() => document.documentElement.hasAttribute('data-still'))); ok('animations can be switched off'); await p.locator('dialog select').first().selectOption('dark'); await p.screenshot({ path: '/tmp/shots/5-settings.png' }); await p.locator('dialog .btn.main').click(); await p.screenshot({ path: '/tmp/shots/6-dark.png' });
await p.context().close();

// 2. a folder with outside edits
p = await page();
await p.addInitScript(() => { window.showDirectoryPicker = () => navigator.storage.getDirectory(); });
await p.goto(url);
const put = (n, t) => p.evaluate(async ([n, t]) => { const d = await navigator.storage.getDirectory(); const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); }, [n, t]);
const read = (n) => p.evaluate(async (n) => (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text(), n);
const T = '---\ntype: Task\ntitle: "Kim"\nstatus: open # x\nfoo: [1,  2]\ndue: 2027-03-01\ndateCreated: 2026-12-01T10:00:00+01:00\n---\n\n## Notes\n\nText\n';
await put('2026-12-01 Kim.md', T); await put('kaputt.md', 'x');
await p.getByText('Ordner wählen').click(); await p.waitForSelector('nav');
await p.keyboard.press('h'); await p.locator('.days button').nth(4).click(); await p.waitForSelector('.row');
assert.ok(await p.getByText('1 Datei braucht dich').isVisible()); ok('broken file is shown');
const due = p.locator('aside input[type=date]').nth(1);
await due.fill('2027-04-01'); await put('2026-12-01 Kim.md', T.replace('2027-03-01', '2027-03-15')); await due.press('Enter');
await p.waitForSelector('dialog'); assert.match(await p.locator('dialog').innerText(), /2027-04-01[\s\S]*2027-03-15/); await p.screenshot({ path: '/tmp/shots/7-conflict.png' });
await p.locator('.ver button').first().click(); await p.waitForTimeout(200); assert.match(await read('2026-12-01 Kim.md'), /due: 2027-04-01/); ok('conflict lets me choose');
await p.locator('.row .check').first().click(); await p.waitForTimeout(200);
const out = await read('2026-12-01 Kim.md'); assert.match(out, /status: done # x\nfoo: \[1,  2\]/); assert.equal(await read('kaputt.md'), 'x'); ok('foreign fields survive on disk');
await put('2026-12-02 Neu.md', T.replace('Kim', 'Vom Agenten')); await p.getByText('Vom Agenten').first().waitFor({ timeout: 6000 }); ok('outside change appears by itself');
// typing in the notes while a task arrives that sorts first
await p.locator('.row', { hasText: 'Vom Agenten' }).locator('.pick').click(); const notes = p.locator('aside textarea');
await notes.click(); await p.keyboard.press('Control+End'); await p.keyboard.type(' call'); await put('2026-01-01 Erste.md', T.replace('Kim', 'Erste').replace('due: 2027-03-01', 'due: 2027-02-01')); await p.waitForFunction(() => document.querySelector('.row .name').textContent === 'Erste', null, { timeout: 6000 });
await p.keyboard.type(' before noon'); assert.equal(await notes.inputValue(), 'Text call before noon'); await p.locator('h1').click(); await p.waitForTimeout(300);
assert.match(await read('2026-12-02 Neu.md'), /Text call before noon/); assert.equal(await p.locator('.row.is-done', { hasText: 'Erste' }).count(), 0); ok('typing is not disturbed from outside');
const count = await p.locator('.row').count(); await p.keyboard.press('n'); await p.keyboard.type('Doppelt'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await p.keyboard.type('weiter'); await p.waitForTimeout(400);
assert.equal(await p.locator('.entry input').inputValue(), 'weiter'); await p.locator('.entry input').fill(''); assert.equal(await p.locator('.row').count(), count + 1); ok('Enter twice adds once');
// practising never replaces the real folder for long
await p.locator('h1').click(); await p.keyboard.press('?'); await p.waitForSelector('.cmds'); await p.keyboard.type('üben'); await p.keyboard.press('Enter'); await p.waitForSelector('.coach'); assert.ok(await p.locator('.demo').isVisible()); await p.waitForTimeout(300); await p.screenshot({ path: '/tmp/shots/13-practice.png' });
await p.getByText('Überspringen').click(); await p.waitForTimeout(300); assert.equal(await p.locator('.demo').count(), 0); await p.locator('.days button').nth(4).click(); assert.ok(await p.locator('.row', { hasText: 'Vom Agenten' }).isVisible()); ok('back in the real folder after practising');
await p.getByText('Einstellungen').focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(200); await p.locator('dialog .btn.main').press('Enter'); await p.waitForTimeout(150); assert.match(await p.evaluate(() => document.activeElement.textContent), /Einstellungen/); ok('focus returns after a dialog');
// 3. 1000 tasks
await p.evaluate(async (T) => { const d = await navigator.storage.getDirectory(); for (let i = 0; i < 1000; i++) { const w = await (await d.getFileHandle(`2026-11-01 T${i}.md`, { create: true })).createWritable(); await w.write(T.replace('Kim', 'T' + i)); await w.close(); } }, T);
await p.reload(); let t0 = Date.now(); await p.getByText('Ordner wählen').click(); await p.waitForSelector('nav'); console.log('load 1000 files', Date.now() - t0, 'ms');
t0 = Date.now(); await p.locator('.days button').nth(4).click(); await p.waitForFunction(() => document.querySelectorAll('.row').length > 900); console.log('show 1000 rows', Date.now() - t0, 'ms');
t0 = Date.now(); await p.locator('.row .check').first().click(); await p.waitForSelector('.row.is-done,.toast'); console.log('check off among 1000', Date.now() - t0, 'ms');
{
  // A fresh start: the example that is one day late is offered in the morning round.
  const q = await (await b.newContext({ locale: 'de-DE', viewport: { width: 1280, height: 800 } })).newPage(); q.on('pageerror', (e) => errors.push(e.message));
  await q.goto(new URL('../dist/Markdown Task Test.html', import.meta.url).href); await q.getByText('Mit Beispielen ausprobieren').click(); await q.waitForSelector('.row'); await q.getByText('Überspringen').click(); await q.waitForTimeout(300);
  await q.getByText('1 liegen geblieben').click(); await q.waitForSelector('dialog .lefttask'); await q.waitForTimeout(300); await q.screenshot({ path: '/tmp/shots/f6-left.png' }); await q.keyboard.press('2'); await q.waitForTimeout(500);
  assert.equal(await q.locator('dialog[open]').count(), 0); assert.equal(await q.getByText('1 liegen geblieben').count(), 0); ok('morning round');
}
await b.close(); server.close();
console.log('page errors:', errors);

// Uses the test version in Chrome like a person: with the samples, and with a real folder that others write to.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { MOD, at, finish, ok, open, page, settle, taskFile } from './browser.mjs';

const FILE = 'Markdown Task Test.html';
let p = await open();
const heading = () => p.locator('h1').innerText();
const names = () => p.locator('.row .name').allTextContents(); // rows that are not drawn yet have no innerText
const row = (title) => p.locator('.row', { hasText: title });
const nav = (name) => p.locator('nav button', { hasText: name }).first().click();
const toast = () => p.locator('.toast p').innerText();
const write = async (text) => { await p.keyboard.press('n'); await p.keyboard.type(text); await p.keyboard.press('Enter'); await settle(p); await p.locator('h1').click(); };

await p.goto(page(FILE));
await p.getByText('Mit Beispielen ausprobieren').click();
await p.waitForSelector('.coach');
for (const [title, ...keys] of [[/Abhaken/, 'e'], [/Rückgängig/, `${MOD}+z`], [/Tag legen/, '2']]) {
  assert.match(await p.locator('.coach h2').innerText(), title);
  for (const key of keys) await p.keyboard.press(key);
  await settle(p, 700);
}
await p.getByText('Überspringen').click();
ok('practice follows what is done');

await write('Protokoll an Kim morgen #kunden !');
assert.match(await toast(), /angelegt/i);
await p.locator('.days button').nth(1).click();
await settle(p);
assert.ok((await names()).some((n) => /! Protokoll an Kim/.test(n)));
assert.match(await row('Protokoll an Kim').locator('.meta').innerText(), /Kundenportal/);
ok('a sentence becomes a task');

await p.keyboard.press('n');
await p.keyboard.type('Bericht /');
await p.locator('.cal').waitFor();
await p.locator('.calgrid button').first().click();
assert.match(await p.locator('.chips').innerText(), /30\. Nov/);
await p.locator('.entry input').fill('');
await p.locator('h1').click();
ok('a date from the calendar');

await p.keyboard.press('h');
const before = await names();
await p.locator('.row').first().locator('.pick').click();
await p.keyboard.press('Alt+ArrowDown');
await settle(p);
assert.deepEqual((await names()).slice(0, 2), [before[1], before[0]]);
await p.keyboard.press(`${MOD}+z`);
await settle(p);
assert.deepEqual(await names(), before);
ok('sorting by key, and undo');

await p.locator('.row').nth(1).locator('.pick').dragTo(p.locator('.days button').nth(3));
await settle(p);
assert.equal((await names()).length, before.length - 1);
await p.keyboard.press(`${MOD}+z`);
await settle(p);
ok('dragging to a day');

await p.locator('.row').first().locator('.pick').click();
await p.keyboard.press('ArrowRight');
await p.locator('.steps input').fill('Erster Schritt');
await p.keyboard.press('Enter');
await settle(p);
await p.locator('.step .check').click();
await settle(p);
assert.match(await p.locator('.row .tog').first().innerText(), /1\/1/);
await p.locator('h1').click();
ok('steps');

await nav('Woche');
assert.equal(await p.locator('.wcol').count(), 5);
await p.locator('.wcol').nth(1).locator('.wcard').first().dragTo(p.locator('.wcol').nth(4));
await settle(p);
assert.equal(await p.locator('.wcol').nth(4).locator('.wcard').count(), 1);
await nav('Abläufe');
await p.locator('.flow .btn.main').first().click();
await settle(p);
assert.notEqual(await heading(), 'Abläufe');
ok('week and flows');

await p.keyboard.press('?');
await p.locator('.cmds').waitFor();
await p.keyboard.type('Papierkorb');
await p.keyboard.press('Enter');
await settle(p);
assert.equal(await heading(), 'Papierkorb');
await p.getByText('Einstellungen', { exact: true }).click();
await p.locator('dialog .switch input').first().uncheck();
await p.locator('dialog select').nth(1).selectOption('en');
await settle(p);
assert.ok(await p.getByText('Settings', { exact: true }).first().isVisible());
assert.ok(await p.evaluate(() => document.documentElement.hasAttribute('data-still')));
ok('commands and settings');

// ---------- a folder that others write to ----------
const html = readFileSync(at(`dist/${FILE}`));
const server = createServer((_, answer) => answer.setHeader('content-type', 'text/html').end(html)).listen(0);
p = await open();
// The private folder of the browser has no name, a folder in it does.
await p.addInitScript(() => { window.notes = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('notes', { create: true }); window.showDirectoryPicker = window.notes; });
await p.goto(`http://localhost:${server.address().port}/`);
const put = (name, text) => p.evaluate(async ([n, t]) => {
  const file = await (await window.notes()).getFileHandle(n, { create: true });
  const w = await file.createWritable();
  await w.write(t);
  await w.close();
}, [name, text]);
const read = (name) => p.evaluate(async (n) => (await (await (await window.notes()).getFileHandle(n)).getFile()).text(), name);
const KIM = '2026-12-01 Kim.md';
const kim = taskFile('Kim', 'foo: [1,  2] # mine\ndue: 2026-12-15\n');
await put(KIM, kim);
await put('broken.md', 'x');
await p.getByText('Ordner wählen').click();
await p.locator('.row').waitFor();
assert.ok(await p.getByText('1 Datei braucht dich').isVisible());
ok('a file that needs the user is shown');

const due = p.locator('aside input[type=date]').nth(1);
await due.fill('2026-12-20');
await put(KIM, kim.replace('due: 2026-12-15', 'due: 2026-12-18'));
await due.press('Enter');
await p.locator('.ver').waitFor();
assert.match(await p.locator('.ver').innerText(), /2026-12-20[\s\S]*2026-12-18/);
await p.locator('.ver button').first().click();
await settle(p);
assert.match(await read(KIM), /foo: \[1, {2}2\] # mine\ndue: 2026-12-20/);
assert.equal(await read('broken.md'), 'x');
ok('two versions, and the user decides');

await put('2026-12-02 Agent.md', taskFile('Vom Agenten'));
await row('Vom Agenten').waitFor({ timeout: 8000 });
assert.ok(await p.locator('nav button', { hasText: 'Von außen geändert' }).isVisible());
await row('Vom Agenten').locator('.pick').click();
const notes = p.locator('aside textarea');
await notes.click();
await p.keyboard.type('half a ');
await put('2026-11-01 First.md', taskFile('Erste'));
await row('Erste').waitFor({ timeout: 8000 });
await p.keyboard.type('sentence');
assert.equal(await notes.inputValue(), 'half a sentence');
await p.locator('h1').click();
await settle(p);
assert.match(await read('2026-12-02 Agent.md'), /half a sentence/);
ok('changes from outside appear and do not disturb');

await p.evaluate(async (text) => {
  const dir = await window.notes();
  for (let i = 0; i < 1000; i++) { const w = await (await dir.getFileHandle(`2026-11-02 T${i}.md`, { create: true })).createWritable(); await w.write(text.replace('Kim', `T${i}`)); await w.close(); }
}, kim);
await p.reload();
const start = Date.now();
await p.getByText('Ordner wählen').click();
await p.waitForFunction(() => document.querySelectorAll('.row').length > 1000);
assert.ok(Date.now() - start < 5000);
ok(`1000 tasks in ${Date.now() - start} ms`);
server.close();
await finish();

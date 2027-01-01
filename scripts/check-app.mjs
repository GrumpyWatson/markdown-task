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
await settle(p); // rows that leave are still drawn for a moment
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

// ---------- month, table and clean mode, in English by now ----------
await p.locator('dialog .btn.main').click();
const day = (d) => p.locator(`.mday[data-day="${d}"]`);
await nav('Month');
assert.equal(await heading(), 'December 2026');
await day('2026-12-15').locator('.more').click();
const full = await day('2026-12-15').locator('.mtask').count();
assert.ok(full > 3);
await day('2026-12-15').locator('.mtask').first().dragTo(day('2026-12-30'));
await settle(p);
assert.equal(await day('2026-12-30').locator('.mtask').count(), 1);
await p.keyboard.press(`${MOD}+z`);
await settle(p);
assert.equal(await day('2026-12-15').locator('.mtask').count(), full);
await day('2026-12-29').locator('.num').click();
await settle(p, 50);
await p.keyboard.type('Dentist');
await p.keyboard.press('Enter');
await settle(p);
assert.match(await day('2026-12-29').innerText(), /Dentist/);
await p.locator('h1').click();
await p.keyboard.press('e');
await settle(p);
assert.match(await day('2026-12-15').locator('.is-done').last().textContent(), /Dentist/);
await p.keyboard.press('PageDown');
await settle(p);
assert.equal(await heading(), 'January 2027');
ok('the month: unfold, drag, add, finish');

await nav('Table');
const heads = () => p.locator('th button span').allInnerTexts();
const titles = () => p.locator('.tname .name').allTextContents();
const sorter = p.locator('th[data-column=title] > button');
const unsorted = await titles();
await sorter.click();
const sorted = await titles();
assert.deepEqual(sorted, [...unsorted].sort(new Intl.Collator('en').compare));
await sorter.click();
assert.deepEqual(await titles(), [...sorted].reverse());
await sorter.click();
assert.deepEqual(await titles(), unsorted);
await p.locator('.popbox .btn').click();
await p.locator('.pop label', { hasText: 'Steps' }).click();
await p.keyboard.press('e'); // must not finish a task behind the list
await p.getByLabel('Move forward: Labels').click();
await p.keyboard.press('Escape');
assert.deepEqual(await heads(), ['Title', 'Labels', 'Status', 'Priority', 'Day', 'Deadline', 'Steps']);
assert.deepEqual(await titles(), unsorted);
await p.locator('th[data-column=due]').dragTo(p.locator('th[data-column=labels]'), { targetPosition: { x: 12, y: 15 } });
assert.deepEqual((await heads()).slice(0, 3), ['Title', 'Deadline', 'Labels']);
const grip = await p.locator('th[data-column=labels] .grip').boundingBox();
const width = async () => (await p.locator('th[data-column=labels]').boundingBox()).width;
const narrow = await width();
await p.mouse.move(grip.x + 5, grip.y + 10);
await p.mouse.down();
await p.mouse.move(grip.x + 45, grip.y + 10, { steps: 4 });
await p.mouse.up();
assert.ok(Math.abs(await width() - narrow - 40) < 3);
await p.locator('.btn.details').click();
assert.equal(await p.locator('aside').count(), 0);
await p.locator('tbody tr').nth(2).click();
await p.keyboard.press('Enter');
assert.equal(await p.locator('aside .f').first().inputValue(), unsorted[2]);
await p.locator('tbody tr').nth(2).locator('.check').click();
await settle(p);
await p.locator('.seg button', { hasText: 'Done' }).click();
assert.ok((await titles()).includes(unsorted[2]));
ok('the table: sort, choose, move and widen columns');

await p.keyboard.press('?');
await p.locator('.cmds').waitFor();
await p.keyboard.type('explanations');
await p.keyboard.press('Enter');
await settle(p);
for (const name of ['Today', 'Inbox', 'Waiting', 'Week', 'Month', 'Table', 'Flows', 'Trash']) {
  await nav(name);
  for (const gone of ['.about', '.what', '.hints', '.two-line small']) assert.equal(await p.locator(gone).count(), 0, `${name} ${gone}`);
}
assert.equal(await p.locator('nav .foot button', { hasText: 'All commands' }).count(), 0);
await p.keyboard.press('?');
await p.locator('.cmds').waitFor();
await p.keyboard.press('Escape');
await p.locator('dialog').waitFor({ state: 'detached' });
await p.keyboard.press('h');
await p.keyboard.press('n');
assert.equal(await p.locator('.help').count(), 0);
await p.keyboard.type('Call #');
assert.ok(await p.locator('.help button').count());
await p.locator('.entry input').fill('');
await p.locator('h1').click();
ok('clean mode: no explanations, labels still open');

// ---------- folding the sides ----------
const seen = async () => [await p.locator('nav').count(), await p.locator('aside').count()];
await nav('Today');
assert.deepEqual(await seen(), [1, 1]);
await p.getByRole('button', { name: 'Fold in the sidebar' }).click();
await p.getByRole('button', { name: 'Fold in the details' }).click();
assert.deepEqual(await seen(), [0, 0]);
await p.getByRole('button', { name: 'Fold out the sidebar' }).click({ position: { x: 12, y: 400 } });
await p.getByRole('button', { name: 'Fold out the details' }).click();
assert.deepEqual(await seen(), [1, 1]);
await p.keyboard.press(`${MOD}+b`);
await p.keyboard.press(`${MOD}+Shift+b`);
assert.deepEqual(await seen(), [0, 0]);
await p.keyboard.press(`${MOD}+b`);
await p.keyboard.press(`${MOD}+Shift+b`);
assert.deepEqual(await seen(), [1, 1]);
// What is being typed in the details is saved before they go.
await p.locator('.row:not(.is-done) .pick').first().click();
const noted = await p.locator('aside .f').first().inputValue();
await p.locator('aside textarea').fill('typed and folded');
await p.keyboard.press(`${MOD}+Shift+b`);
await settle(p);
assert.deepEqual(await seen(), [1, 0]);
// A reminder is chosen in the details, so they come back.
await p.keyboard.press('r');
await settle(p);
assert.deepEqual(await seen(), [1, 1]);
assert.equal(await p.locator('aside .f').first().inputValue(), noted);
assert.equal(await p.locator('aside textarea').inputValue(), 'typed and folded');
await p.locator('h1').click();
await nav('Table');
await p.locator('.btn.details[aria-pressed=true]').waitFor();
assert.equal(await p.locator('.rail').count(), 0);
await p.keyboard.press(`${MOD}+Shift+b`);
assert.deepEqual(await seen(), [1, 0]);
await p.keyboard.press(`${MOD}+Shift+b`);
ok('both sides fold in and out');

for (const size of [1240, 900, 720]) {
  await p.setViewportSize({ width: size, height: 700 });
  for (const name of ['Month', 'Table']) {
    await nav(name);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} at ${size}`);
  }
}
ok('small windows');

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

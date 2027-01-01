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
await p.keyboard.press(`${MOD}+Shift+b`);
assert.equal(await p.locator('aside').count(), 0);
await p.locator('tbody tr').nth(2).click();
await p.keyboard.press('Enter');
assert.equal(await p.locator('aside .f').first().inputValue(), unsorted[2]);
await p.locator('tbody tr').nth(2).locator('.check').click();
await settle(p);
assert.ok(!(await titles()).includes(unsorted[2]), 'only open tasks are in the table');
await nav('Done');
assert.equal(await heading(), 'Done');
assert.ok((await names()).includes(unsorted[2]));
await row(unsorted[2]).locator('.restore').click();
await settle(p);
assert.ok(!(await names()).includes(unsorted[2]));
await nav('Table');
assert.ok((await titles()).includes(unsorted[2]));
ok('the table: sort, choose, move and widen columns');

await p.keyboard.press('?');
await p.locator('.cmds').waitFor();
await p.keyboard.type('explanations');
await p.keyboard.press('Enter');
await settle(p);
for (const name of ['Today', 'Inbox', 'Waiting', 'Week', 'Month', 'Table', 'Flows', 'Done', 'Trash']) {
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

// ---------- own labels ----------
const labels = () => p.locator('nav h2 ~ button:not(.addarea)').evaluateAll((all) => all.map((b) => [b.textContent, b.querySelector('.dot').style.background]));
const usual = await labels();
await p.locator('nav').getByRole('button', { name: 'New label' }).click();
const keep = p.locator('dialog .btn.main');
await p.locator('dialog .f:focus').waitFor();
await p.keyboard.type(usual[0][0]);
await p.locator('dialog .late').waitFor();
assert.ok(await keep.isDisabled());
await p.locator('dialog .f').fill('Ac/me [Inc]');
await keep.click();
assert.equal(await p.locator('h1').innerText(), 'Acme Inc');
const more = await labels();
assert.equal(more.length, usual.length + 1);
assert.deepEqual(more.filter(([name]) => name !== 'Acme Inc'), usual, 'the others keep their colours');
await p.locator('nav').getByRole('button', { name: 'Settings' }).click();
await p.getByRole('button', { name: 'Remove: Acme Inc' }).click();
await p.keyboard.press('Escape');
assert.deepEqual(await labels(), usual);
// From the details the task gets it, and a cancelled one changes nothing.
await nav('Today');
await p.locator('.row:not(.is-done) .pick').first().click();
const select = p.locator('aside label', { hasText: 'Label' }).locator('select');
const was = await select.inputValue();
await select.selectOption({ label: '+ New label' });
await p.keyboard.press('Escape');
await settle(p);
assert.equal(await select.inputValue(), was);
await select.selectOption({ label: '+ New label' });
await p.locator('dialog .f').fill('From here');
await p.keyboard.press('Enter');
await settle(p);
assert.equal(await select.inputValue(), 'From here');
assert.ok((await labels()).some(([name]) => name === 'From here'));
await p.locator('h1').click();
await p.keyboard.press(`${MOD}+z`);
await settle(p);
assert.equal(await select.inputValue(), was);
ok('own labels');

// ---------- the details in clean mode ----------
{
  await nav('Today');
  await p.locator('.row:not(.is-done) .pick').nth(1).click();
  await p.locator('#remind select').selectOption({ index: 1 });
  await settle(p);
  assert.ok(await p.locator('#remind input').inputValue(), 'a reminder from the list');
  await p.locator('h1').click();
  await p.keyboard.press(`${MOD}+z`);
  await settle(p);
  assert.equal(await p.locator('#remind select').count(), 1);
  assert.equal(await p.locator('aside > .tips').count(), 0);
  await p.setViewportSize({ width: 800, height: 700 });
  assert.ok(!(await p.locator('aside').isVisible()), 'no details beside the list in a small window');
  await p.setViewportSize({ width: 1240, height: 820 });
  ok('the details in clean mode');
}

// ---------- deleting ----------
{
await nav('Today');
const files = () => p.locator('.list .row').evaluateAll((all) => all.map((r) => r.dataset.file));
const all = await files();
const first = p.locator('.row:not(.is-done)').first();
const victim = await first.getAttribute('data-file');
const back = async (how) => {
  await settle(p);
  assert.ok(!(await files()).includes(victim), how);
  await p.keyboard.press(`${MOD}+z`);
  await settle(p);
  assert.deepEqual(await files(), all, how);
};
await first.hover();
await first.locator('.bin').click();
await back('by its bin');
await first.locator('.pick').dragTo(p.locator('nav button', { hasText: 'Trash' }));
await back('onto the trash');
await first.locator('.pick').click();
await p.keyboard.press(`${MOD}+Backspace`);
await back('by key');
// The same key deletes text in a field, not the task.
await p.locator('.entry input').fill('some words');
await p.keyboard.press(`${MOD}+Backspace`);
await settle(p);
await p.locator('.entry input').fill('');
await p.locator('h1').click();
assert.deepEqual(await files(), all, 'not while writing');
await nav('Done');
const finishedOnes = await files();
await p.locator('.row').first().hover();
await p.locator('.row .bin').first().click();
await settle(p);
assert.equal((await files()).length, finishedOnes.length - 1);
await p.keyboard.press(`${MOD}+z`);
await settle(p);
assert.deepEqual(await files(), finishedOnes);
ok('tasks can be deleted, also finished ones');
}

// ---------- the order of the sidebar ----------
{
const names = () => p.locator('nav button[draggable=true] .name').allInnerTexts();
const entry = (name) => p.locator('nav button[draggable=true]', { hasText: name });
const upper = { targetPosition: { x: 20, y: 4 } };
const lower = { targetPosition: { x: 20, y: 30 } };
const first5 = await names();
await entry('Table').dragTo(entry('Today'), upper);
assert.deepEqual(await names(), ['Table', ...first5.filter((n) => n !== 'Table')]);
await entry('Table').dragTo(entry('Month'), lower);
assert.deepEqual(await names(), first5);
const [one, two] = first5.slice(first5.indexOf('Done') + 1);
await entry(one).dragTo(entry(two), lower);
assert.equal((await names())[first5.indexOf(two)], one);
// Neither group takes an entry of the other one.
const mixed = await names();
await entry('Week').dragTo(entry(one), lower);
assert.deepEqual(await names(), mixed);
assert.ok(await p.evaluate(() => JSON.parse(localStorage.getItem('markdown-task')).order.length > 0), 'the order is kept');
ok('the sidebar can be put in order');
}

// ---------- folding the sides ----------
const seen = async () => [await p.locator('nav:not(.folded)').count(), await p.locator('aside').count()];
await nav('Today');
assert.deepEqual(await seen(), [1, 1]);
await p.getByRole('button', { name: 'Fold in the sidebar' }).click();
await p.getByRole('button', { name: 'Fold in the details' }).click();
assert.deepEqual(await seen(), [0, 0]);
await p.getByRole('button', { name: 'Fold out the sidebar' }).click();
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
assert.deepEqual(await seen(), [1, 1]);
await p.keyboard.press(`${MOD}+Shift+b`);
assert.deepEqual(await seen(), [1, 0]);
assert.equal(await p.locator('.rail').count(), 1);
await p.keyboard.press(`${MOD}+Shift+b`);
ok('both sides fold in and out');

// The folded sidebar keeps the signs, in their places and with their names.
await nav('Today');
const places = () => p.locator('nav > button').evaluateAll((all) => all.slice(0, 6).map((b) => Math.round(b.getBoundingClientRect().top - all[0].getBoundingClientRect().top)));
const unfolded = await places();
await p.keyboard.press(`${MOD}+b`);
assert.deepEqual(await places(), unfolded);
assert.equal((await p.locator('nav').boundingBox()).width, 44);
for (const b of await p.locator('nav button:visible').all()) {
  assert.ok(await b.getAttribute('title'));
  assert.equal(await b.locator('.icon, .dot').count(), 1);
}
await p.locator('nav').getByRole('button', { name: 'Week' }).click();
assert.equal(await p.locator('nav [aria-pressed=true]').getAttribute('title'), 'Week');
await nav('Today');
await p.locator('.row:not(.is-done) .pick').first().dragTo(p.locator('nav button[title=Done]'));
await settle(p);
await p.keyboard.press(`${MOD}+z`);
await settle(p);
await p.keyboard.press(`${MOD}+b`);
ok('the folded sidebar shows signs');

const wide = async (what) => (await p.locator(what).boundingBox()).width;
const pull = async (side, by) => {
  const edge = await p.locator(`.edge.at-${side} > i`).boundingBox();
  await p.mouse.move(edge.x + 4, 300);
  await p.mouse.down();
  await p.mouse.move(edge.x + 4 + by, 300, { steps: 5 });
  await p.mouse.up();
};
await nav('Today');
const [l, r] = [await wide('nav'), await wide('aside')];
await pull('left', 60);
await pull('right', -50);
assert.deepEqual([await wide('nav') - l, await wide('aside') - r], [60, 50]);
await p.keyboard.press(`${MOD}+b`);
await p.keyboard.press(`${MOD}+b`);
assert.equal(await wide('nav') - l, 60, 'the width is remembered');
await pull('left', -900);
assert.equal(await wide('nav'), 150);
await pull('right', -900);
assert.ok(await wide('main') > 300);
for (const side of ['left', 'right']) await p.locator(`.edge.at-${side} > i`).dblclick({ position: { x: 4, y: 300 } });
assert.deepEqual([await wide('nav'), await wide('aside')], [l, r]);
await p.locator('.row:not(.is-done) .pick').first().dragTo(p.locator('nav button', { hasText: 'Done' }));
await settle(p);
await p.keyboard.press(`${MOD}+z`);
await settle(p);
ok('both sides can be dragged');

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

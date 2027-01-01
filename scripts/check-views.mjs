// The month, the table with its own columns, and the clean mode. Run `npm run build` first.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

mkdirSync('/tmp/shots', { recursive: true });
const html = readFileSync('dist/Markdown Task Test.html');
const server = createServer((_, r) => { r.setHeader('content-type', 'text/html'); r.end(html); }).listen(0);
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const c = await b.newContext({ viewport: { width: 1280, height: 820 }, locale: 'en-GB' });
// A Tuesday, so the samples spread over the week.
await c.clock.install({ time: new Date(2026, 11, 22, 10) });
const p = await c.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/favicon|404/.test(m.text()) && errors.push(m.text()));
await p.addInitScript(() => { if (!localStorage.getItem('markdown-task')) localStorage.setItem('markdown-task', JSON.stringify({ lang: 'en', look: 'light', setup: true, practised: true })); });
const ok = (n) => console.log('ok  ', n);
const wait = (ms = 400) => p.waitForTimeout(ms);
const start = async () => { await p.goto(`http://localhost:${server.address().port}/`); await p.getByText('Try it with samples').click(); await p.waitForSelector('.row'); await wait(); };
const nav = async (name) => { await p.locator('nav button', { hasText: name }).first().click(); await wait(); };
const toast = () => p.locator('.toast p').innerText();
const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('markdown-task')));
await start();

// ---------- month ----------
await nav('Month');
const day = (d) => p.locator(`.mday[data-day="${d}"]`);
assert.equal(await p.locator('h1').innerText(), 'December 2026'); assert.equal(await p.locator('.mday').count(), 35); assert.equal(await p.locator('.mday.now').getAttribute('data-day'), '2026-12-22');
assert.match(await day('2026-12-22').innerText(), /\+\d more/);
await day('2026-12-22').locator('.more').click(); await wait(); assert.ok(await day('2026-12-22').locator('.mtask').count() > 3); await day('2026-12-22').locator('.more').click(); await wait(); ok('month, a full day unfolds');
const moved = await day('2026-12-22').locator('.mtask .name').first().innerText();
await day('2026-12-22').locator('.mtask').first().dragTo(day('2026-12-29')); await wait(); assert.match(await day('2026-12-29').innerText(), new RegExp(moved.replace(/[^\w ]/g, '.')));
await p.keyboard.press('Control+z'); await wait(); assert.equal(await day('2026-12-29').locator('.mtask').count(), 0); ok('month, drag to a day and undo');
await day('2026-12-30').locator('.num').click(); await wait(100); await p.keyboard.type('Dentist'); await p.keyboard.press('Enter'); await wait(); assert.match(await day('2026-12-30').innerText(), /Dentist/); ok('month, a click on the number adds there');
await p.locator('h1').click(); await day('2026-12-30').locator('.mtask').click(); await p.keyboard.press('e'); await wait(600); assert.equal(await day('2026-12-22').locator('.is-done').count() + await day('2026-12-22').locator('.more').count() > 0, true);
await day('2026-12-22').locator('.more').click(); await wait(); assert.match(await day('2026-12-22').locator('.is-done').innerText(), /Dentist/); ok('month, finished tasks stay on their day');
await p.keyboard.press('PageDown'); await wait(); assert.equal(await p.locator('h1').innerText(), 'January 2027'); await p.locator('.weeknav .btn').first().click(); await wait(); assert.equal(await p.locator('h1').innerText(), 'December 2026'); ok('month by month');
await p.screenshot({ path: '/tmp/shots/v1-month.png' });

// ---------- table ----------
await nav('Table');
const heads = () => p.locator('th button span').allInnerTexts();
const titles = () => p.locator('.tname .name').allInnerTexts();
assert.deepEqual(await heads(), ['Title', 'Status', 'Labels', 'Priority', 'Day', 'Deadline']);
assert.ok(await p.locator('tbody tr').count() > 8);
await p.locator('th[data-column=title] > button').click(); await wait(100); const up = await titles(); assert.deepEqual(up, [...up].sort(new Intl.Collator('en').compare)); assert.equal(await p.locator('th[data-column=title]').getAttribute('aria-sort'), 'ascending');
await p.locator('th[data-column=title] > button').click(); await wait(100); assert.deepEqual(await titles(), [...up].reverse()); await p.locator('th[data-column=title] > button').click(); await wait(100); assert.equal(await p.locator('th[data-column=title]').getAttribute('aria-sort'), 'none'); ok('table sorts up, down and back');
const before = await titles();
await p.getByRole('button', { name: 'Columns' }).click(); await p.locator('.pop label', { hasText: 'Steps' }).click(); await p.locator('.pop label', { hasText: 'Priority' }).click(); await p.keyboard.press('e'); await p.keyboard.press('3'); await wait(200);
assert.deepEqual(await heads(), ['Title', 'Status', 'Labels', 'Day', 'Deadline', 'Steps']); assert.deepEqual(await titles(), before); ok('columns on and off, keys rest meanwhile');
await p.getByLabel('Move forward: Labels').click(); await wait(100); assert.deepEqual((await heads()).slice(0, 3), ['Title', 'Labels', 'Status']); assert.ok(await p.locator('.pop input').first().isDisabled());
await p.screenshot({ path: '/tmp/shots/v2-columns.png' }); await p.keyboard.press('Escape'); assert.equal(await p.locator('.pop').count(), 0);
await p.locator('th[data-column=due]').dragTo(p.locator('th[data-column=labels]'), { targetPosition: { x: 12, y: 15 } }); await wait(200); assert.deepEqual((await heads()).slice(0, 3), ['Title', 'Deadline', 'Labels']); ok('columns in another order');
const grip = await p.locator('th[data-column=labels] .grip').boundingBox(); const wide = async () => Math.round((await p.locator('th[data-column=labels]').boundingBox()).width); const w0 = await wide();
await p.mouse.move(grip.x + 5, grip.y + 10); await p.mouse.down(); await p.mouse.move(grip.x + 45, grip.y + 10, { steps: 4 }); await p.mouse.up(); await wait(200);
assert.ok(Math.abs(await wide() - w0 - 40) < 3, `${w0} -> ${await wide()}`); assert.ok((await saved()).tableWidths.labels > w0); assert.deepEqual((await heads()).slice(0, 3), ['Title', 'Deadline', 'Labels']); ok('columns get wider');
await p.locator('tbody tr', { hasText: up[0] }).click(); await wait(100); assert.equal(await p.locator('aside .f').first().inputValue(), up[0]); await p.keyboard.press('p'); await wait(); assert.equal(await toast(), 'Priority: high');
await p.locator('.btn.details').click(); await wait(100); assert.equal(await p.locator('aside').count(), 0); await p.keyboard.press('Enter'); await wait(100); assert.equal(await p.locator('aside').count(), 1); ok('details beside the table');
await p.locator('tbody tr', { hasText: up[0] }).locator('.check').click(); await wait(600); assert.equal(await p.locator('tr.is-done').count(), 2); await p.locator('.seg button', { hasText: 'Done' }).click(); await wait(200); assert.ok((await titles()).includes(up[0])); await p.locator('.seg button', { hasText: 'Open' }).click(); ok('open, done, all');
const mine = (await p.locator('tbody tr').allInnerTexts()).findIndex((t) => /Open/.test(t));
await p.locator('tbody tr').nth(mine).locator('td').first().dragTo(p.locator('[data-nav=waiting]')); await wait(600); assert.equal(await p.locator('h1').innerText(), 'Waiting for'); ok('a row can be dragged to the sidebar');
await p.locator('h1').click(); await p.keyboard.press('Control+z'); await wait();

// ---------- clean ----------
await p.locator('nav button', { hasText: 'Settings' }).click(); await wait(200); await p.locator('dialog .switch', { hasText: 'Clean mode' }).click(); await p.locator('dialog .btn.main').click(); await wait(200);
for (const name of ['Today', 'Inbox', 'Waiting', 'Week', 'Month', 'Table', 'Flows', 'Trash']) { await nav(name); for (const gone of ['.about', '.what', '.hints', '.two-line small']) assert.equal(await p.locator(gone).count(), 0, `${name} ${gone}`); }
await nav('Today'); await p.keyboard.press('n'); await wait(100); assert.equal(await p.locator('.help').count(), 0); assert.equal(await p.locator('.entry input').getAttribute('placeholder'), 'New task or search');
await p.keyboard.type('Call #'); await wait(100); assert.ok(await p.locator('.help button').count() > 0); await p.keyboard.press('Escape'); await p.keyboard.type('Call /'); await wait(200); assert.equal(await p.locator('.cal').count(), 1); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.locator('h1').click(); ok('clean mode, labels and calendar still open');
await p.screenshot({ path: '/tmp/shots/v3-clean.png' });
await p.reload(); await start(); assert.equal(await p.locator('.hints').count(), 0); await nav('Table'); assert.deepEqual((await heads()).slice(0, 3), ['Title', 'Deadline', 'Labels']); ok('everything is kept');
await p.keyboard.press('?'); await p.waitForSelector('.cmds'); await p.keyboard.type('explanations'); await p.keyboard.press('Enter'); await wait(); assert.equal(await p.locator('.hints').count(), 1); ok('clean mode by command');
for (const width of [1240, 900, 720]) { await p.setViewportSize({ width, height: 700 }); for (const name of ['Month', 'Table']) { await nav(name); const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(over <= 0, `${name} ${width}: ${over}`); await p.screenshot({ path: `/tmp/shots/v4-${name}-${width}.png` }); } } ok('small windows');
await b.close(); server.close();
console.log('page errors:', errors); if (errors.length) process.exit(1);

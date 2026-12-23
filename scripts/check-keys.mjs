// Own keys and the trash, driven in the built file with invented tasks.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('/tmp/shots', { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const ok = (n) => console.log('ok  ', n);
const wait = (n = 350) => p.waitForTimeout(n);
const h1 = () => p.locator('h1').innerText();
const free = async () => { await p.evaluate(() => document.activeElement?.blur()); };
await p.goto(pathToFileURL('dist/Markdown Task Test.html').href);
await p.getByText('Mit Beispielen ausprobieren').click(); await p.waitForSelector('.row'); await wait(500); await p.screenshot({ path: '/tmp/shots/k0.png' });
await p.locator('.coach button').last().click(); await wait();

// keys
const setKey = async (name, press) => {
  await free(); await p.keyboard.press('Control+k'); await p.waitForSelector('.cmds'); await p.locator('[role=combobox]').fill(name); await wait(100);
  await p.locator('.cmds li', { has: p.getByText(name, { exact: true }) }).locator('.setkey').click(); await wait(100);
  for (const k of [].concat(press)) { await p.keyboard.press(k); await wait(80); }
};
await setKey('Gehe zu: Kundenportal', 'b'); await p.screenshot({ path: '/tmp/shots/k1.png' }); await p.keyboard.press('Escape'); await wait();
await free(); await p.keyboard.press('b'); await wait(); assert.equal(await h1(), 'Kundenportal'); ok('a key for a project');
await setKey('Gehe zu: Papierkorb', ['1', 'ArrowDown']); assert.match(await p.locator('dialog [role=status]').first().innerText(), /fest vergeben/); await p.keyboard.press('Control+Shift+p'); await wait(100); await p.keyboard.press('Escape'); await wait();
await free(); await p.keyboard.press('Control+Shift+p'); await wait(); assert.equal(await h1(), 'Papierkorb'); ok('fixed keys refused, combination taken');
await p.keyboard.press('h'); await wait(); await p.locator('.entry input').focus(); await p.keyboard.type('b'); assert.equal(await p.locator('.entry input').inputValue(), 'b'); await p.keyboard.press('Control+Shift+p'); await wait(); assert.equal(await h1(), 'Papierkorb'); await free(); await p.keyboard.press('h'); await wait(); ok('letters stay text while writing');
await setKey('Gehe zu: Management', 'e'); assert.match(await p.locator('dialog [role=status]').first().innerText(), /Vorher lag sie auf/); await p.keyboard.press('Escape'); await wait();
assert.ok(!(await p.locator('.hints').innerText()).includes('erledigt')); await free(); await p.keyboard.press('e'); await wait(); assert.equal(await h1(), 'Management'); ok('a key moves, the hints follow');
await free(); await p.keyboard.press('Control+k'); await wait(); await p.getByText('Alle Tasten zurücksetzen').click(); await wait(100); await p.keyboard.press('Escape'); await wait(); await free(); await p.keyboard.press('h'); await wait(); assert.match(await p.locator('.hints').innerText(), /E\s*erledigt/); ok('reset');

// trash
await p.locator('.row .name').first().click(); await wait(); const name = await p.locator('.row.sel .name').first().innerText();
await free(); await p.keyboard.press('Control+k'); await wait(); await p.keyboard.type('löschen'); await wait(100); await p.keyboard.press('Enter'); await wait();
await p.locator('nav button', { hasText: 'Papierkorb' }).click(); await wait(); assert.equal(await p.locator('.row').count(), 1);
await p.locator('.row .name').first().click(); await wait(); await p.screenshot({ path: '/tmp/shots/k2.png' });
await p.getByRole('button', { name: 'Papierkorb leeren' }).click(); await wait(); await p.screenshot({ path: '/tmp/shots/k3.png' });
await p.getByRole('button', { name: 'Abbrechen' }).click(); await wait(); assert.equal(await p.locator('.row').count(), 1);
await p.locator('.purgebar select').selectOption('30'); await wait(); assert.equal(await p.locator('dialog').count(), 0); assert.equal(await p.locator('.purgebar select').inputValue(), '30');
await p.locator('aside').getByRole('button', { name: 'Endgültig löschen' }).click(); await wait(); await p.locator('dialog').getByRole('button', { name: 'Endgültig löschen' }).click(); await wait();
assert.equal(await p.locator('.row').count(), 0); assert.match(await p.locator('.toast p').innerText(), /1 Datei/); ok(`only the trash deletes (${name.length > 0})`);
await p.locator('nav button', { hasText: 'Abläufe' }).click(); await wait(); await p.screenshot({ path: '/tmp/shots/k4.png' });
assert.deepEqual(errors, []); await b.close(); console.log('all good');

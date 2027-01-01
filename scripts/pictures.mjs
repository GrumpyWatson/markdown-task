// The pictures of the README, from the samples.
import { MOD, TODAY, at, browser, open, page, settle, shell, taskFile } from './browser.mjs';

async function samples(colorScheme) {
  const p = await open({ locale: 'en-GB', colorScheme, deviceScaleFactor: 2 });
  await p.addInitScript(() => localStorage.getItem('markdown-task') ?? localStorage.setItem('markdown-task', JSON.stringify({ lang: 'en', practised: true, read: ['week', 'month', 'table'], known: { steps: 3, done: 3, day: 3 } })));
  await p.goto(page('Markdown Task Test.html'));
  await p.locator('.welcome .btn.main').click();
  await p.locator('.row').first().waitFor();
  const skip = p.locator('.coach button').last();
  if (await skip.count()) await skip.click();
  await settle(p, 500);
  return p;
}
const shoot = (target, name) => target.screenshot({ path: at(`docs/${name}.png`) });

for (const look of ['light', 'dark']) {
  const p = await samples(look);
  await p.locator('.row .pick').nth(4).click();
  await settle(p);
  await shoot(p, `main-${look}`);
  if (look === 'dark') continue;
  for (const name of ['Week', 'Month', 'Table']) {
    await p.locator('nav button', { hasText: name }).click();
    if (name === 'Table') {
      await p.keyboard.press(`${MOD}+Shift+b`);
      await p.locator('.popbox .btn').click();
      await p.locator('.pop label', { hasText: 'Steps' }).click();
    }
    await settle(p);
    await shoot(p, name.toLowerCase());
  }
  await p.keyboard.press('Escape');
  await p.keyboard.press('h');
  await p.keyboard.press('n');
  await p.keyboard.type('Call Kim about the offer by Friday 2pm #cust !');
  await settle(p);
  await shoot(p.locator('.entry'), 'entry');
  await p.locator('.entry input').fill('');
  await p.locator('h1').click();
  await p.keyboard.press('?');
  await settle(p);
  await shoot(p.locator('dialog'), 'keys');
}
for (const look of ['light', 'dark']) {
  const p = await open({ locale: 'en-GB', colorScheme: look, deviceScaleFactor: 2, viewport: { width: 520, height: 520 } });
  await p.addInitScript(() => localStorage.setItem('markdown-task', JSON.stringify({ lang: 'en', quick: 'day' })));
  const files = Object.fromEntries(['Agenda for the team meeting', 'Feedback on the pilot', 'Agree the offer for phase 2', 'Write the weekly report'].map((t, i) => [`${i}.md`, i === 3 ? taskFile(t, `completedDate: ${TODAY}\n`).replace('status: open', 'status: done') : taskFile(t)]));
  await p.addInitScript(shell, { files });
  await p.goto(`${page('app/index.html')}#quick`);
  await settle(p);
  await p.addStyleTag({ content: `html.see-through { background: ${look === 'dark' ? '#0c0d10' : '#dfe4ee'} !important }` });
  await p.evaluate(() => window.tell('quick-shown', { at: 260, up: false }));
  await settle(p, 900);
  await shoot(p, `small-${look}`);
}
await browser.close();

// Draws the icons from assets/*.svg. Only needed after changing them.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [src, out, size] of [['icon', 'assets/icon.png', 1024], ['tray', 'src-tauri/tray.png', 44], ['icon', 'raycast/assets/icon.png', 512]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${readFileSync(`assets/${src}.svg`, 'utf8')}`);
  await p.screenshot({ path: out, omitBackground: true });
}
await b.close();

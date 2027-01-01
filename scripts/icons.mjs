// Draws the icons from assets/*.svg. `npx tauri icon assets/icon.png` then makes the other sizes.
import { readFileSync } from 'node:fs';
import { at, browser } from './browser.mjs';

for (const [source, target, size] of [['icon', 'assets/icon.png', 1024], ['tray', 'src-tauri/tray.png', 44], ['icon', 'raycast/assets/icon.png', 512]]) {
  const p = await browser.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<style>body { margin: 0 } svg { display: block; width: ${size}px; height: ${size}px }</style>${readFileSync(at(`assets/${source}.svg`), 'utf8')}`);
  await p.screenshot({ path: at(target), omitBackground: true });
}
await browser.close();

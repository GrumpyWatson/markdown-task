import { render } from 'preact';
import { App } from './app';
import { native, shell } from './native';
import { Quick } from './quick';
import { hasSettings, loadSettings, restoreSettings, saveSettings } from './settings';

/** The shell opens the same page twice: once as the large window and once, behind `#quick`, as the small one. */
const small = native && location.hash === '#quick';

/** The settings file of the app is what counts. The storage of the browser only makes it quick to read. */
async function prepare() {
  const kept = await shell.keptSettings();
  if (kept && restoreSettings(kept)) return;
  const settings = loadSettings();
  saveSettings(hasSettings() ? settings : { ...settings, lang: await shell.language() });
}

// Only the card of the small window is visible, the rest of it is see-through.
if (small) document.documentElement.classList.add('see-through');
const start = () => render(small ? <Quick /> : <App />, document.getElementById('app')!);
if (native && !small) void prepare().then(start, start);
else start();

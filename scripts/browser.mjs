// Shared by the checks and the pictures: Chrome, a fixed date, and a stand-in for the desktop shell.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'];
export const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
export const page = (path) => new URL(`../dist/${path}`, import.meta.url).href;
/** A Tuesday, so that nothing depends on the day a check runs. */
export const TODAY = '2026-12-15';

const executablePath = process.env.CHROME ?? CHROME.find(existsSync);
if (!executablePath) throw new Error('Chrome was not found. Set CHROME to its path.');
export const browser = await chromium.launch({ executablePath, args: ['--allow-file-access-from-files'] });
/** ⌘ on a Mac, Ctrl elsewhere */
export const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

/** Every page believes that it is this day, and the clock goes on from there. */
const clock = (shift) => {
  const Real = Date;
  const now = () => Real.now() + shift;
  globalThis.Date = new Proxy(Real, {
    construct: (target, args, self) => (args.length ? Reflect.construct(target, args, self) : new Real(now())),
    get: (target, key) => (key === 'now' ? now : Reflect.get(target, key)),
  });
};

/** Errors of all pages. A check ends with `finish`, which looks at them. */
const errors = [];
export async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE', ...options });
  await context.addInitScript(clock, new Date(`${TODAY}T10:00`).getTime() - Date.now());
  const p = await context.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return p;
}

/** Answers like the Rust side. `answers` replaces single ones; calls are kept in `window.calls`, and `tell(event, payload)` sends an event. */
export const shell = ({ files = {}, answers = {} } = {}) => {
  window.calls = [];
  const on = {};
  let id = 0;
  window.tell = (event, payload) => on[event]?.forEach((f) => f({ event, payload }));
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  const known = {
    folder: { id: '1', label: 'notes/tasks', brain: true }, language: 'de', scan: [], names: [], calendars: [], events: [], calendar_access: 'unavailable', raycast_status: 'unavailable',
    preferences: { mcp: 'off', server: '/app/mcp-server.mjs', shortcut: 'Control+Alt+Space', autostart: false, login_window: false, version: '0.0.0' },
    kept_settings: () => sessionStorage.getItem('kept'), keep_settings: ({ text }) => { sessionStorage.setItem('kept', text); return null; },
    list: () => Object.entries(files).map(([name, text]) => ({ name, version: text, changed: Date.now() })),
    read: ({ path }) => files[path.replace('tasks/', '')],
    write: ({ path, text }) => { files[path.replace('tasks/', '')] = text; return null; },
    create: ({ path, text }) => { files[path.replace('tasks/', '')] = text; return null; },
  };
  window.__TAURI_INTERNALS__ = {
    transformCallback: (f) => { window[`_${++id}`] = f; return id; },
    invoke: async (name, args = {}) => {
      window.calls.push([name, args]);
      if (name === 'plugin:event|listen') { (on[args.event] ??= []).push(window[`_${args.handler}`]); return id; }
      if (name === 'check_update' && !(name in answers)) throw 'none';
      const answer = name in answers ? answers[name] : known[name];
      return (typeof answer === 'function' ? answer(args) : answer) ?? null;
    },
  };
};
export const taskFile = (title, fields = `scheduled: ${TODAY}\n`) => `---\ntype: Task\ntitle: "${title}"\nstatus: open\n${fields}dateCreated: 2026-12-01T10:00:00+01:00\n---\n`;

export const settle = (p, ms = 350) => p.waitForTimeout(ms);
export const ok = (what) => console.log(`ok   ${what}`);
export async function finish() {
  await browser.close();
  if (errors.length) { console.error('errors in the page:', errors); process.exit(1); }
  console.log('all good');
}

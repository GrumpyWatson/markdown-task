import { useEffect, useState } from 'preact/hooks';
import { CalendarCard } from './calendar';
import type { Lang, Texts } from './i18n';
import { mac } from './learn';
import { type McpLevel, type Preferences, type UpdateState, app } from './native';
import { type Settings, readSettings, settingsText } from './settings';

const SHORTCUTS = [['Control+Alt+Space', mac ? '⌃⌥ Leertaste' : 'Strg Alt Leertaste'], ['Alt+Space', mac ? '⌥ Leertaste' : 'Alt Leertaste'], ['CmdOrCtrl+Shift+Space', mac ? '⌘⇧ Leertaste' : 'Strg Umschalt Leertaste'], ['Control+Alt+KeyN', mac ? '⌃⌥ N' : 'Strg Alt N']] as const;

export function ShortcutSelect({ x, lang, value, changed }: { x: Texts; lang: Lang; value: string; changed: () => void }) {
  const [taken, setTaken] = useState(false);
  const name = (n: string) => (lang === 'de' ? n : n.replace('Leertaste', 'Space').replace('Strg', 'Ctrl').replace('Umschalt', 'Shift'));
  return (
    <>
      <label>{x.shortcut}<select class="f" value={value} onChange={(e) => { setTaken(false); void app.setShortcut(e.currentTarget.value).catch(() => setTaken(true)).then(changed); }}>
        {SHORTCUTS.map(([k, n]) => <option key={k} value={k}>{name(n)}</option>)}<option value="">{x.shortcutOff}</option></select></label>
      {taken && <p class="late" role="alert">{x.shortcutTaken}</p>}
    </>
  );
}

export function RaycastCard({ x }: { x: Texts }) {
  const [state, setState] = useState<'unavailable' | 'ready' | 'installed' | 'busy' | 'done' | 'failed'>('unavailable');
  useEffect(() => { void app.raycast().then(setState, () => undefined); }, []);
  if (state === 'unavailable') return null;
  const install = () => { setState('busy'); app.installRaycast().then(() => setState('done'), () => setState('failed')); };
  return (
    <div class="card"><b>Raycast</b><p>{x.raycastText}</p>
      <button class="btn" disabled={state === 'busy'} onClick={install}>{state === 'busy' ? x.raycastBusy : state === 'ready' ? x.raycastInstall : x.raycastAgain}</button>
      <p class={state === 'failed' ? 'late' : ''} role="status">{state === 'done' ? x.raycastDone : state === 'failed' ? x.raycastFail : ''}</p>
    </div>
  );
}

/** Whether the app starts at login, and how it then appears. */
export function Login({ x, prefs, changed }: { x: Texts; prefs: Preferences; changed: () => void }) {
  return (
    <div>
      <label class="switch"><input type="checkbox" checked={prefs.autostart} onChange={(e) => void app.setAutostart(e.currentTarget.checked).then(changed, changed)} />{x.autostart}</label>
      {prefs.autostart && <label style={{ margin: '8px 0 0 30px' }}>{x.loginAs}<select class="f" value={prefs.login_window ? 'large' : 'small'} onChange={(e) => void app.setLoginWindow(e.currentTarget.value === 'large').then(changed, changed)}><option value="small">{x.loginSmall}</option><option value="large">{x.loginLarge}</option></select></label>}
    </div>
  );
}

function NotifyCard({ x }: { x: Texts }) {
  const [said, setSaid] = useState('');
  return (
    <div class="card"><b>{x.notifyTest}</b><p>{x.notifyText}</p>
      <button class="btn" onClick={() => void app.notify(x.notifyTitle, x.ringNow).then(() => setSaid(x.notifySent), () => setSaid(x.notifyFail))}>{x.notifyTry}</button><p role="status">{said}</p></div>
  );
}

function KeepCard({ x, settings, setSettings }: { x: Texts; settings: Settings; setSettings: (s: Settings) => void }) {
  const [said, setSaid] = useState('');
  const save = () => void app.exportSettings(x.keepFile, settingsText(settings)).then((ok) => setSaid(ok ? x.keepSaved : ''), () => setSaid(x.keepFail));
  const load = () => void app.importSettings().then((text) => {
    if (text === null) { setSaid(''); return; }
    const s = readSettings(text);
    // Deleting for good is chosen for one folder on one computer, never by a file.
    if (s) setSettings({ ...s, setup: true, purgeDays: 0, purgeFor: '' });
    setSaid(s ? x.keepLoaded : x.keepBad);
  }, () => setSaid(x.keepFail));
  return (
    <div class="card"><b>{x.keep}</b><p>{x.keepText}</p>
      <div class="acts" style={{ marginTop: 0 }}><button class="btn" onClick={save}>{x.keepSave}</button><button class="btn" onClick={load}>{x.keepLoad}</button></div><p role="status">{said}</p></div>
  );
}

/** Settings that only the desktop app has. */
export function Program({ part, editKeys, x, settings, setSettings, update, checkUpdate }: { part: 'remind' | 'program' | 'others' | 'care'; editKeys?: () => void; x: Texts; settings: Settings; setSettings: (s: Settings) => void; update: UpdateState; checkUpdate: () => void }) {
  const [p, setP] = useState<Preferences>();
  const load = () => app.preferences().then(setP);
  useEffect(() => { void load(); }, []);
  if (!p) return null;
  if (part === 'remind') return (
    <>
      <label class="switch"><input type="checkbox" checked={!!settings.remindAt} onChange={(e) => setSettings({ ...settings, remindAt: e.currentTarget.checked ? '09:00' : '' })} />{x.remind}
        <input class="f" type="time" style={{ width: '120px' }} aria-label={x.remind} disabled={!settings.remindAt} value={settings.remindAt || '09:00'} onChange={(e) => { if (e.currentTarget.value) setSettings({ ...settings, remindAt: e.currentTarget.value }); }} /></label>
      <CalendarCard x={x} settings={settings} setSettings={setSettings} />
      <NotifyCard x={x} />
    </>
  );
  if (part === 'program') return (
    <>
      <ShortcutSelect x={x} lang={settings.lang} value={p.shortcut} changed={load} />
      {editKeys && <div class="card"><b>{x.allCommands}</b><p>{x.keysText}</p><button class="btn" onClick={editKeys}>{x.keysEdit}</button></div>}
      <Login x={x} prefs={p} changed={load} />
    </>
  );
  if (part === 'others') return (
    <>
      <RaycastCard x={x} />
      <div class="card"><b>{x.service}</b><p>{mac ? x.serviceText : x.serviceWin}</p></div>
      <label>{x.mcp}<select class="f" value={p.mcp} onChange={(e) => void app.setMcp(e.currentTarget.value as McpLevel).then(load, load)}>{(['off', 'read', 'suggest', 'write'] as const).map((l) => <option key={l} value={l}>{x.mcpLevels[l]}</option>)}</select></label>
      {p.mcp !== 'off' && <><p class="warnbox">{x.mcpWarn}</p><p class="small">{x.mcpHow}</p><pre class="code">{JSON.stringify({ 'markdown-task': { command: 'node', args: [p.server] } }, null, 2)}</pre></>}
    </>
  );
  return (
    <>
      <div class="card"><b>{x.updates}</b><p>{x.version} {p.version}</p>
        {update.kind === 'newer' ? <button class="btn main" onClick={() => app.openReleases()}>{x.getUpdate(update.version)}</button> : <button class="btn" disabled={update.kind === 'busy'} onClick={checkUpdate}>{update.kind === 'busy' ? x.updateBusy : x.checkUpdate}</button>}
        <p role="status">{update.kind === 'current' ? x.upToDate : update.kind === 'none' ? x.noRelease : update.kind === 'offline' ? x.updateOffline : ''}</p>
        <label class="switch"><input type="checkbox" checked={settings.autoUpdate} onChange={(e) => setSettings({ ...settings, autoUpdate: e.currentTarget.checked })} /><span>{x.autoUpdate}<small>{x.autoUpdateText}</small></span></label>
      </div>
      <KeepCard x={x} settings={settings} setSettings={setSettings} />
    </>
  );
}

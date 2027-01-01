import { useEffect, useRef, useState } from 'preact/hooks';
import { useWindow } from '../hooks';
import type { Lang, Texts } from '../i18n';
import { mac } from '../keys';
import { type CalendarAccess, type CalendarInfo, MCP_LEVELS, type Preferences, type RaycastState, type UpdateState, shell } from '../native';
import { type Settings, readSettings, settingsText } from '../settings';
import { Choice, Switch } from './basics';

/** Settings that only the desktop app has. The setup guide uses some of them, too. */
export interface PartProps { x: Texts; settings: Settings; change: (patch: Partial<Settings>) => void }

const SHORTCUTS: [keys: string, name: string][] = mac
  ? [['Control+Alt+Space', '⌃⌥ Space'], ['Alt+Space', '⌥ Space'], ['CmdOrCtrl+Shift+Space', '⌘⇧ Space'], ['Control+Alt+KeyN', '⌃⌥ N']]
  : [['Control+Alt+Space', 'Ctrl Alt Space'], ['Alt+Space', 'Alt Space'], ['CmdOrCtrl+Shift+Space', 'Ctrl Shift Space'], ['Control+Alt+KeyN', 'Ctrl Alt N']];
const GERMAN_KEYS: Record<string, string> = { Space: 'Leertaste', Ctrl: 'Strg', Shift: 'Umschalt' };
const keyName = (name: string, lang: Lang) => (lang === 'de' ? name.replace(/Space|Ctrl|Shift/g, (k) => GERMAN_KEYS[k]!) : name);

export function usePreferences(): [Preferences | undefined, () => void] {
  const [prefs, setPrefs] = useState<Preferences>();
  const load = () => void shell.preferences().then(setPrefs, () => undefined);
  useEffect(load, []);
  return [prefs, load];
}

export function ShortcutChoice({ x, lang, prefs, changed }: { x: Texts; lang: Lang; prefs: Preferences; changed: () => void }) {
  const [taken, setTaken] = useState(false);
  const set = (keys: string) => { setTaken(false); void shell.setShortcut(keys).catch(() => setTaken(true)).then(changed); };
  return (
    <>
      <Choice label={x.shortcut} value={prefs.shortcut} set={set} options={[...SHORTCUTS.map(([k, n]) => [k, keyName(n, lang)] as const), ['', x.shortcutOff]]} />
      {taken && <p class="late" role="alert">{x.shortcutTaken}</p>}
    </>
  );
}

/** Whether the app starts at login, and how it then appears. */
export function LoginChoice({ x, prefs, changed }: { x: Texts; prefs: Preferences; changed: () => void }) {
  return (
    <div>
      <Switch on={prefs.autostart} set={(on) => void shell.setAutostart(on).then(changed, changed)} label={x.autostart} />
      {prefs.autostart && <div class="inset"><Choice label={x.loginAs} value={prefs.login_window ? 'large' : 'small'} set={(v) => void shell.setLoginWindow(v === 'large').then(changed, changed)} options={[['small', x.loginSmall], ['large', x.loginLarge]]} /></div>}
    </div>
  );
}

export function RaycastCard({ x }: { x: Texts }) {
  const [state, setState] = useState<RaycastState | 'busy' | 'done' | 'failed'>('unavailable');
  useEffect(() => { void shell.raycast().then(setState, () => undefined); }, []);
  if (state === 'unavailable') return null;
  const install = () => { setState('busy'); shell.installRaycast().then(() => setState('done'), () => setState('failed')); };
  return (
    <div class="card"><b>Raycast</b><p>{x.raycastText}</p>
      <button class="btn" disabled={state === 'busy'} onClick={install}>{state === 'busy' ? x.raycastBusy : state === 'ready' ? x.raycastInstall : x.raycastAgain}</button>
      <p class={state === 'failed' ? 'late' : ''} role="status">{state === 'done' ? x.raycastDone : state === 'failed' ? x.raycastFail : ''}</p>
    </div>
  );
}

/** Off until the user switches it on. Only then macOS asks for permission. */
export function CalendarCard({ x, settings, change }: PartProps) {
  const [access, setAccess] = useState<CalendarAccess>('unavailable');
  const [all, setAll] = useState<CalendarInfo[]>([]);
  const [asking, setAsking] = useState(false);
  const off = useRef(settings.calendarsOff);
  off.current = settings.calendarsOff;
  const look = async () => {
    const now = await shell.calendarAccess().catch(() => 'unavailable' as const);
    setAccess(now);
    if (now === 'granted') setAll(await shell.calendars().catch(() => []));
  };
  useEffect(() => void look(), []);
  // The user may come back from the system settings.
  useWindow('focus', look);
  if (access === 'unavailable') return null;
  const ask = async () => { setAsking(true); await shell.askForCalendar().catch(() => undefined); await look(); setAsking(false); };
  const show = (id: string, on: boolean) => change({ calendarsOff: [...off.current.filter((c) => c !== id), ...(on ? [] : [id])] });
  return (
    <div class="card">
      <Switch on={settings.calendar} disabled={asking} set={(on) => { change({ calendar: on }); if (on && access === 'ask') void ask(); }} label={<b>{x.calOn}</b>} why={x.calText} />
      {settings.calendar && access === 'ask' && <button class="btn" disabled={asking} onClick={() => void ask()}>{x.calAllow}</button>}
      {settings.calendar && access === 'denied' && <><p class="late">{x.calDeniedText}</p><button class="btn" onClick={() => shell.openCalendarSettings()}>{x.calOpenSettings}</button></>}
      {settings.calendar && access === 'granted' && all.map((c) => <Switch key={c.id} on={!settings.calendarsOff.includes(c.id)} set={(on) => show(c.id, on)} label={c.title} why={c.account || undefined} />)}
    </div>
  );
}

function NotifyCard({ x }: { x: Texts }) {
  const [said, setSaid] = useState('');
  const send = () => void shell.notify(x.notifyTitle, x.ringNow).then(() => setSaid(x.notifySent), () => setSaid(x.notifyFail));
  return <div class="card"><b>{x.notifyTest}</b><p>{x.notifyText}</p><button class="btn" onClick={send}>{x.notifyTry}</button><p role="status">{said}</p></div>;
}

function BackupCard({ x, settings, change }: PartProps) {
  const [said, setSaid] = useState('');
  const failed = () => setSaid(x.keepFail);
  const save = () => void shell.exportSettings(x.keepFile, settingsText(settings)).then((saved) => setSaid(saved ? x.keepSaved : ''), failed);
  const load = () => void shell.importSettings().then((text) => {
    const read = text === null ? undefined : readSettings(text);
    // Deleting for good is chosen for one folder on one computer, never by a file.
    if (read) change({ accent: undefined, ...read, setup: true, purgeDays: 0, purgeFor: '' });
    setSaid(text === null ? '' : read ? x.keepLoaded : x.keepBad);
  }, failed);
  return (
    <div class="card"><b>{x.keep}</b><p>{x.keepText}</p>
      <div class="acts"><button class="btn" onClick={save}>{x.keepSave}</button><button class="btn" onClick={load}>{x.keepLoad}</button></div>
      <p role="status">{said}</p>
    </div>
  );
}

export const RemindPart = ({ x, settings, change }: PartProps) => (
  <>
    <Switch on={!!settings.remindAt} set={(on) => change({ remindAt: on ? '09:00' : '' })} label={x.remind}>
      <input class="f time" type="time" aria-label={x.remind} disabled={!settings.remindAt} value={settings.remindAt || '09:00'} onChange={(e) => { if (e.currentTarget.value) change({ remindAt: e.currentTarget.value }); }} />
    </Switch>
    <CalendarCard x={x} settings={settings} change={change} />
    <NotifyCard x={x} />
  </>
);

export function StartPart({ x, lang, editKeys }: { x: Texts; lang: Lang; editKeys: () => void }) {
  const [prefs, load] = usePreferences();
  return (
    <>
      {prefs && <ShortcutChoice x={x} lang={lang} prefs={prefs} changed={load} />}
      <div class="card"><b>{x.allCommands}</b><p>{x.keysText}</p><button class="btn" onClick={editKeys}>{x.keysEdit}</button></div>
      {prefs && <LoginChoice x={x} prefs={prefs} changed={load} />}
    </>
  );
}

export function OthersPart({ x }: { x: Texts }) {
  const [prefs, load] = usePreferences();
  return (
    <>
      <RaycastCard x={x} />
      <div class="card"><b>{x.service}</b><p>{mac ? x.serviceText : x.serviceWin}</p></div>
      {prefs && <Choice label={x.mcp} value={prefs.mcp} set={(level) => void shell.setMcp(level).then(load, load)} options={MCP_LEVELS.map((l) => [l, x.mcpLevels[l]] as const)} />}
      {prefs && prefs.mcp !== 'off' && <>
        <p class="warnbox">{x.mcpWarn}</p><p class="small">{x.mcpHow}</p>
        <pre class="code">{JSON.stringify({ 'markdown-task': { command: 'node', args: [prefs.server] } }, null, 2)}</pre>
      </>}
    </>
  );
}

export function CarePart({ x, settings, change, update, checkUpdate }: PartProps & { update: UpdateState; checkUpdate: () => void }) {
  const [prefs] = usePreferences();
  const answer = { current: x.upToDate, none: x.noRelease, offline: x.updateOffline }[update.kind as string] ?? '';
  return (
    <>
      <div class="card"><b>{x.updates}</b><p>{x.version} {prefs?.version}</p>
        {update.kind === 'newer'
          ? <button class="btn main" onClick={() => shell.openReleases()}>{x.getUpdate(update.version)}</button>
          : <button class="btn" disabled={update.kind === 'busy'} onClick={checkUpdate}>{update.kind === 'busy' ? x.updateBusy : x.checkUpdate}</button>}
        <p role="status">{answer}</p>
        <Switch on={settings.autoUpdate} set={(on) => change({ autoUpdate: on })} label={x.autoUpdate} why={x.autoUpdateText} />
      </div>
      <BackupCard x={x} settings={settings} change={change} />
    </>
  );
}

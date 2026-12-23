import { useEffect, useState } from 'preact/hooks';
import { localDay } from '../core/dates';
import { sampleBrain } from './folders';
import type { Texts } from './i18n';
import { type FolderInfo, type Preferences, app } from './native';
import type { Settings } from './settings';
import { CalendarCard } from './calendar';
import { Login, RaycastCard, ShortcutSelect } from './program';

const STEPS = 5;

/** First start of the desktop app. Everything chosen here can be changed later in the settings. */
export function Setup({ x, settings, setSettings, done }: { x: Texts; settings: Settings; setSettings: (s: Settings) => void; done: (folder: FolderInfo | undefined, practise: boolean) => void }) {
  const [step, setStep] = useState(0);
  const [folder, setFolder] = useState<FolderInfo>();
  const [failed, setFailed] = useState(false);
  const [prefs, setPrefs] = useState<Preferences>();
  const load = () => app.preferences().then(setPrefs, () => undefined);
  useEffect(() => { void load(); void app.folder().then((f) => f && setFolder(f), () => undefined); }, []);
  const pick = async () => { setFailed(false); try { const f = await app.pick(); if (f) setFolder(f); } catch { setFailed(true); } };
  const check = (label: string, on: boolean, change: (on: boolean) => void, why?: string) => (
    <label class="switch"><input type="checkbox" checked={on} onChange={(e) => change(e.currentTarget.checked)} /><span>{label}{why && <small>{why}</small>}</span></label>
  );
  return (
    <div class="app"><div class="setup">
      <div class="dots" aria-hidden="true">{Array.from({ length: STEPS }, (_, i) => <i key={i} class={i < step ? 'past' : i === step ? 'now' : ''} />)}</div>
      <div class="setupstep set" key={step}>
        {step === 0 && <>
          <h1>{x.setup.folder}</h1><p>{x.setup.folderText}</p>
          <button class={`btn${folder ? '' : ' main'}`} onClick={pick}>{folder ? x.otherFolder : x.pick}</button>
          <button class="btn" onClick={async () => { setFailed(false); try { const f = await app.samples(sampleBrain(localDay(new Date()), settings.lang)); if (f) setFolder(f); } catch { setFailed(true); } }}>{x.sampleFolder}</button>
          <small>{x.sampleNote}</small>
          {folder && <p class="picked" role="status">✓ {folder.label}{folder.brain && <small>{x.setup.brainFound}</small>}</p>}
          {failed && <p class="late" role="alert">{x.readFail}</p>}
        </>}
        {step === 1 && <>
          <h1>{x.setup.scope}</h1><p>{x.setup.scopeText}</p>
          <div class="options" role="radiogroup" aria-label={x.setup.scope}>{(['simple', 'standard', 'all'] as const).map((k) => {
            const [name, what] = x.scopes[k].split(': ');
            return <label key={k} class={settings.scope === k ? 'on' : ''}><input type="radio" name="scope" checked={settings.scope === k} onChange={() => setSettings({ ...settings, scope: k, areas: {} })} /><span><b>{name}</b><small>{what}</small></span></label>;
          })}</div>
        </>}
        {step === 2 && <>
          <h1>{x.setup.help}</h1><p>{x.setup.helpText}</p>
          <CalendarCard x={x} settings={settings} setSettings={setSettings} />
          {check(x.morning, settings.morning, (on) => setSettings({ ...settings, morning: on }), x.morningWhy)}
          {check(x.followUpOn, settings.followUp > 0, (on) => setSettings({ ...settings, followUp: on ? 3 : 0 }), x.followUpWhy)}
          {check(x.dailyOn, !!settings.remindAt, (on) => setSettings({ ...settings, remindAt: on ? '09:00' : '' }), x.dailyWhy)}
        </>}
        {step === 3 && <>
          <h1>{x.setup.background}</h1><p>{x.setup.backgroundText}</p>
          {prefs && <><ShortcutSelect x={x} lang={settings.lang} value={prefs.shortcut} changed={load} />
            <Login x={x} prefs={prefs} changed={load} /></>}
          {check(x.autoUpdate, settings.autoUpdate, (on) => setSettings({ ...settings, autoUpdate: on }), x.autoUpdateText)}
          {check(x.animations, settings.animations, (on) => setSettings({ ...settings, animations: on }))}
          <RaycastCard x={x} />
        </>}
        {step === 4 && <>
          <h1>{x.setup.ready}</h1><p>{x.setup.readyText}</p>
          <button class="btn main" onClick={() => done(folder, true)}>{x.practice}</button>
          {folder && <button class="btn" onClick={() => done(folder, false)}>{x.start}</button>}
        </>}
      </div>
      <div class="setupnav">
        {step > 0 ? <button class="btn" onClick={() => setStep(step - 1)}>{x.setup.back}</button> : <span />}
        {step < STEPS - 1 && <button class={`btn${step === 0 && !folder ? '' : ' main'}`} onClick={() => setStep(step + 1)}>{step === 0 && !folder ? x.setup.later : x.setup.next}</button>}
      </div>
    </div></div>
  );
}

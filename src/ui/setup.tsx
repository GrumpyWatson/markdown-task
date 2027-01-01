import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { localDay } from '../core/dates';
import { sampleBrain } from './folders';
import type { Texts } from './i18n';
import { type FolderInfo, shell } from './native';
import { Dots, Switch } from './parts/basics';
import { CalendarCard, LoginChoice, type PartProps, RaycastCard, ShortcutChoice, usePreferences } from './parts/program';
import { SCOPES, type Scope } from './settings';

const STEPS = 5;
const Heading = ({ title, text }: { title: string; text: string }) => <><h1>{title}</h1><p>{text}</p></>;

function ScopeChoice({ x, settings, change }: PartProps) {
  const option = (scope: Scope) => {
    const [name, what] = x.scopes[scope].split(': ');
    const on = settings.scope === scope;
    return <label key={scope} class={on ? 'on' : ''}><input type="radio" name="scope" checked={on} onChange={() => change({ scope, areas: {} })} /><span><b>{name}</b><small>{what}</small></span></label>;
  };
  return <div class="options" role="radiogroup" aria-label={x.setup.scope}>{SCOPES.map(option)}</div>;
}

/** First start of the desktop app. Everything chosen here can be changed later in the settings. */
export function Setup({ x, settings, change, done }: PartProps & { x: Texts; done: (folder: FolderInfo | undefined, practise: boolean) => void }) {
  const [step, setStep] = useState(0);
  const [folder, setFolder] = useState<FolderInfo>();
  const [failed, setFailed] = useState(false);
  const [prefs, loadPrefs] = usePreferences();
  useEffect(() => { void shell.folder().then((f) => f && setFolder(f), () => undefined); }, []);
  const choose = async (open: () => Promise<FolderInfo | null>) => {
    setFailed(false);
    try { const f = await open(); if (f) setFolder(f); } catch { setFailed(true); }
  };
  const without = step === 0 && !folder;

  const pages: (() => ComponentChildren)[] = [
    () => <>
      <Heading title={x.setup.folder} text={x.setup.folderText} />
      <button class={`btn${folder ? '' : ' main'}`} onClick={() => choose(shell.pickFolder)}>{folder ? x.otherFolder : x.pick}</button>
      <button class="btn" onClick={() => choose(() => shell.sampleFolder(sampleBrain(localDay(new Date()), settings.lang)))}>{x.sampleFolder}</button>
      <small>{x.sampleNote}</small>
      {folder && <p class="picked" role="status">✓ {folder.label}{folder.brain && <small>{x.setup.brainFound}</small>}</p>}
      {failed && <p class="late" role="alert">{x.readFail}</p>}
    </>,
    () => <><Heading title={x.setup.scope} text={x.setup.scopeText} /><ScopeChoice x={x} settings={settings} change={change} /></>,
    () => <>
      <Heading title={x.setup.help} text={x.setup.helpText} />
      <CalendarCard x={x} settings={settings} change={change} />
      <Switch on={settings.morning} set={(on) => change({ morning: on })} label={x.morning} why={x.morningWhy} />
      <Switch on={settings.followUp > 0} set={(on) => change({ followUp: on ? 3 : 0 })} label={x.followUpOn} why={x.followUpWhy} />
      <Switch on={!!settings.remindAt} set={(on) => change({ remindAt: on ? '09:00' : '' })} label={x.dailyOn} why={x.dailyWhy} />
    </>,
    () => <>
      <Heading title={x.setup.background} text={x.setup.backgroundText} />
      {prefs && <><ShortcutChoice x={x} lang={settings.lang} prefs={prefs} changed={loadPrefs} /><LoginChoice x={x} prefs={prefs} changed={loadPrefs} /></>}
      <Switch on={settings.autoUpdate} set={(on) => change({ autoUpdate: on })} label={x.autoUpdate} why={x.autoUpdateText} />
      <Switch on={settings.animations} set={(on) => change({ animations: on })} label={x.animations} />
      <RaycastCard x={x} />
    </>,
    () => <>
      <Heading title={x.setup.ready} text={x.setup.readyText} />
      <button class="btn main" onClick={() => done(folder, true)}>{x.practice}</button>
      {folder && <button class="btn" onClick={() => done(folder, false)}>{x.start}</button>}
    </>,
  ];
  return (
    <div class="app"><div class="setup">
      <Dots count={STEPS} at={step} />
      <div class="setupstep set" key={step}>{pages[step]!()}</div>
      <div class="setupnav">
        {step > 0 ? <button class="btn" onClick={() => setStep(step - 1)}>{x.setup.back}</button> : <span />}
        {step < STEPS - 1 && <button class={`btn${without ? '' : ' main'}`} onClick={() => setStep(step + 1)}>{without ? x.setup.later : x.setup.next}</button>}
      </div>
    </div></div>
  );
}

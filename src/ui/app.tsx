import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Surroundings } from '../core/brain-folder';
import { localDay } from '../core/dates';
import { TaskStore } from '../core/store';
import { DeskWindow } from './desk';
import type { Change, Session } from './desk/desk';
import { OFFERS } from './desk/use-offer';
import { BrowserFolder, DemoFolder, type Dir, lastFolder, rememberFolder, sampleBrain } from './folders';
import { useMedia } from './hooks';
import { type Texts, texts } from './i18n';
import { type FolderInfo, native, openFolder, shell } from './native';
import { loadSettings, saveSettings } from './settings';
import { Setup } from './setup';
import { applyLook, isDark } from './theme';

/** The folder from last time, and how to open it again. */
interface Previous { name: string; open: () => Promise<void> }

interface WelcomeProps { x: Texts; previous?: Previous; failed: boolean; demo: () => void; samples: () => void; pick: () => void }
function Welcome({ x, previous, failed, demo, samples, pick }: WelcomeProps) {
  const able = native || !!window.showDirectoryPicker;
  return (
    <div class="app"><div class="welcome">
      <h1>{x.welcome}</h1><p class="muted">{x.welcomeText}</p>
      <button class="btn main" onClick={demo}>{x.tryDemo}</button>
      <p class="small">{x.demoNote}</p>
      {native && <><button class="btn" onClick={samples}>{x.openSamples}</button><p class="small">{x.sampleNote}</p></>}
      {previous && able && <button class="btn" onClick={() => void previous.open()}>{x.resume}{previous.name}</button>}
      <button class="btn" disabled={!able} onClick={pick}>{x.pick}</button>
      <p class="small">{native ? x.appPickNote : able ? x.pickNote : x.unsupported}</p>
      {failed && <p class="late" role="alert">{x.readFail}</p>}
    </div></div>
  );
}

async function storeFor(folder: Surroundings): Promise<TaskStore> {
  const store = new TaskStore(folder);
  await store.refresh();
  return store;
}

/** Opens a folder and shows its tasks, or a welcome until there is one. */
export function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [store, setStore] = useState<TaskStore>();
  const [previous, setPrevious] = useState<Previous>();
  const [failed, setFailed] = useState(false);
  /** the shell has said whether it knows a folder */
  const [asked, setAsked] = useState(!native);
  /** the real folder, waiting while someone practises */
  const waiting = useRef<TaskStore | undefined>(undefined);
  /** a new number draws the whole window afresh */
  const round = useRef(0);

  const x = texts[settings.lang];
  const dark = isDark(settings.look, useMedia('(prefers-color-scheme: dark)'));
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const change: Change = (patch) => setSettings((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) }));
  useEffect(() => applyLook(settings, dark), [settings, dark, still]);
  // Saved before the window is drawn: whoever closes it right after an answer is not asked again.
  useLayoutEffect(() => saveSettings(settings), [settings]);
  useEffect(() => { if (native) void shell.setLanguage(settings.lang).catch(() => undefined); }, [settings.lang]);

  // ---------- opening ----------
  const show = (s: TaskStore | undefined) => { round.current++; setStore(s); setFailed(false); };
  /** Runs something that may find the folder gone. */
  const attempt = async (job: () => Promise<unknown>) => { try { await job(); } catch { setFailed(true); } };
  const openDemo = async () => show(await storeFor(new DemoFolder(localDay(new Date()), settings.lang)));
  const openShell = (info: FolderInfo) => attempt(async () => show(await storeFor(await openFolder(info))));
  const openDir = (dir: Dir) => attempt(async () => {
    const mode = { mode: 'readwrite' };
    if ((await dir.queryPermission(mode)) !== 'granted' && (await dir.requestPermission(mode)) !== 'granted') return;
    show(await storeFor(await BrowserFolder.open(dir)));
    setPrevious({ name: dir.name, open: () => openDir(dir) });
    await rememberFolder(dir).catch(() => undefined);
  });
  const know = (info: FolderInfo) => setPrevious({ name: info.label, open: () => openShell(info) });

  useEffect(() => {
    if (!native) { void lastFolder().then((dir) => dir && setPrevious({ name: dir.name, open: () => openDir(dir) }), () => undefined); return; }
    void shell.folder().then((info) => {
      if (!info) return;
      know(info);
      // Whoever already has a folder needs no guide.
      change({ setup: true });
      void openShell(info);
    }, () => undefined).finally(() => setAsked(true));
  }, []);

  const pick = async () => {
    if (native) {
      const info = await shell.pickFolder().catch(() => null);
      if (info) { know(info); await openShell(info); }
      return;
    }
    const dir = await window.showDirectoryPicker!({ id: 'tasks', mode: 'readwrite' }).catch(() => undefined);
    if (dir) await openDir(dir);
  };
  const samples = () => attempt(async () => {
    const info = await shell.sampleFolder(sampleBrain(localDay(new Date()), settings.lang));
    if (!info) return;
    waiting.current = undefined;
    know(info);
    await openShell(info);
  });

  // ---------- drawing ----------
  if (store) {
    const leave = () => { waiting.current = undefined; setStore(undefined); };
    const session: Session = {
      leave,
      samples: () => void samples(),
      restart: () => { change({ setup: false }); leave(); },
      practise: () => {
        if (!(store.folder instanceof DemoFolder)) waiting.current = store;
        change({ practised: false });
        void openDemo();
      },
      back: waiting.current && (() => { show(waiting.current); waiting.current = undefined; }),
    };
    return <DeskWindow key={round.current} store={store} settings={settings} change={change} dark={dark} session={session} />;
  }
  if (!asked) return null;
  if (native && !settings.setup) {
    const done = async (info: FolderInfo | undefined, practise: boolean) => {
      // The guide has just shown these. Raycast may still be installed later.
      change({ setup: true, practised: !practise, offered: OFFERS.filter((o) => o !== 'raycast') });
      if (info) know(info);
      if (!practise) { if (info) await openShell(info); return; }
      if (info) await attempt(async () => { waiting.current = await storeFor(await openFolder(info)); });
      await openDemo();
    };
    return <Setup x={x} settings={settings} change={change} done={(info, practise) => void done(info, practise)} />;
  }
  return <Welcome x={x} previous={previous} failed={failed} demo={() => void openDemo()} samples={() => void samples()} pick={() => void pick()} />;
}

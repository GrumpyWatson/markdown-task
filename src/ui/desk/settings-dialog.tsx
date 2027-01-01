import type { ComponentChildren } from 'preact';
import { type Lang, texts } from '../i18n';
import { mac } from '../keys';
import { native, shell } from '../native';
import { Choice, Modal, Switch } from '../parts/basics';
import { CarePart, OthersPart, RemindPart, StartPart } from '../parts/program';
import { AREAS, LOOKS, QUICK_LOOKS, SCOPES } from '../settings';
import { defaultAccent, labelColor } from '../theme';
import { useDesk } from './desk';

export type Group = 'look' | 'areas' | 'remind' | 'program' | 'others' | 'care';
const FOLLOW_UP = [0, 1, 2, 3, 5, 7, 14];

const ColorField = ({ name, value, set, children }: { name: string; value: string; set: (c: string) => void; children?: ComponentChildren }) => (
  <div class="color"><input type="color" aria-label={name} value={value} onChange={(e) => set(e.currentTarget.value)} />{name}{children}</div>
);

function LookPart() {
  const d = useDesk();
  const { x, settings, change, dark, usedProjects, projects, view } = d;
  const remove = (label: string) => {
    change((s) => ({ labels: s.labels.filter((l) => l !== label) }));
    if (view.kind === 'project' && view.name === label) d.go({ kind: 'day', day: d.today });
  };
  return (
    <>
      <Choice label={x.look} value={settings.look} set={(look) => change({ look })} options={LOOKS.map((l) => [l, x[l]] as const)} />
      <Choice<Lang> label={x.language} value={settings.lang} set={(lang) => change({ lang })} options={[['de', 'Deutsch'], ['en', 'English']]} />
      <Switch on={settings.animations} set={(animations) => change({ animations })} label={x.animations} />
      <Switch on={settings.clean} set={(clean) => change({ clean })} label={x.clean} why={x.cleanText} />
      {native && <Choice label={x.quickLook} value={settings.quick} set={(quick) => change({ quick })} options={QUICK_LOOKS.map((q) => [q, x.quickLooks[q]] as const)} />}
      {!settings.clean && <Switch on={settings.keyTips} set={(keyTips) => change({ keyTips })} label={x.keyTips} />}
      <ColorField name={x.accent} value={settings.accent ?? defaultAccent(dark)} set={(accent) => change({ accent })}>
        {settings.accent && <button class="btn" onClick={() => change({ accent: undefined })}>{x.reset}</button>}
      </ColorField>
      {usedProjects.length > 0 && (
        <div><p class="small">{x.projectColors}</p>
          {usedProjects.map((p) => <ColorField key={p} name={p} value={labelColor(p, settings.colors, projects)} set={(c) => change((s) => ({ colors: { ...s.colors, [p]: c } }))}>
            {settings.labels.includes(p) && !d.inUse(p) && <button class="btn" aria-label={`${x.removeArea}: ${p}`} onClick={() => remove(p)}>{x.removeArea}</button>}
          </ColorField>)}
        </div>
      )}
    </>
  );
}

function AreasPart() {
  const d = useDesk();
  const { x, settings, change, view, today, lang } = d;
  const home = () => d.go({ kind: 'day', day: today });
  return (
    <>
      <Choice label={x.scope} value={settings.scope} set={(scope) => { change({ scope, areas: {} }); home(); }} options={SCOPES.map((s) => [s, x.scopes[s]] as const)} />
      <div class="card"><b>{x.areas}</b><p>{x.areasText}</p>
        {AREAS.map((a) => {
          const name = texts[lang][a];
          const toggle = (on: boolean) => { change((s) => ({ areas: { ...s.areas, [a]: on } })); if (!on && view.kind !== 'day') home(); };
          return (
            <div class="area" key={a}>
              <input type="checkbox" aria-label={name} checked={d.has[a]} onChange={(e) => toggle(e.currentTarget.checked)} />
              <input class="f" aria-label={name} placeholder={name} maxLength={24} value={settings.names[a] ?? ''} onInput={(e) => { const typed = e.currentTarget.value; change((s) => ({ names: { ...s.names, [a]: typed } })); }} />
            </div>
          );
        })}
        {settings.own.map((name) => <div class="area" key={`own-${name}`}><b>{name}</b><button class="btn" onClick={() => { change((s) => ({ own: s.own.filter((o) => o !== name) })); if (view.kind === 'area') home(); }}>{x.removeArea}</button></div>)}
        {settings.own.length > 0 && <p>{x.removeAreaNote}</p>}
        <div class="acts"><button class="btn" onClick={() => d.setDialog({ kind: 'area' })}>+ {x.newArea}</button></div>
      </div>
    </>
  );
}

function FollowPart() {
  const { x, settings, change } = useDesk();
  const days = [...new Set([...FOLLOW_UP, settings.followUp])].sort((a, b) => a - b);
  return (
    <>
      <Switch on={settings.tips} set={(tips) => change({ tips })} label={x.tipsOn} />
      <Switch on={settings.morning} set={(morning) => change({ morning })} label={x.morning} />
      <Choice label={x.chaseAfter} value={settings.followUp} set={(followUp) => change({ followUp })} options={days.map((n) => [n, x.chaseDays(n)] as const)} />
      {native && <RemindPart x={x} settings={settings} change={change} />}
    </>
  );
}

function FolderPart() {
  const d = useDesk();
  const { x, session } = d;
  return (
    <>
      {native && <StartPart x={x} lang={d.lang} editKeys={() => d.setDialog({ kind: 'commands' })} />}
      <div><p class="small">{x.folder}</p>
        <div class="color">{d.folderName ?? x.demoFolder}<button class="btn" onClick={session.leave}>{x.otherFolder}</button></div>
        {native && (
          <div class="acts">
            {!d.demo && <button class="btn" onClick={() => shell.revealFolder()}>{mac ? x.reveal : x.revealWin}</button>}
            <button class="btn" title={x.sampleNote} onClick={() => { d.setDialog(undefined); session.samples(); }}>{x.openSamples}</button>
          </div>
        )}
      </div>
    </>
  );
}

/** All settings in groups, of which one is open at a time. */
export function SettingsDialog({ open = 'look', close }: { open?: Group; close: () => void }) {
  const d = useDesk();
  const { x, session, settings, change } = d;
  const group = (id: Group, content: ComponentChildren) => (
    <details name="settings" class="group" open={open === id}><summary>{x.groups[id]}</summary><div class="set">{content}</div></details>
  );
  return (
    <Modal label={x.settings} close={close}>
      <h2>{x.settings}</h2>
      <div class="set groups">
        {group('look', <LookPart />)}
        {group('areas', <AreasPart />)}
        {group('remind', <FollowPart />)}
        {group('program', <FolderPart />)}
        {native && group('others', <OthersPart x={x} />)}
        {native && group('care', <CarePart x={x} settings={settings} change={change} update={d.update} checkUpdate={() => void d.checkUpdate()} />)}
      </div>
      <div class="acts">
        <button class="btn main" onClick={close}>{x.close}</button>
        <button class="btn" onClick={() => { close(); session.practise(); }}>{x.practice}</button>
        {native && <button class="btn" onClick={() => { close(); session.restart(); }}>{x.setupAgain}</button>}
      </div>
    </Modal>
  );
}

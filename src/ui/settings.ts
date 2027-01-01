import type { Lang } from './i18n';
import { type Skill, refuse } from './keys';
import { native, shell } from './native';
import { recall, recallJson, remember } from './storage';

/** Entries of the sidebar that can be switched off and renamed. */
export const AREAS = ['review', 'waiting', 'week', 'month', 'board', 'table', 'flows', 'projects'] as const;
export type Area = (typeof AREAS)[number];
export const SCOPES = ['simple', 'standard', 'all'] as const;
export type Scope = (typeof SCOPES)[number];
export const LOOKS = ['system', 'light', 'dark'] as const;
export const QUICK_LOOKS = ['day', 'slim', 'input'] as const;
export const PURGE: readonly number[] = [0, 7, 14, 30, 60, 90];

export interface Settings {
  look: (typeof LOOKS)[number];
  lang: Lang;
  accent?: string;
  /** own colours of labels */
  colors: Record<string, string>;
  animations: boolean;
  /** without explanations, examples and key hints */
  clean: boolean;
  /** the sidebar and the details of a list are folded out */
  sideLeft: boolean;
  sideRight: boolean;
  /** their widths in pixels, if they were dragged */
  widthLeft?: number;
  widthRight?: number;
  /** how much the sidebar shows; `areas` has what was switched by hand */
  scope: Scope;
  areas: Partial<Record<Area, boolean>>;
  /** own names for areas */
  names: Partial<Record<Area, string>>;
  /** areas the user made up */
  own: string[];
  /** labels the user made, which stay in the sidebar without a task */
  labels: string[];
  /** entries of the sidebar in the order the user gave them, empty for the usual one */
  order: string[];
  /** own keys by command, only what differs from the default */
  keys: Record<string, string>;
  keyTips: boolean;
  tips: boolean;
  /** suggestions that were turned down */
  declined: string[];
  /** how often each skill was used */
  known: Partial<Record<Skill, number>>;
  practised: boolean;
  /** explanations the user has already read */
  read: string[];
  /** offers the user has answered, or seen in the setup */
  offered: string[];
  /** time of day for the daily notification, empty for none */
  remindAt: string;
  /** go through what was left over on the first opening of a day */
  morning: boolean;
  /** days until someone who owes something is chased, 0 for never */
  followUp: number;
  /** show the events of the day from the calendar of macOS */
  calendar: boolean;
  calendarsOff: string[];
  /** days after which deleted files go to the trash of the computer, 0 for never */
  purgeDays: number;
  /** the only folder this was chosen for */
  purgeFor: string;
  /** how the small window looks */
  quick: (typeof QUICK_LOOKS)[number];
  /** columns of the table in their order, empty for the usual ones */
  table: string[];
  /** widths in pixels, only of columns that were changed by hand */
  tableWidths: Record<string, number>;
  /** what the table is sorted by, `due` or `due:down` */
  tableSort: string;
  /** the details stand beside the table */
  tableDetails: boolean;
  /** flows from elsewhere in the folder that the user took out of the list */
  hiddenFlows: string[];
  /** the first start is finished */
  setup: boolean;
  /** look for a new version once a day */
  autoUpdate: boolean;
}

const defaults = (): Settings => ({
  look: 'system', lang: navigator.language.startsWith('de') ? 'de' : 'en', colors: {}, animations: true, clean: false, sideLeft: true, sideRight: true,
  scope: 'all', areas: {}, names: {}, own: [], labels: [], order: [], keys: {}, keyTips: true, tips: true, declined: [], known: {}, practised: false, read: [], offered: [],
  remindAt: '', morning: true, followUp: 3, calendar: false, calendarsOff: [], purgeDays: 0, purgeFor: '',
  table: [], tableWidths: {}, tableSort: '', tableDetails: true,
  quick: 'day', hiddenFlows: [], setup: false, autoUpdate: true,
});

const PRESET: Record<Scope, readonly Area[]> = {
  simple: [],
  standard: ['waiting', 'week', 'month', 'table', 'projects'],
  all: ['review', 'waiting', 'week', 'month', 'table', 'flows', 'projects'],
};
export const shows = (s: Settings, a: Area): boolean => s.areas[a] ?? PRESET[s.scope].includes(a);

// ---------- reading ----------

type Check = (v: unknown) => boolean;
const isText: Check = (v) => typeof v === 'string';
const isFlag: Check = (v) => typeof v === 'boolean';
const isColor: Check = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const oneOf = (all: readonly unknown[]): Check => (v) => all.includes(v);
const listOf = (check: Check): Check => (v) => Array.isArray(v) && v.every(check);
const mapOf = (check: Check): Check => (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every(check);

const CHECKS: Record<keyof Settings, Check> = {
  look: oneOf(LOOKS), lang: oneOf(['de', 'en']), accent: isColor, colors: mapOf(isColor), animations: isFlag, clean: isFlag, sideLeft: isFlag, sideRight: isFlag, widthLeft: Number.isFinite, widthRight: Number.isFinite,
  scope: oneOf(SCOPES), areas: mapOf(isFlag), names: mapOf(isText), own: listOf(isText), labels: listOf(isText), order: listOf(isText), keys: mapOf(isText), keyTips: isFlag, tips: isFlag,
  declined: listOf(isText), known: mapOf((v) => typeof v === 'number'), practised: isFlag, read: listOf(isText), offered: listOf(isText),
  remindAt: (v) => v === '' || (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)),
  morning: isFlag, followUp: (v) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 60,
  calendar: isFlag, calendarsOff: listOf(isText), purgeDays: oneOf(PURGE), purgeFor: isText,
  table: listOf(isText), tableWidths: mapOf(Number.isFinite), tableSort: isText, tableDetails: isFlag,
  quick: oneOf(QUICK_LOOKS), hiddenFlows: listOf(isText), setup: isFlag, autoUpdate: isFlag,
};

/** Takes over what the app knows and what is of the right kind. Anything else keeps its default. */
function accept(from: Record<string, unknown>): Settings {
  const good = Object.entries(CHECKS).filter(([key, check]) => check(from[key])).map(([key]) => [key, from[key]]);
  const s: Settings = { ...defaults(), ...Object.fromEntries(good) };
  return { ...s, keys: Object.fromEntries(Object.entries(s.keys).filter(([, k]) => k === '' || !refuse(k))) };
}

const KEY = 'markdown-task';
export const hasSettings = (): boolean => recall(KEY) !== undefined;
export const loadSettings = (): Settings => {
  const saved = recallJson<Record<string, unknown>>(KEY) ?? {};
  // Early versions kept the board on its own.
  return accept(saved.board ? { ...saved, areas: { board: true, ...(saved.areas as object) } } : saved);
};
export function saveSettings(s: Settings): void {
  remember(KEY, JSON.stringify(s));
  if (native) void shell.keepSettings(settingsText(s)).catch(() => undefined);
}

export const settingsText = (s: Settings): string => JSON.stringify({ app: 'markdown-task', settings: s }, null, 2);
/** Reads a settings file, or returns undefined if it is something else. */
export function readSettings(text: string): Settings | undefined {
  try {
    const file = JSON.parse(text);
    return file?.app === 'markdown-task' && file.settings && typeof file.settings === 'object' ? accept(file.settings) : undefined;
  } catch { return undefined; }
}
/** Puts the settings from the file of the app into the quick storage. */
export function restoreSettings(text: string): boolean {
  const s = readSettings(text);
  if (s) remember(KEY, JSON.stringify(s));
  return !!s;
}

// ---------- what the user has seen ----------

/** What the user knows of each file, to show what others have changed since. */
export type Marks = Record<string, string>;
const seenKey = (folder: string) => `markdown-task-seen:${folder}`;
export const loadMarks = (folder: string): Marks | undefined => recallJson<Marks>(seenKey(folder));
export const saveMarks = (folder: string, marks: Marks): void => remember(seenKey(folder), JSON.stringify(marks));

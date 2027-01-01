import { type Lang } from './i18n';
import type { Cmd } from './learn';
import { refuse } from './keys';
import { app, native } from './native';

export const AREAS = ['review', 'waiting', 'week', 'month', 'board', 'table', 'flows', 'projects'] as const;
export type Area = (typeof AREAS)[number];
const PRESET: Record<'simple' | 'standard' | 'all', readonly Area[]> = { simple: [], standard: ['waiting', 'week', 'month', 'table', 'projects'], all: ['review', 'waiting', 'week', 'month', 'table', 'flows', 'projects'] };
export const shows = (s: Settings, a: Area) => s.areas[a] ?? PRESET[s.scope].includes(a);

export interface Settings {
  look: 'system' | 'light' | 'dark'; lang: Lang; accent?: string; colors: Record<string, string>; animations: boolean;
  scope: 'simple' | 'standard' | 'all'; tips: boolean; keyTips: boolean; declined: string[]; known: Partial<Record<Cmd, number>>; practised: boolean;
  /** without explanations, examples and key hints */
  clean: boolean;
  /** columns of the table in their order, empty for the usual ones */
  table: string[];
  /** width of a column in pixels, only where it was dragged */
  tableWidths: Record<string, number>;
  /** column the table is sorted by, `due` or `due:down` */
  tableSort: string;
  tableShow: 'open' | 'done' | 'all';
  /** show the selected task beside the table */
  tableDetails: boolean;
  /** time of day for the reminder, empty for none */
  remindAt: string;
  /** go through what was left over on the first opening of a day */
  morning: boolean;
  /** days until someone who owes something is chased, 0 for never */
  followUp: number;
  /** show the events of the day from the calendar of macOS */
  calendar: boolean;
  /** offers the user has answered, or seen in the setup guide */
  offered: string[];
  /** calendars that are not shown */
  calendarsOff: string[];
  /** days after which files in the trash go to the trash of the computer, 0 for never */
  purgeDays: number;
  /** the only folder this was chosen for */
  purgeFor: string;
  /** own keys by command, only what differs from the default */
  keys: Record<string, string>;
  /** areas switched on or off by hand; the others follow `scope` */
  areas: Partial<Record<Area, boolean>>;
  /** how the small window looks */
  quick: 'day' | 'slim' | 'input';
  /** own names for areas */
  names: Partial<Record<Area, string>>;
  /** names of flows from the folder that the user took out of the list; their files stay as they are */
  hiddenFlows: string[];
  /** areas the user made up */
  own: string[];
  /** explanations the user has already read */
  read: string[];
  /** the first start is finished */
  setup: boolean;
  /** look for a new version once a day */
  autoUpdate: boolean;
}
const KEY = 'markdown-task';

const defaults = (): Settings => ({ look: 'system', lang: navigator.language.startsWith('de') ? 'de' : 'en', colors: {}, animations: true, clean: false, table: [], tableWidths: {}, tableSort: '', tableShow: 'open', tableDetails: true, scope: 'all', tips: true, keyTips: true, declined: [], known: {}, practised: false, remindAt: '', morning: true, followUp: 3, calendar: false, calendarsOff: [], offered: [], purgeDays: 0, purgeFor: '', keys: {}, areas: {}, names: {}, quick: 'day', hiddenFlows: [], own: [], read: [], setup: false, autoUpdate: true });
export const loadSettings = (): Settings => {
  const base = defaults();
  try {
    const { board, ...saved } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    // 0.1.0 kept the board on its own
    return { ...base, ...saved, areas: { ...(board ? { board } : {}), ...saved.areas } };
  } catch { return base; }
};
export const hasSettings = () => { try { return localStorage.getItem(KEY) !== null; } catch { return false; } };
export const saveSettings = (s: Settings) => {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* they then last until the window closes */ }
  if (native) void app.keepSettings(settingsText(s)).catch(() => undefined);
};

export const settingsText = (s: Settings) => JSON.stringify({ app: 'markdown-task', settings: s }, null, 2);

export const PURGE = [0, 7, 14, 30, 60, 90] as const;
const CHOICES: Partial<Record<keyof Settings, readonly unknown[]>> = { look: ['system', 'light', 'dark'], lang: ['de', 'en'], scope: ['simple', 'standard', 'all'], quick: ['day', 'slim', 'input'], tableShow: ['open', 'done', 'all'], purgeDays: PURGE };
const COLOR = /^#[0-9a-f]{6}$/i;
/** Reads a settings file. Only fields the app knows, of the right kind, are taken over; anything else keeps its default. */
export function readSettings(text: string): Settings | undefined {
  try {
    const file = JSON.parse(text);
    if (file?.app !== 'markdown-task' || typeof file.settings !== 'object' || !file.settings) return undefined;
    const from = file.settings as Record<string, unknown>;
    const out = defaults() as unknown as Record<string, unknown>;
    const KIND: Partial<Record<keyof Settings, string>> = { colors: 'string', known: 'number', areas: 'boolean', names: 'string', keys: 'string', tableWidths: 'number' };
    for (const [key, base] of Object.entries(out)) {
      const v = from[key];
      if (Array.isArray(base) ? !Array.isArray(v) || v.some((y) => typeof y !== 'string') : typeof v !== typeof base || v === null || Array.isArray(v)) continue;
      const kind = KIND[key as keyof Settings];
      if (kind && Object.values(v as object).some((y) => typeof y !== kind)) continue;
      if (CHOICES[key as keyof Settings] && !CHOICES[key as keyof Settings]!.includes(v)) continue;
      if (key === 'remindAt' && v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) continue;
      if (key === 'followUp' && !(Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 60)) continue;
      if (key === 'keys') { out.keys = Object.fromEntries(Object.entries(v as Record<string, string>).filter(([, k]) => k === '' || !refuse(k))); continue; }
      if (key === 'colors' && Object.values(v as object).some((c) => !COLOR.test(c))) continue;
      out[key] = v;
    }
    if (typeof from.accent === 'string' && COLOR.test(from.accent)) out.accent = from.accent;
    return out as unknown as Settings;
  } catch { return undefined; }
}
/** Puts the settings from the file of the app into the quick storage. */
export const restoreSettings = (text: string) => {
  const s = readSettings(text);
  if (s) try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* the defaults then count */ }
  return !!s;
};

const seenKey = (label: string) => `markdown-task-seen:${label}`;
type Marks = Record<string, string>;
/** What the user knows of each file, to show what others changed since. */
export const loadMarks = (label: string): Marks | undefined => { try { return JSON.parse(localStorage.getItem(seenKey(label)) ?? 'null') ?? undefined; } catch { return undefined; } };
export const saveMarks = (label: string, m: Marks) => { try { localStorage.setItem(seenKey(label), JSON.stringify(m)); } catch { /* nothing is marked as new then */ } };

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { CalendarEvent } from '../core/agenda';
import { BrainFolder, type NoteHead } from '../core/brain-folder';
import type { FileInfo } from '../core/store';
import type { Lang } from './i18n';

/** True in the desktop app, false in the browser. */
export const native = '__TAURI_INTERNALS__' in window;

export interface FolderInfo { id: string; label: string; brain: boolean }
export const MCP_LEVELS = ['off', 'read', 'suggest', 'write'] as const;
export type McpLevel = (typeof MCP_LEVELS)[number];
export interface Preferences { mcp: McpLevel; server: string; shortcut: string; autostart: boolean; login_window: boolean; version: string }
export type CalendarAccess = 'unavailable' | 'ask' | 'granted' | 'denied';
export interface CalendarInfo { id: string; title: string; account: string }
export type RaycastState = 'unavailable' | 'ready' | 'installed';
export type UpdateState = { kind: 'idle' | 'busy' | 'current' | 'none' | 'offline' } | { kind: 'newer'; version: string };

/** Every command of the shell in `src-tauri`, with its arguments and its answer. */
export const shell = {
  // folder
  folder: () => invoke<FolderInfo | null>('folder'),
  pickFolder: () => invoke<FolderInfo | null>('pick_folder'),
  sampleFolder: (files: Record<string, string>) => invoke<FolderInfo | null>('sample_folder', { files }),
  revealFolder: () => invoke<void>('reveal_folder'),

  // settings
  keptSettings: () => invoke<string | null>('kept_settings'),
  keepSettings: (text: string) => invoke<void>('keep_settings', { text }),
  /** false if the user cancelled */
  exportSettings: (name: string, text: string) => invoke<boolean>('export_settings', { name, text }),
  importSettings: () => invoke<string | null>('import_settings'),
  preferences: () => invoke<Preferences>('preferences'),
  language: () => invoke<Lang>('language'),
  setLanguage: (lang: Lang) => invoke<void>('set_language', { lang }),
  setMcp: (level: McpLevel) => invoke<void>('set_mcp', { level }),
  setShortcut: (keys: string) => invoke<void>('set_shortcut', { keys }),
  setAutostart: (on: boolean) => invoke<void>('set_autostart', { on }),
  setLoginWindow: (on: boolean) => invoke<void>('set_login_window', { on }),

  // calendar
  calendarAccess: () => invoke<CalendarAccess>('calendar_access'),
  askForCalendar: () => invoke<CalendarAccess>('calendar_ask'),
  openCalendarSettings: () => invoke<void>('calendar_settings'),
  calendars: () => invoke<CalendarInfo[]>('calendars'),
  events: (from: number, to: number, off: string[]) => invoke<CalendarEvent[]>('events', { from, to, off }),

  // other programs
  raycast: () => invoke<RaycastState>('raycast_status'),
  installRaycast: () => invoke<void>('install_raycast'),
  /** text that another program handed over, once */
  takeText: () => invoke<string | null>('take_text'),
  openReleases: () => invoke<void>('open_releases'),

  // windows
  notify: (title: string, body: string) => invoke<void>('notify', { title, body }),
  /** how many reminders wait, shown beside the icon in the menu bar */
  badge: (count: number) => invoke<void>('badge', { count }),
  showMain: () => invoke<void>('show_main'),
  hideQuick: () => invoke<void>('hide_quick'),
  quit: () => invoke<void>('quit'),
  /** keeps the app from ending while something is saved; `stay` calls it off */
  quitHold: (stay: boolean) => invoke<void>('quit_hold', { stay }),
  /** everything is saved, the app may end */
  quitNow: () => invoke<void>('quit_now'),
};

export async function checkForUpdate(): Promise<UpdateState> {
  try {
    const { newer } = await invoke<{ newer: string | null }>('check_update');
    return newer ? { kind: 'newer', version: newer } : { kind: 'current' };
  } catch (e) { return { kind: e === 'none' ? 'none' : 'offline' }; }
}

/** The chosen folder, read and written by the shell. */
export const openFolder = (info: FolderInfo): Promise<BrainFolder> => BrainFolder.open({
  ...info,
  list: () => invoke<FileInfo[]>('list'),
  read: (path) => invoke<string>('read', { path }),
  write: (path, text) => invoke<void>('write', { path, text }),
  create: (path, text) => invoke<void>('create', { path, text }),
  remove: (path) => invoke<void>('remove', { path }),
  scan: () => invoke<NoteHead[]>('scan'),
  names: () => invoke<string[]>('names'),
});

/** Listens to an event of the shell until the returned function is called. */
export function listenTo<T>(event: string, f: (payload: T) => void): () => void {
  const stop = listen<T>(event, (e) => f(e.payload));
  return () => void stop.then((end) => end());
}

/** Only after a click. The shell checks the kind of address again. */
export function openLink(url: string): void {
  if (native) void invoke('open_link', { url }).catch(() => undefined);
  else window.open(url, '_blank', 'noopener,noreferrer');
}

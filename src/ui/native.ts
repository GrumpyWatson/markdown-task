import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { BrainFolder, type Disk, type NoteHead } from '../core/brain-folder';
import type { CalendarEvent } from '../core/agenda';
import type { FileInfo } from '../core/store';

/** True in the desktop app, false in the browser. */
export const native = '__TAURI_INTERNALS__' in window;

export interface FolderInfo { id: string; label: string; brain: boolean }
export type McpLevel = 'off' | 'read' | 'suggest' | 'write';
export interface Preferences { mcp: McpLevel; server: string; shortcut: string; autostart: boolean; login_window: boolean; version: string }
export type CalendarAccess = 'unavailable' | 'ask' | 'granted' | 'denied';
export interface CalendarInfo { id: string; title: string; account: string }
export type UpdateState = { kind: 'idle' | 'busy' | 'current' | 'none' | 'offline' } | { kind: 'newer'; version: string }

const disk = (info: FolderInfo): Disk => ({
  ...info,
  list: () => invoke<FileInfo[]>('list'),
  read: (path) => invoke<string>('read', { path }),
  write: (path, text) => invoke('write', { path, text }),
  remove: (path) => invoke('remove', { path }),
  create: (path, text) => invoke('create', { path, text }),
  scan: () => invoke<NoteHead[]>('scan'),
  names: () => invoke<string[]>('names'),
});

export const app = {
  folder: () => invoke<FolderInfo | null>('folder'),
  pick: () => invoke<FolderInfo | null>('pick_folder'),
  samples: (files: Record<string, string>) => invoke<FolderInfo | null>('sample_folder', { files }),
  reveal: () => invoke('reveal_folder'),
  open: (info: FolderInfo) => BrainFolder.open(disk(info)),
  preferences: () => invoke<Preferences>('preferences'),
  language: () => invoke<'de' | 'en'>('language'),
  raycast: () => invoke<'unavailable' | 'ready' | 'installed'>('raycast_status'),
  installRaycast: () => invoke('install_raycast'),
  checkUpdate: (): Promise<UpdateState> => invoke<{ newer: string | null }>('check_update').then((u) => (u.newer ? { kind: 'newer', version: u.newer } : { kind: 'current' }), (e) => ({ kind: e === 'none' ? 'none' : 'offline' })),
  openReleases: () => invoke('open_releases'),
  setLanguage: (lang: string) => invoke('set_language', { lang }),
  setMcp: (level: McpLevel) => invoke('set_mcp', { level }),
  setShortcut: (keys: string) => invoke('set_shortcut', { keys }),
  setAutostart: (on: boolean) => invoke('set_autostart', { on }),
  setLoginWindow: (on: boolean) => invoke('set_login_window', { on }),
  /** text that another program handed over, once */
  takeText: () => invoke<string | null>('take_text'),
  calendarAccess: () => invoke<CalendarAccess>('calendar_access'),
  calendarAsk: () => invoke<CalendarAccess>('calendar_ask'),
  calendars: () => invoke<CalendarInfo[]>('calendars'),
  events: (from: number, to: number, off: string[]) => invoke<CalendarEvent[]>('events', { from, to, off }),
  calendarSettings: () => invoke('calendar_settings'),
  quit: () => invoke('quit'),
  /** everything is saved, the app may end */
  /** keeps the app from ending while something is saved; `stay` calls it off */
  quitHold: (stay: boolean) => invoke('quit_hold', { stay }),
  quitNow: () => invoke('quit_now'),
  /** how many reminders wait, shown beside the menu bar icon */
  badge: (count: number) => invoke('badge', { count }),
  keptSettings: () => invoke<string | null>('kept_settings'),
  keepSettings: (text: string) => invoke('keep_settings', { text }),
  /** false if the user cancelled */
  exportSettings: (name: string, text: string) => invoke<boolean>('export_settings', { name, text }),
  importSettings: () => invoke<string | null>('import_settings'),
  notify: (title: string, body: string) => invoke('notify', { title, body }),
  showMain: () => invoke('show_main'),
  hideQuick: () => invoke('hide_quick'),
};

export const on = <T,>(event: string, f: (payload: T) => void) => {
  const stop = listen<T>(event, (e) => f(e.payload));
  return () => { void stop.then((s) => s()); };
};

/** Only after a click, and the shell checks the kind of address again. */
export const openLink = (url: string) => {
  if (native) void invoke('open_link', { url }).catch(() => undefined);
  else window.open(url, '_blank', 'noopener,noreferrer');
};

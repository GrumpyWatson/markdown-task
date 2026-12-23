import { BrainFolder } from "./shared/core/brain-folder";
import { type Day, toUtc } from "./shared/core/dates";
import { TaskStore } from "./shared/core/store";
import { openDisk, readConfig, readConfigNow } from "./shared/node/disk";

// Folder and language are chosen once, in the app.
export const german = readConfigNow().lang !== "en";
export const say = (de: string, en: string) => (german ? de : en);

export class NoFolder extends Error {}

export interface Loaded { store: TaskStore; folder: BrainFolder; projects: string[] }

export async function load(): Promise<Loaded> {
  const path = (await readConfig()).folder;
  if (!path) throw new NoFolder(say("Öffne einmal die App Markdown Task und wähl dort deinen Ordner.", "Open the Markdown Task app once and choose your folder there."));
  const folder = await BrainFolder.open(await openDisk(path));
  const store = new TaskStore(folder);
  await store.refresh();
  const projects = [...new Set([...folder.projects, ...store.tasks.flatMap((t) => (t.project ? [t.project] : []))])].sort((a, b) => a.localeCompare(b));
  return { store, folder, projects };
}

export const show = (d: Day) => toUtc(d).toLocaleDateString(german ? "de-DE" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

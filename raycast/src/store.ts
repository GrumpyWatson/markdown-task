import { BrainFolder } from "./shared/core/brain-folder";
import { type Day, toUtc } from "./shared/core/dates";
import { TaskStore } from "./shared/core/store";
import { openDisk, readConfigNow } from "./shared/node/disk";

// Folder and language are chosen once, in the app.
const german = readConfigNow().lang !== "en";
export const say = (de: string, en: string) => (german ? de : en);
export const show = (d: Day) => toUtc(d).toLocaleDateString(german ? "de-DE" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export interface Loaded {
  store: TaskStore;
  folder: BrainFolder;
  labels: string[];
}

export async function load(): Promise<Loaded> {
  const { folder: path } = readConfigNow();
  if (!path) throw new Error(say("Öffne einmal die App Markdown Task und wähl dort deinen Ordner.", "Open the Markdown Task app once and choose your folder there."));
  const folder = await BrainFolder.open(await openDisk(path));
  const store = new TaskStore(folder);
  await store.refresh();
  const labels = new Set([...folder.projects, ...store.tasks.flatMap((t) => t.project ?? [])]);
  return { store, folder, labels: [...labels].sort((a, b) => a.localeCompare(b)) };
}

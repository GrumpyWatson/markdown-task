import { Action, ActionPanel, Clipboard, Color, Icon, type Keyboard, List, Toast, showHUD, showToast } from "@raycast/api";
import { useEffect, useReducer, useRef, useState } from "react";
import { type Day, addDays, daysBetween, monday, stripDays } from "./shared/core/dates";
import { type Task, bucketOf, isLate, isOpen } from "./shared/core/task";
import { type Loaded, load, say, show } from "./store";

export type View = "today" | "search" | "done" | "waiting";
type Act = (title: string, job: () => Promise<unknown>) => Promise<void>;

const cmd = (key: Keyboard.KeyEquivalent): Keyboard.Shortcut => ({ modifiers: ["cmd"], key });
const fail = (title: string) => showToast({ style: Toast.Style.Failure, title });

/** The open tasks as sections with a title. */
function sectionsFor(view: View, open: Task[], today: Day): [string, Task[]][] {
  const mine = open.filter((t) => t.status !== "waiting" && !t.needsReview);
  const waiting = open.filter((t) => t.status === "waiting");
  const now = mine.filter((t) => bucketOf(t, today) === today);
  if (view === "waiting") return [[say("Warten auf", "Waiting for"), waiting]];
  if (view === "today") {
    return [
      [say("Überfällig", "Overdue"), now.filter((t) => isLate(t, today))],
      [say("Heute", "Today"), now.filter((t) => !isLate(t, today))],
      [say("Nachfassen", "Follow up"), waiting.filter((t) => t.scheduled && t.scheduled <= today)],
    ];
  }
  return [
    [say("Heute", "Today"), now],
    [say("Kommt noch", "Coming up"), mine.filter((t) => !now.includes(t))],
    [say("Warten auf", "Waiting for"), waiting],
    [say("Eingang", "Inbox"), open.filter((t) => t.needsReview && t.status !== "waiting")],
  ];
}

function accessories(t: Task, today: Day): List.Item.Accessory[] {
  const out: List.Item.Accessory[] = [];
  if (t.priority === "high") out.push({ icon: { source: Icon.ExclamationMark, tintColor: Color.Red }, tooltip: say("Wichtig", "Important") });
  if (t.steps.length) out.push({ text: `${t.steps.filter((s) => s.done).length}/${t.steps.length}` });
  if (t.waitingSince) { const n = daysBetween(t.waitingSince, today); out.push({ text: say(`seit ${n} T.`, `${n} d`) }); }
  if (t.due) out.push({ text: { value: `${say("Frist", "Due")} ${show(t.due)}`, color: t.due < today ? Color.Red : undefined } });
  else if (t.scheduled && t.scheduled > today) out.push({ text: show(t.scheduled) });
  if (t.project) out.push({ tag: t.project });
  return out;
}

function Actions({ task: t, data, act, undo }: { task: Task; data: Loaded; act: Act; undo: () => void }) {
  const { store, folder } = data;
  const { today } = store;
  const waiting = t.status === "waiting";
  const followUp = () => say(
    `Hallo${t.waitingFor ? ` ${t.waitingFor}` : ""}, ich warte noch auf „${t.title}“. Weißt du schon, bis wann das klappt?`,
    `Hi${t.waitingFor ? ` ${t.waitingFor}` : ""}, I am still waiting for “${t.title}”. Do you know when it will be ready?`);
  const days: [string, Day | undefined, Keyboard.KeyEquivalent][] = [
    [say("Auf Heute Legen", "Move to Today"), today, "1"],
    [say("Auf Den Nächsten Arbeitstag Legen", "Move to Next Working Day"), stripDays(today)[1], "2"],
    [say("Auf Nächsten Montag Legen", "Move to Next Monday"), addDays(monday(today), 7), "3"],
    [say("Auf Später Legen", "Move to Later"), undefined, "5"],
  ];
  return (
    <ActionPanel>
      <Action title={say("Erledigen", "Finish")} icon={Icon.CheckCircle} onAction={() => act(say("Erledigt", "Done"), () => store.toggleDone(t))} />
      {waiting && <Action title={say("Text Zum Nachfassen Kopieren", "Copy Follow-up Text")} icon={Icon.Clipboard} shortcut={cmd("f")} onAction={async () => { await Clipboard.copy(followUp()); await showHUD(say("Text kopiert", "Text copied")); }} />}
      <ActionPanel.Section title={say("Planen", "Plan")}>
        {days.map(([title, day, key]) => <Action key={key} title={title} icon={Icon.Calendar} shortcut={cmd(key)} onAction={() => act(title, () => store.schedule(t, day))} />)}
      </ActionPanel.Section>
      <ActionPanel.Section>
        {waiting
          ? <Action title={say("Zu Meinen Aufgaben", "Make It My Task")} icon={Icon.Person} onAction={() => act(say("Liegt unter Heute", "Now under Today"), () => store.takeBack(t, today))} />
          : <Action title={say("Warten Auf", "Waiting For")} icon={Icon.Hourglass} shortcut={cmd("w")} onAction={() => act(say("Liegt unter Warten auf", "Now under Waiting for"), () => store.wait(t))} />}
        <Action title={say("Rückgängig", "Undo")} icon={Icon.Undo} shortcut={cmd("z")} onAction={undo} />
        <Action.CopyToClipboard title={say("Dateinamen Kopieren", "Copy File Name")} content={`${folder.label.endsWith("/tasks") ? "tasks/" : ""}${t.file}`} />
        <Action title={say("Löschen", "Delete")} icon={Icon.XMarkCircle} shortcut={{ modifiers: ["ctrl"], key: "x" }} onAction={() => act(say("Liegt im Papierkorb", "Moved to the trash"), () => store.discard(t))} />
      </ActionPanel.Section>
    </ActionPanel>
  );
}

export function Tasks({ view }: { view: View }) {
  const [data, setData] = useState<Loaded>();
  const [failure, setFailure] = useState<string>();
  const [, redraw] = useReducer((n: number, _: void) => n + 1, 0);
  const busy = useRef(false);
  useEffect(() => { load().then(setData, (e: Error) => setFailure(e.message)); }, []);

  const undo = async () => {
    try {
      const label = await data?.store.undo();
      await showToast({ title: label ? say("Zurückgenommen", "Undone") : say("Nichts zum Zurücknehmen", "Nothing to undo") });
    } catch { await fail(say("Lässt sich nicht zurücknehmen", "Cannot be undone")); }
    redraw();
  };
  const act: Act = async (title, job) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await job();
      await showToast({ style: Toast.Style.Success, title, primaryAction: { title: say("Rückgängig", "Undo"), shortcut: cmd("z"), onAction: () => void undo() } });
    } catch {
      await data?.store.refresh().catch(() => undefined);
      await fail(say("Nicht geändert, die Datei ist inzwischen anders", "Not changed, the file is different now"));
    } finally {
      busy.current = false;
      redraw();
    }
  };

  const today = data?.store.today ?? "";
  const sections = sectionsFor(view, data?.store.tasks.filter(isOpen) ?? [], today).filter(([, tasks]) => tasks.length);
  const icon = (t: Task) => (t.status === "waiting" ? Icon.Hourglass : { source: Icon.Circle, tintColor: isLate(t, today) ? Color.Red : Color.SecondaryText });
  return (
    <List isLoading={!data && !failure} searchBarPlaceholder={say("Titel, Label oder Person", "Title, label or person")}>
      {failure && <List.EmptyView icon={Icon.Folder} title={say("Kein Aufgabenordner", "No task folder")} description={failure} />}
      {data && !sections.length && <List.EmptyView icon={Icon.CheckCircle} title={view === "waiting" ? say("Niemand schuldet dir etwas.", "Nobody owes you anything.") : say("Nichts offen", "Nothing open")} />}
      {data && sections.map(([title, tasks]) => (
        <List.Section key={title} title={title} subtitle={String(tasks.length)}>
          {tasks.map((t) => (
            <List.Item key={t.file} title={t.title} subtitle={t.status === "waiting" ? t.waitingFor : undefined} icon={icon(t)} accessories={accessories(t, today)}
              keywords={[t.project ?? "", t.waitingFor ?? "", ...t.notes.split(/\s+/).slice(0, 60)].filter(Boolean)}
              actions={<Actions task={t} data={data} act={act} undo={undo} />} />
          ))}
        </List.Section>
      ))}
    </List>
  );
}

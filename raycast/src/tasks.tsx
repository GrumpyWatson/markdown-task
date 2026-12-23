import { Action, ActionPanel, Clipboard, Color, Icon, Keyboard, List, Toast, showHUD, showToast } from "@raycast/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, daysBetween, monday, stripDays } from "./shared/core/dates";
import { type Task, bucketOf, isLate, isOpen } from "./shared/core/task";
import { type Loaded, load, say, show } from "./store";

export type View = "today" | "search" | "done" | "waiting";

export function Tasks({ view }: { view: View }) {
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState<string>();
  const [, redraw] = useState(0);
  const busy = useRef(false);

  useEffect(() => { load().then(setData, (e: Error) => setError(e.message)); }, []);
  const act = useCallback(async (title: string, job: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await job();
      await showToast({ style: Toast.Style.Success, title, primaryAction: { title: say("Rückgängig", "Undo"), shortcut: { modifiers: ["cmd"], key: "z" }, onAction: () => void undo() } });
    } catch {
      await data?.store.refresh().catch(() => undefined);
      await showToast({ style: Toast.Style.Failure, title: say("Nicht geändert, die Datei ist inzwischen anders", "Not changed, the file is different now") });
    } finally { busy.current = false; redraw((n) => n + 1); }
  }, [data]);
  const undo = async () => {
    try { await showToast({ title: (await data?.store.undo()) ? say("Zurückgenommen", "Undone") : say("Nichts zum Zurücknehmen", "Nothing to undo") }); } catch { await showToast({ style: Toast.Style.Failure, title: say("Lässt sich nicht zurücknehmen", "Cannot be undone") }); }
    redraw((n) => n + 1);
  };

  const store = data?.store;
  const today = store?.today ?? "";
  const open = store?.tasks.filter(isOpen) ?? [];
  const mine = open.filter((t) => t.status !== "waiting" && !t.needsReview);
  const waiting = open.filter((t) => t.status === "waiting");
  const isToday = (t: Task) => bucketOf(t, today) === today;
  const sections: [string, Task[]][] = view === "waiting" ? [[say("Warten auf", "Waiting for"), waiting]]
    : view === "today" ? [[say("Überfällig", "Overdue"), mine.filter((t) => isToday(t) && isLate(t, today))], [say("Heute", "Today"), mine.filter((t) => isToday(t) && !isLate(t, today))], [say("Nachfassen", "Follow up"), waiting.filter((t) => t.scheduled && t.scheduled <= today)]]
      : [[say("Heute", "Today"), mine.filter(isToday)], [say("Kommt noch", "Coming up"), mine.filter((t) => !isToday(t))], [say("Warten auf", "Waiting for"), waiting], [say("Eingang", "Inbox"), open.filter((t) => t.needsReview && t.status !== "waiting")]];

  const item = (t: Task) => {
    const s = store!;
    const finish = <Action key="done" title={say("Erledigen", "Finish")} icon={Icon.CheckCircle} onAction={() => act(say("Erledigt", "Done"), () => s.toggleDone(t))} />;
    const file = `${data!.folder.label.endsWith("/tasks") ? "tasks/" : ""}${t.file}`;
    const move = (title: string, day: string | undefined, key: Keyboard.KeyEquivalent) => <Action key={title} title={title} icon={Icon.Calendar} shortcut={{ modifiers: ["cmd"], key }} onAction={() => act(title, () => s.schedule(t, day))} />;
    return (
      <List.Item key={t.file} title={t.title} subtitle={t.status === "waiting" ? t.waitingFor : undefined} keywords={[t.project ?? "", t.waitingFor ?? "", ...t.notes.split(/\s+/).slice(0, 60)].filter(Boolean)}
        icon={t.status === "waiting" ? Icon.Hourglass : { source: Icon.Circle, tintColor: isLate(t, today) ? Color.Red : Color.SecondaryText }}
        accessories={[
          ...(t.priority === "high" ? [{ icon: { source: Icon.ExclamationMark, tintColor: Color.Red }, tooltip: say("Wichtig", "Important") }] : []),
          ...(t.steps.length ? [{ text: `${t.steps.filter((x) => x.done).length}/${t.steps.length}` }] : []),
          ...(t.waitingSince ? [{ text: say(`seit ${daysBetween(t.waitingSince, today)} T.`, `${daysBetween(t.waitingSince, today)} d`) }] : []),
          ...(t.due ? [{ text: { value: `${say("Frist", "Due")} ${show(t.due)}`, color: t.due < today ? Color.Red : undefined } }] : t.scheduled && t.scheduled > today ? [{ text: show(t.scheduled) }] : []),
          ...(t.project ? [{ tag: t.project }] : []),
        ]}
        actions={<ActionPanel>
          {finish}
          {t.status === "waiting" && <Action title={say("Text Zum Nachfassen Kopieren", "Copy Follow-up Text")} icon={Icon.Clipboard} shortcut={{ modifiers: ["cmd"], key: "f" }} onAction={async () => { await Clipboard.copy(say(`Hallo${t.waitingFor ? ` ${t.waitingFor}` : ""}, ich warte noch auf „${t.title}“. Weißt du schon, bis wann das klappt?`, `Hi${t.waitingFor ? ` ${t.waitingFor}` : ""}, I am still waiting for “${t.title}”. Do you know when it will be ready?`)); await showHUD(say("Text kopiert", "Text copied")); }} />}
          <ActionPanel.Section title={say("Planen", "Plan")}>
            {move(say("Auf Heute Legen", "Move to Today"), today, "1")}
            {move(say("Auf Den Nächsten Arbeitstag Legen", "Move to Next Working Day"), stripDays(today)[1], "2")}
            {move(say("Auf Nächsten Montag Legen", "Move to Next Monday"), addDays(monday(today), 7), "3")}
            {move(say("Auf Später Legen", "Move to Later"), undefined, "5")}
          </ActionPanel.Section>
          <ActionPanel.Section>
            {t.status === "waiting" ? <Action title={say("Zu Meinen Aufgaben", "Make It My Task")} icon={Icon.Person} onAction={() => act(say("Liegt unter Heute", "Now under Today"), () => s.takeBack(t, today))} /> : <Action title={say("Warten Auf", "Waiting For")} icon={Icon.Hourglass} shortcut={{ modifiers: ["cmd"], key: "w" }} onAction={() => act(say("Liegt unter Warten auf", "Now under Waiting for"), () => s.wait(t))} />}
            <Action title={say("Rückgängig", "Undo")} icon={Icon.Undo} shortcut={{ modifiers: ["cmd"], key: "z" }} onAction={undo} />
            <Action.CopyToClipboard title={say("Dateinamen Kopieren", "Copy File Name")} content={file} />
            <Action title={say("Löschen", "Delete")} icon={Icon.XMarkCircle} shortcut={{ modifiers: ["ctrl"], key: "x" }} onAction={() => act(say("Liegt im Papierkorb", "Moved to the trash"), () => s.discard(t))} />
          </ActionPanel.Section>
        </ActionPanel>} />
    );
  };
  const none = sections.every(([, l]) => !l.length);
  return (
    <List isLoading={!data && !error} searchBarPlaceholder={say("Titel, Label oder Person", "Title, label or person")}>
      {error ? <List.EmptyView icon={Icon.Folder} title={say("Kein Aufgabenordner", "No task folder")} description={error} />
        : none ? <List.EmptyView icon={Icon.CheckCircle} title={view === "waiting" ? say("Niemand schuldet dir etwas.", "Nobody owes you anything.") : say("Nichts offen", "Nothing open")} />
          : sections.map(([title, list]) => <List.Section key={title} title={title} subtitle={String(list.length)}>{list.map(item)}</List.Section>)}
    </List>
  );
}

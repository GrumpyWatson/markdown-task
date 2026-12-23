import { Action, ActionPanel, Form, type LaunchProps, Toast, getSelectedText, popToRoot, showHUD, showToast } from "@raycast/api";
import { useEffect, useRef, useState } from "react";
import { localDay } from "./shared/core/dates";
import type { Task } from "./shared/core/task";
import { fromText, newFromEntry, parseQuickEntry, tagOf } from "./shared/core/quick-entry";
import { type Loaded, load, say, show } from "./store";

export default function New(props: LaunchProps<{ arguments: { text?: string } }>) {
  const [text, setText] = useState(props.arguments.text ?? "");
  const [notes, setNotes] = useState("");
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState<string>();
  const [title, setTitle] = useState<string>();
  const busy = useRef(false);

  useEffect(() => {
    load().then(setLoaded, (e: Error) => setError(e.message));
    // Text selected in another program becomes the task, longer text its notes.
    if (!props.arguments.text) {
      getSelectedText().then((s) => {
        const from = fromText(s);
        setText((old) => old || from.title);
        if (from.notes) setNotes((old) => old || from.notes);
      }, () => undefined);
    }
  }, []);

  const today = localDay(new Date());
  const names = (of: (t: Task) => string | string[] | undefined) => [...new Set((loaded?.store.tasks ?? []).flatMap((t) => of(t) ?? []))];
  const entry = parseQuickEntry(text, loaded?.projects ?? [], today, [], names((t) => t.waitingFor), names((t) => t.areas));
  const seen = [
    entry.scheduled && `${say("Tag", "Day")}: ${show(entry.scheduled)}`,
    entry.due && `${say("Frist", "Deadline")}: ${show(entry.due)}`,
    entry.project && `Label: ${entry.project}`,
    entry.chips.some((c) => c.kind === "remind") && `${say("Erinnern", "Remind")}: ${entry.time ?? entry.chips.find((c) => c.kind === "remind")!.value}`,
    entry.recurrence && `${say("Wiederholen", "Repeat")}: ${entry.chips.find((c) => c.kind === "repeat")!.raw}`,
    entry.priority && say("Wichtig", "Important"),
    entry.waitingFor && `${say("Warten auf", "Waiting for")}: ${entry.waitingFor}`,
    entry.areas && `${say("Bereich", "Area")}: ${entry.areas.join(", ")}`,
    entry.needsReview && say("In den Eingang", "To the inbox"),
    ...entry.chips.filter((c) => c.kind === "unknown-project").map((c) => say(`Label „${c.value}“ gibt es nicht`, `There is no label “${c.value}”`)),
  ].filter(Boolean);

  const submit = async (values: { project: string; day: Date | null; due: Date | null }) => {
    if (busy.current || !loaded) return;
    if (!entry.title) { setTitle(say("Was ist zu tun?", "What is to be done?")); return; }
    busy.current = true;
    try {
      const task = newFromEntry({ ...entry, due: entry.due ?? (values.due ? localDay(values.due) : undefined), scheduled: entry.scheduled ?? (values.day ? localDay(values.day) : undefined), project: entry.project ?? (values.project || undefined) }, today);
      const { scheduled } = task;
      await loaded.store.create({ ...task, notes });
      await showHUD(`✓ ${entry.title}${scheduled && scheduled !== today ? `, ${show(scheduled)}` : ""}`);
      await popToRoot();
    } catch (e) {
      busy.current = false;
      await showToast({ style: Toast.Style.Failure, title: say("Nicht gespeichert", "Not saved"), message: (e as Error).message });
    }
  };

  return (
    <Form isLoading={!loaded && !error} actions={<ActionPanel>
      <Action.SubmitForm title={say("Aufgabe Anlegen", "Add Task")} onSubmit={submit} />
      {loaded?.projects.slice(0, 30).map((p) => <Action key={p} title={`#${p}`} onAction={() => setText((t) => `${t.replace(/\s*#\S*/, "").trimEnd()} #${tagOf(p)}`)} />)}
    </ActionPanel>}>
      {error && <Form.Description text={error} />}
      <Form.TextField id="text" title={say("Aufgabe", "Task")} placeholder={say("Angebot prüfen bis Freitag #Label !", "Review offer by Friday #label !")} value={text} error={title} onChange={(t) => { setText(t); setTitle(undefined); }} />
      <Form.Description title={say("Erkannt", "Understood")} text={seen.join("   ") || say("Einfach dazuschreiben: #Label, bis Freitag, am Montag, 01.02.2027, !, @Name, ?", "Just add: #label, by Friday, on Monday, 01.02.2027, !, @name, ?")} />
      <Form.Separator />
      <Form.Dropdown id="project" title="Label" storeValue={false}><Form.Dropdown.Item value="" title={say("Ohne Label", "No label")} />{loaded?.projects.map((p) => <Form.Dropdown.Item key={p} value={p} title={p} />)}</Form.Dropdown>
      <Form.DatePicker id="day" title={say("Tag", "Day")} type={Form.DatePicker.Type.Date} />
      <Form.DatePicker id="due" title={say("Frist", "Deadline")} type={Form.DatePicker.Type.Date} />
      <Form.TextArea id="notes" title={say("Notizen", "Notes")} value={notes} onChange={setNotes} />
    </Form>
  );
}

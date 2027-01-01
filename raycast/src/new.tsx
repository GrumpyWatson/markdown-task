import { Action, ActionPanel, Form, type LaunchProps, Toast, getSelectedText, popToRoot, showHUD, showToast } from "@raycast/api";
import { useEffect, useRef, useState } from "react";
import { localDay } from "./shared/core/dates";
import { type QuickEntry, fromText, newFromEntry, parseQuickEntry, tagOf } from "./shared/core/quick-entry";
import { type Loaded, load, say, show } from "./store";

/** What was understood, in words. */
function describe(entry: QuickEntry): string {
  const chip = (kind: string) => entry.chips.find((c) => c.kind === kind);
  const [remind, repeat, unknown] = [chip("remind"), chip("repeat"), chip("unknown-project")];
  const parts = [
    entry.scheduled && `${say("Tag", "Day")}: ${show(entry.scheduled)}`,
    entry.due && `${say("Frist", "Deadline")}: ${show(entry.due)}`,
    entry.project && `Label: ${entry.project}`,
    remind && `${say("Erinnern", "Remind")}: ${remind.value}`,
    repeat && `${say("Wiederholen", "Repeat")}: ${repeat.raw}`,
    entry.priority && say("Wichtig", "Important"),
    entry.waitingFor && `${say("Warten auf", "Waiting for")}: ${entry.waitingFor}`,
    entry.areas && `${say("Bereich", "Area")}: ${entry.areas.join(", ")}`,
    entry.needsReview && say("In den Eingang", "To the inbox"),
    unknown && say(`Label „${unknown.value}“ gibt es nicht`, `There is no label “${unknown.value}”`),
  ];
  return parts.filter(Boolean).join("   ");
}

interface Values {
  label: string;
  day: Date | null;
  due: Date | null;
}

export default function New({ arguments: given }: LaunchProps<{ arguments: { text?: string } }>) {
  const [text, setText] = useState(given.text ?? "");
  const [notes, setNotes] = useState("");
  const [loaded, setLoaded] = useState<Loaded>();
  const [failure, setFailure] = useState<string>();
  const [titleError, setTitleError] = useState<string>();
  const busy = useRef(false);

  useEffect(() => {
    load().then(setLoaded, (e: Error) => setFailure(e.message));
    if (given.text) return;
    // Text selected in another program becomes the task, longer text its notes.
    getSelectedText().then((selected) => {
      const from = fromText(selected);
      setText((typed) => typed || from.title);
      setNotes((typed) => typed || from.notes);
    }, () => undefined);
  }, []);

  const today = localDay(new Date());
  const tasks = loaded?.store.tasks ?? [];
  const people = [...new Set(tasks.flatMap((t) => t.waitingFor ?? []))];
  const areas = [...new Set(tasks.flatMap((t) => t.areas))];
  const entry = parseQuickEntry(text, loaded?.labels ?? [], today, [], people, areas);

  const submit = async ({ label, day, due }: Values) => {
    if (busy.current || !loaded) return;
    if (!entry.title) { setTitleError(say("Was ist zu tun?", "What is to be done?")); return; }
    busy.current = true;
    try {
      // What is written in the sentence counts before the fields below it.
      const task = newFromEntry({
        ...entry, notes,
        due: entry.due ?? (due ? localDay(due) : undefined),
        scheduled: entry.scheduled ?? (day ? localDay(day) : undefined),
        project: entry.project ?? (label || undefined),
      }, today);
      await loaded.store.create(task);
      await showHUD(`✓ ${task.title}${task.scheduled && task.scheduled !== today ? `, ${show(task.scheduled)}` : ""}`);
      await popToRoot();
    } catch (e) {
      busy.current = false;
      await showToast({ style: Toast.Style.Failure, title: say("Nicht gespeichert", "Not saved"), message: (e as Error).message });
    }
  };

  const actions = (
    <ActionPanel>
      <Action.SubmitForm title={say("Aufgabe Anlegen", "Add Task")} onSubmit={submit} />
      {loaded?.labels.slice(0, 30).map((l) => <Action key={l} title={`#${l}`} onAction={() => setText((t) => `${t.replace(/\s*#\S*/, "").trimEnd()} #${tagOf(l)}`)} />)}
    </ActionPanel>
  );
  return (
    <Form isLoading={!loaded && !failure} actions={actions}>
      {failure && <Form.Description text={failure} />}
      <Form.TextField id="text" title={say("Aufgabe", "Task")} placeholder={say("Angebot prüfen bis Freitag #Label !", "Review offer by Friday #label !")} value={text} error={titleError} onChange={(t) => { setText(t); setTitleError(undefined); }} />
      <Form.Description title={say("Erkannt", "Understood")} text={describe(entry) || say("Einfach dazuschreiben: #Label, bis Freitag, am Montag, 01.02.2027, !, @Name, ?", "Just add: #label, by Friday, on Monday, 2027-02-01, !, @name, ?")} />
      <Form.Separator />
      <Form.Dropdown id="label" title="Label" storeValue={false}>
        <Form.Dropdown.Item value="" title={say("Ohne Label", "No label")} />
        {loaded?.labels.map((l) => <Form.Dropdown.Item key={l} value={l} title={l} />)}
      </Form.Dropdown>
      <Form.DatePicker id="day" title={say("Tag", "Day")} type={Form.DatePicker.Type.Date} />
      <Form.DatePicker id="due" title={say("Frist", "Deadline")} type={Form.DatePicker.Type.Date} />
      <Form.TextArea id="notes" title={say("Notizen", "Notes")} value={notes} onChange={setNotes} />
    </Form>
  );
}

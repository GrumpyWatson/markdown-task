import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { type Day, addDays } from '../../core/dates';
import { type Chip, type QuickEntry, fromText, parseQuickEntry, tagOf, withDate } from '../../core/quick-entry';
import { describeRule } from '../../core/recurrence';
import { formatNear } from '../format';
import type { Lang, Texts } from '../i18n';
import { Plus } from '../icons';
import { Dot } from './basics';
import { type DateKind, DayPicker, moveCursor } from './day-picker';

export type EntryResult = Omit<QuickEntry, 'chips'>;
export interface Draft { text: string; /** longer text that came along, kept beside the line */ notes: string }
export const EMPTY: Draft = { text: '', notes: '' };

/** A slash at the end opens the calendar. It is not part of the sentence. */
const SLASH = /(?:^|\s)\/$/;
export const withoutSlash = (text: string) => (SLASH.test(text) ? text.slice(0, -1) : text);

type Hint = keyof Texts['entryHelp'];
/** What the sentence does not say yet. */
function missing(e: QuickEntry): Hint[] {
  const said: Record<Hint, unknown> = {
    project: e.project, due: e.due, scheduled: e.scheduled, remind: e.time || e.minutes, repeat: e.recurrence,
    calendar: e.due && e.scheduled, priority: e.priority, waiting: e.waitingFor, review: e.needsReview,
  };
  return (Object.keys(said) as Hint[]).filter((h) => !said[h]);
}

const plain = (name: string) => tagOf(name).replace(/-/g, '').toLowerCase();
/** The `#label` or `@name` that is being typed at the end, and what it could become. */
function completion(text: string, labels: string[], people: string[]) {
  const [, sign, typed = ''] = /(?:^|\s)([#@])([\p{L}\p{N}_-]*)$/u.exec(text) ?? [];
  if (!sign) return undefined;
  const names = sign === '@' ? people : labels;
  const start = plain(typed);
  if (names.some((n) => plain(n) === start)) return undefined;
  const rank = (n: string) => Number(!plain(n).startsWith(start));
  const offers = names.filter((n) => plain(n).includes(start)).sort((a, b) => rank(a) - rank(b)).slice(0, 6);
  return { person: sign === '@', offers, use: (name: string) => `${text.slice(0, text.length - typed.length)}${tagOf(name)} ` };
}

interface EntryProps {
  x: Texts; lang: Lang; today: Day;
  projects: string[]; people: string[]; areas: string[]; color: (label: string) => string;
  draft: Draft; setDraft: (d: Draft | ((d: Draft) => Draft)) => void;
  submit: (r: EntryResult) => void;
  inputRef: { current: HTMLInputElement | null };
  /** in the small window the help waits until something is typed */
  small?: boolean;
  /** without the examples; labels, people and the calendar still open */
  clean?: boolean;
}

/** One sentence becomes a task. The help below shows what can be written. */
export function Entry({ x, lang, today, projects, people, areas, color, draft, setDraft, submit, inputRef, small = false, clean = false }: EntryProps) {
  /** words that the user does not want to be understood */
  const [ignored, setIgnored] = useState<string[]>([]);
  /** a label that does not exist yet but is wanted */
  const [newLabel, setNewLabel] = useState<string>();
  const [focused, setFocused] = useState(false);
  const [kind, setKind] = useState<DateKind>('scheduled');
  const [cursor, setCursor] = useState<Day>(today);

  const picking = SLASH.test(draft.text);
  const text = withoutSlash(draft.text);
  const entry = parseQuickEntry(text, projects, today, ignored, people, areas);
  const tag = completion(text, [...new Set([...projects, ...areas])], people);

  const setText = (next: string) => setDraft((d) => ({ ...d, text: next }));
  const focus = () => inputRef.current?.focus();
  const put = (next: string) => { setText(next); focus(); };
  const add = (words: string) => put(`${text.trimEnd()}${text.trim() ? ' ' : ''}${words}`);

  useEffect(() => {
    if (draft.text) return;
    if (draft.notes) setDraft(EMPTY);
    setIgnored([]);
    setNewLabel(undefined);
  }, [draft.text]);
  useLayoutEffect(() => {
    if (!picking) return;
    setCursor(addDays(today, 1));
    setKind(entry.scheduled && !entry.due ? 'due' : 'scheduled');
  }, [picking]);

  const pick = (day: Day) => { setIgnored([]); put(`${withDate(text, entry, kind, day, lang)} `); };
  const send = () => {
    const wanted = entry.chips.some((c) => c.kind === 'unknown-project' && c.value === newLabel) ? newLabel : undefined;
    const title = (wanted ? entry.title.replace(`#${wanted}`, '') : entry.title).replace(/\s+/g, ' ').trim();
    if (!title) return;
    const { chips: _, ...rest } = entry;
    submit({ ...rest, ...(draft.notes && { notes: draft.notes }), title, project: entry.project ?? wanted });
  };

  /** Answers whether the key was used and must not do anything else. */
  const handle = (e: KeyboardEvent): boolean => {
    if (picking) {
      const day = moveCursor(cursor, e.key);
      if (day) { setCursor(day); return true; }
      if (e.key === 'Tab') { setKind(kind === 'due' ? 'scheduled' : 'due'); return true; }
      if (e.key === 'Escape') { setText(text); return true; }
      if (e.key === 'Enter') { if (!e.repeat) pick(cursor); return true; }
    }
    if (e.key === 'Tab' && !e.shiftKey && tag?.offers.length) { put(tag.use(tag.offers[0]!)); return true; }
    if (e.key === 'Enter') { if (!e.repeat) send(); return true; }
    if (e.key === 'Escape' && draft.text) { setText(''); return true; }
    return false;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing || !handle(e)) return;
    e.preventDefault();
    if (e.key !== 'Enter') e.stopPropagation();
  };
  const onPaste = (e: ClipboardEvent) => {
    const { title, notes } = fromText(e.clipboardData?.getData('text/plain') ?? '');
    // A single line is pasted as always, also in the middle of the text.
    if (!notes) return;
    e.preventDefault();
    setDraft((d) => ({ text: d.text.trim() ? `${d.text.trim()} ` : title, notes }));
  };

  const chipValue = (c: Chip) => {
    if (c.kind === 'repeat') return describeRule(c.value, lang) ?? c.raw;
    if (c.kind === 'due' || c.kind === 'scheduled') return formatNear(c.value, lang, today);
    return c.kind === 'priority' || c.kind === 'review' ? '' : c.value;
  };
  const chip = (c: Chip) => {
    if (c.kind === 'unknown-project') {
      const on = newLabel === c.value;
      return <button key={c.raw} class={on ? '' : 'unclear'} onClick={() => { setNewLabel(on ? undefined : c.value); focus(); }}>{on ? `${x.chips.project} ${c.value} ✕` : `${x.chips[c.kind]} ${c.value}, ${x.useProject}`}</button>;
    }
    return <button key={c.raw} aria-label={x.chipOff + c.raw} onClick={() => { setIgnored([...ignored, c.raw]); focus(); }}>{[x.chips[c.kind], chipValue(c), '✕'].filter(Boolean).join(' ')}</button>;
  };

  const offers = tag && (
    <div class="help">
      {tag.offers.map((name, i) => <button key={name} tabIndex={-1} class={i ? '' : 'first'} onClick={() => put(tag.use(name))}>{!tag.person && projects.includes(name) && <Dot small color={color(name)} />}{name}</button>)}
      <span>{tag.offers.length ? x.tabKey : tag.person ? x.newPerson : x.newTag}</span>
    </div>
  );
  const help = (
    <div class="help">
      <span>{entry.title || !text.trim() ? x.entryHelpText : x.needTitle}</span>
      {missing(entry).slice(0, small ? 6 : undefined).map((h) => {
        const [example, meaning, words] = x.entryHelp[h] as [string, string, string];
        return <button key={h} tabIndex={-1} onClick={() => add(words)}><b>{example}</b> {meaning}</button>;
      })}
      {entry.title && <span>{x.saveKey}</span>}
    </div>
  );

  return (
    <div class="entry">
      <label>
        <Plus />
        <input ref={inputRef} value={draft.text} aria-label={x.newTask} placeholder={small ? x.quickTask : clean ? x.newTaskShort : x.newTask} autocomplete="off" spellcheck={false}
          aria-controls={picking ? 'calendar' : undefined} aria-activedescendant={picking ? `day-${cursor}` : undefined}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onInput={(e) => setText(e.currentTarget.value)} onPaste={onPaste} onKeyDown={onKeyDown} />
      </label>
      {(entry.chips.length > 0 || draft.notes) && (
        <div class="chips">
          {entry.chips.map(chip)}
          {draft.notes && <button aria-label={x.dropNotes} title={x.dropNotes} onClick={() => { setDraft((d) => ({ ...d, notes: '' })); focus(); }}>{x.notesWith(draft.notes.split('\n').length)} ✕</button>}
        </div>
      )}
      {(small ? !!draft.text : focused) && (!clean || picking || !!tag) && (
        // Clicks in here must not take the focus out of the field.
        <div onMouseDown={(e) => e.preventDefault()}>
          {picking ? <DayPicker x={x} lang={lang} today={today} kind={kind} setKind={setKind} cursor={cursor} setCursor={setCursor} pick={pick} /> : offers ?? help}
        </div>
      )}
    </div>
  );
}

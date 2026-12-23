import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { type Day, addDays, daysBetween, monday, toUtc } from '../core/dates';
import { describeRule } from '../core/recurrence';
import { type QuickEntry, fromText, parseQuickEntry, tagOf, withDate } from '../core/quick-entry';
import type { Lang, Texts } from './i18n';

export type EntryResult = Omit<QuickEntry, 'chips'>;

const plain = (s: string) => tagOf(s).replace(/-/g, '').toLowerCase();
/** The first of the month `n` months away. */
const month = (day: Day, n: number): Day => { const d = toUtc(`${day.slice(0, 7)}-01`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const sameDayIn = (day: Day, n: number): Day => {
  const first = month(day, n);
  return addDays(first, Math.min(Number(day.slice(8)), daysBetween(first, month(first, 1))) - 1);
};

/** One sentence becomes a task. The help below shows what can be written, `/` opens a calendar. */
export function Entry({ x, lang, today, projects, people, areas, color, draft, setDraft, notes, setNotes, submit, inputRef, small = false }: {
  x: Texts; lang: Lang; today: Day; projects: string[]; people: string[]; areas: string[]; color: (p: string) => string; draft: string; setDraft: (s: string) => void;
  /** longer text that came along, kept beside the line */
  notes: string; setNotes: (s: string) => void;
  submit: (r: EntryResult) => void; inputRef: { current: HTMLInputElement | null }; 
  /** in the small window the help waits until something is typed */
  small?: boolean;
}) {
  const [ignore, setIgnore] = useState<string[]>([]);
  const [force, setForce] = useState<string>();
  const [focus, setFocus] = useState(false);
  const [kind, setKind] = useState<'scheduled' | 'due'>('scheduled');
  const [cursor, setCursor] = useState<Day>(today);
  const box = useRef<HTMLDivElement>(null);
  const slash = /(?:^|\s)\/$/.test(draft);
  const text = slash ? draft.slice(0, -1) : draft;
  const entry = parseQuickEntry(text, projects, today, ignore, people, areas);
  const locale = lang === 'de' ? 'de-DE' : 'en-GB';
  const fmt = (d: Day, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }) => toUtc(d).toLocaleDateString(locale, { ...o, timeZone: 'UTC' });

  useEffect(() => { if (!draft) { setNotes(''); setIgnore([]); setForce(undefined); } }, [draft]);
  useLayoutEffect(() => { if (slash) { setCursor(addDays(today, 1)); setKind(entry.scheduled && !entry.due ? 'due' : 'scheduled'); } }, [slash]);

  const put = (s: string) => { setDraft(s); inputRef.current?.focus(); };
  const tag = /(?:^|\s)([#@])([\p{L}\p{N}_-]*)$/u.exec(text);
  const person = tag?.[1] === '@';
  const typed = plain(tag?.[2] ?? '');
  const names = person ? people : [...new Set([...projects, ...areas])];
  const offers = tag ? names.filter((p) => plain(p).includes(typed)).sort((a, b) => Number(plain(b).startsWith(typed)) - Number(plain(a).startsWith(typed))).slice(0, 6) : [];
  const complete = !!tag && names.some((p) => plain(p) === typed);
  const choose = (p: string) => put(`${text.slice(0, text.length - tag![2]!.length)}${tagOf(p)} `);

  const pick = (d: Day) => {
    setIgnore([]);
    put(`${withDate(text, entry, kind, d, lang)} `);
  };
  const send = () => {
    if (slash) { pick(cursor); return; }
    const forced = force && entry.chips.some((c) => c.kind === 'unknown-project' && c.value === force) ? force : undefined;
    const title = (forced ? entry.title.replace(`#${forced}`, '') : entry.title).replace(/\s+/g, ' ').trim();
    const { chips: _, ...rest } = entry;
    if (title) submit({ ...rest, ...(notes ? { notes } : {}), title, project: entry.project ?? forced });
  };
  const keys = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (slash) {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (step) { stop(); setCursor((c) => addDays(c, step)); return; }
      if (e.key === 'PageUp' || e.key === 'PageDown') { stop(); setCursor((c) => sameDayIn(c, e.key === 'PageUp' ? -1 : 1)); return; }
      if (e.key === 'Tab') { stop(); setKind(kind === 'due' ? 'scheduled' : 'due'); return; }
      if (e.key === 'Escape') { stop(); setDraft(text); return; }
    }
    if (e.key === 'Tab' && !e.shiftKey && offers.length && !complete) { stop(); choose(offers[0]!); }
    if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); send(); }
    if (e.key === 'Escape' && draft) { stop(); setDraft(''); }
  };
  const missing = x.entryHelp.filter(([, , t]) => (t === '#' ? !entry.chips.some((c) => c.kind === 'project') : t === '!' ? !entry.priority : t === '@' ? !entry.waitingFor : t === '?' ? !entry.needsReview : /^(jeden|every)/.test(t!) ? !entry.recurrence : /^(um|at)/.test(t!) ? !entry.time && !entry.minutes : t === '/' ? !entry.due || !entry.scheduled : /^(bis|by)/.test(t!) ? !entry.due : !entry.scheduled));

  const first = `${cursor.slice(0, 7)}-01`;
  const start = monday(first);
  const weeks = Math.ceil((daysBetween(start, month(first, 1))) / 7);
  const quick: [string, Day][] = [[x.today, today], [x.tomorrow, addDays(today, 1)], [x.nextMonday, addDays(monday(today), 7)]];

  return (
    <div class="entry" ref={box}>
      <label>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M8 2v12M2 8h12" /></svg>
        <input ref={inputRef} value={draft} aria-label={x.newTask} placeholder={small ? x.quickTask : x.newTask} autocomplete="off" spellcheck={false} aria-controls={slash ? 'calendar' : undefined} aria-activedescendant={slash ? `day-${cursor}` : undefined}
          onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} onInput={(e) => setDraft(e.currentTarget.value)}
          onPaste={(e) => {
            const pasted = fromText(e.clipboardData?.getData('text/plain') ?? '');
            // A single line is pasted as always, also in the middle of the text.
            if (!pasted.notes) return;
            e.preventDefault();
            setDraft(`${draft.trim() ? `${draft.trim()} ` : ''}${draft.trim() ? '' : pasted.title}`);
            setNotes(pasted.notes);
          }} onKeyDown={keys} />
      </label>
      {(entry.chips.length > 0 || notes) && (
        <div class="chips">
          {entry.chips.map((c) => c.kind === 'unknown-project'
            ? <button key={c.raw} class={force === c.value ? '' : 'unclear'} onClick={() => { setForce(force === c.value ? undefined : c.value); inputRef.current?.focus(); }}>{force === c.value ? `${x.chips.project} ${c.value} ✕` : `${x.chips[c.kind]} ${c.value}, ${x.useProject}`}</button>
            : <button key={c.raw} aria-label={x.chipOff + c.raw} onClick={() => { setIgnore([...ignore, c.raw]); inputRef.current?.focus(); }}>{x.chips[c.kind]}{c.kind === 'repeat' ? ` ${describeRule(c.value, lang) ?? c.raw}` : c.kind === 'due' || c.kind === 'scheduled' ? ` ${fmt(c.value)}` : c.kind === 'project' || c.kind === 'waiting' || c.kind === 'area' || c.kind === 'remind' ? ` ${c.value}` : ''} ✕</button>)}
          {notes && <button aria-label={x.dropNotes} title={x.dropNotes} onClick={() => { setNotes(''); inputRef.current?.focus(); }}>{x.notesWith(notes.split('\n').length)} ✕</button>}
        </div>
      )}
      {(small ? !!draft : focus) && (
        // Clicks in here must not take the focus out of the field.
        <div onMouseDown={(e) => e.preventDefault()}>
          {slash ? (
            <div class="cal" id="calendar" role="group" aria-label={x.calendar}>
              <div class="calhead">
                <span class="seg">{(['scheduled', 'due'] as const).map((k) => <button key={k} tabIndex={-1} aria-pressed={kind === k} onClick={() => setKind(k)}>{x.chips[k]}</button>)}</span>
                <span class="calmonth"><button tabIndex={-1} aria-label={x.prevMonth} onClick={() => setCursor(sameDayIn(cursor, -1))}>‹</button><b>{fmt(first, { month: 'long', year: 'numeric' })}</b><button tabIndex={-1} aria-label={x.nextMonth} onClick={() => setCursor(sameDayIn(cursor, 1))}>›</button></span>
              </div>
              <div class="calgrid" role="grid">
                {Array.from({ length: 7 }, (_, i) => <span key={i} class="wd" aria-hidden="true">{fmt(addDays(start, i), { weekday: 'short' }).slice(0, 2)}</span>)}
                {Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i)).map((d) => (
                  <button key={d} id={`day-${d}`} role="gridcell" tabIndex={-1} aria-selected={d === cursor} aria-label={fmt(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                    class={`${d === today ? 'now ' : ''}${d.slice(0, 7) !== first.slice(0, 7) || d < today ? 'dim' : ''}`} onClick={() => pick(d)}>{Number(d.slice(8))}</button>
                ))}
              </div>
              <div class="help">{quick.map(([n, d]) => <button key={n} tabIndex={-1} onClick={() => pick(d)}>{n}</button>)}<span>{x.calKeys}</span></div>
            </div>
          ) : (
            <div class="help">
              {tag && !complete ? (offers.length
                ? <>{offers.map((p, i) => <button key={p} tabIndex={-1} class={i === 0 ? 'first' : ''} onClick={() => choose(p)}>{projects.includes(p) && !person && <span class="dot s" style={{ background: color(p) }} />}{p}</button>)}<span>{x.tabKey}</span></>
                : <span>{person ? x.newPerson : x.newTag}</span>)
                : <><span>{entry.title || !text.trim() ? x.entryHelpText : x.needTitle}</span>{missing.slice(0, small ? 6 : 10).map(([sample, what, t]) => <button key={sample} tabIndex={-1} onClick={() => put(`${text.trimEnd()}${text.trim() ? ' ' : ''}${t}`)}><b>{sample}</b> {what}</button>)}{entry.title && <span>{x.saveKey}</span>}</>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

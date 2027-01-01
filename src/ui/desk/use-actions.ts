import { useRef, useState } from 'preact/hooks';
import { UnsafeEdit } from '../../core/document';
import { Conflict, NoBacklog, StepGone, type TaskStore } from '../../core/store';
import { BadRule } from '../../core/task';
import { useAfter, useLatest } from '../hooks';
import type { Texts } from '../i18n';
import type { Skill } from '../keys';

export interface Toast { text: string; /** the key that would have been faster */ key?: string; undo?: () => void }
type Job<T> = (force: boolean) => Promise<T>;
type Message = string | (() => string);
export type Act = <T>(job: Job<T>, message: Message, skill?: Skill) => Promise<T | undefined>;

/** What went wrong, in words that say whether anything was lost. */
function explain(e: unknown, x: Texts): string {
  if (e instanceof NoBacklog || (e instanceof UnsafeEdit && e.message === 'Open')) return x.noBacklog;
  if (e instanceof UnsafeEdit) return x.unsafe;
  if (e instanceof BadRule) return x.badRule;
  return e instanceof Conflict || e instanceof StepGone ? x.gone : x.writeFail;
}

interface Options {
  store: TaskStore;
  x: Texts;
  redraw: () => void;
  /** counts the use of a skill and answers with its key, if that is worth showing */
  learned: (s: Skill) => string | undefined;
  /** lets the user decide between two versions */
  ask: (e: Conflict, force: () => void) => void;
}
/** Every change goes through `act`: it says what happened, offers to undo it, and explains what failed. */
export function useActions({ store, x, redraw, learned, ask }: Options) {
  const [toast, setToast] = useState<Toast>();
  const failures = useRef(0);
  useAfter(9000, toast, () => setToast(undefined));
  const say = (text: string, extra?: Omit<Toast, 'text'>) => setToast({ text, ...extra });

  const undo = async () => {
    const key = learned('undo');
    if (!store.canUndo) { say(x.nothingToUndo); return; }
    try {
      await store.undo();
      say(x.undone, { key, undo: store.canUndo ? undoLast : undefined });
    } catch (e) {
      // It can never be undone, so the change before it is next.
      if (e instanceof Conflict) store.dropUndo();
      await store.refresh().catch(() => undefined);
      say(e instanceof Conflict ? x.undoConflict : x.writeFail);
    }
    redraw();
  };
  const latestUndo = useLatest(undo);
  const undoLast = () => void latestUndo.current();

  const perform = async <T,>(job: Job<T>, message: Message, key: string | undefined, force: boolean): Promise<T | undefined> => {
    try {
      const before = store.lastChange;
      const result = await job(force);
      if (store.lastChange === before) say(x.nothing);
      else say(typeof message === 'string' ? message : message(), { key, undo: undoLast });
      return result;
    } catch (e) {
      failures.current++;
      await store.refresh().catch(() => undefined);
      if (e instanceof Conflict && e.field) ask(e, () => void perform(job, message, key, true));
      else say(explain(e, x));
      return undefined;
    } finally { redraw(); }
  };
  const act: Act = (job, message, skill) => perform(job, message, skill && learned(skill), false);

  return { act, undo, say, toast, dismiss: () => setToast(undefined), failures };
}

/** The same thing must not run twice, neither by a double click nor by a fast key. */
export function useOnce() {
  const running = useRef(new Set<string>()).current;
  return (id: string, job: () => Promise<unknown>): void => {
    if (running.has(id)) return;
    running.add(id);
    void job().finally(() => setTimeout(() => running.delete(id), 120));
  };
}

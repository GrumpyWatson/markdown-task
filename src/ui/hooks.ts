import { useEffect, useRef, useState } from 'preact/hooks';
import { listenTo, native } from './native';

/** Always holds the value of the last drawing, for timers and listeners that outlive it. */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** Draws again after something changed that is not kept in a state, like the store. */
export function useRedraw(): () => void {
  const [, set] = useState(0);
  return useRef(() => set((n) => n + 1)).current;
}

/** Runs a job again and again, always as it was last drawn. */
export function useEvery(ms: number, job: () => unknown, first?: number): void {
  const latest = useLatest(job);
  useEffect(() => {
    const start = first === undefined ? undefined : setTimeout(() => latest.current(), first);
    const again = setInterval(() => latest.current(), ms);
    return () => { clearTimeout(start); clearInterval(again); };
  }, [ms]);
}

/** Runs a job this long after `what` has changed, unless it changes again before. */
export function useAfter(ms: number, what: unknown, job: () => void): void {
  useEffect(() => {
    if (!what) return;
    const timer = setTimeout(job, ms);
    return () => clearTimeout(timer);
  }, [what]);
}

export function useWindow<K extends keyof WindowEventMap>(event: K, job: (e: WindowEventMap[K]) => unknown): void {
  const latest = useLatest(job);
  useEffect(() => {
    const f = (e: WindowEventMap[K]) => void latest.current(e);
    addEventListener(event, f);
    return () => removeEventListener(event, f);
  }, [event]);
}

/** An event of the shell. Never comes in the browser. */
export function useShell<T>(event: string, job: (payload: T) => unknown): void {
  const latest = useLatest(job);
  useEffect(() => (native ? listenTo<T>(event, (p) => void latest.current(p)) : undefined), [event]);
}

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const f = () => setOn(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [query]);
  return on;
}

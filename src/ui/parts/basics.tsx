import type { ComponentChildren, TargetedKeyboardEvent } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Tick } from '../icons';

export const Key = ({ children }: { children: ComponentChildren }) => <kbd class="key">{children}</kbd>;
export const Dot = ({ color, small = false }: { color: string; small?: boolean }) => <span class={small ? 'dot s' : 'dot'} style={{ background: color }} />;
export const Dots = ({ count, at }: { count: number; at: number }) => (
  <div class="dots" aria-hidden="true">{Array.from({ length: count }, (_, i) => <i key={i} class={i < at ? 'past' : i === at ? 'now' : ''} />)}</div>
);

export const CheckMark = ({ on, label, small = false, tabIndex, onClick }: { on: boolean; label: string; small?: boolean; tabIndex?: number; onClick: (e: MouseEvent) => void }) => (
  <button class={`check${small ? ' s' : ''}${on ? ' on' : ''}`} tabIndex={tabIndex} aria-label={label} onClick={onClick}><i><Tick /></i></button>
);

/** A switch with its words, and below them why one would want it. */
export const Switch = ({ on, set, label, why, disabled, children }: { on: boolean; set: (on: boolean) => void; label: ComponentChildren; why?: string; disabled?: boolean; children?: ComponentChildren }) => (
  <label class="switch">
    <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => set(e.currentTarget.checked)} />
    <span>{label}{why && <small>{why}</small>}</span>{children}
  </label>
);

interface ChoiceProps<T extends string | number> { label: ComponentChildren; value: T; options: readonly (readonly [T, string])[]; set: (v: T) => void; /** the value that needs no attention */ usual?: T }
export function Choice<T extends string | number>({ label, value, options, set, usual }: ChoiceProps<T>) {
  return (
    <label>{label}
      <select class={value === usual ? 'f usual' : 'f'} value={value} onChange={(e) => set(options[e.currentTarget.selectedIndex]![0])}>
        {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
    </label>
  );
}

/** A dialog that gives the focus back to where it was. */
export function Modal({ label, close, children }: { label: string; close: () => void; children: ComponentChildren }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.showModal();
    return () => { setTimeout(() => { if (before?.isConnected && document.activeElement === document.body) before.focus(); }, 0); };
  }, []);
  return <dialog ref={box} aria-label={label} onClose={close} onClick={(e) => { if (e.target === box.current) close(); }}>{children}</dialog>;
}

interface FieldProps {
  value: string;
  save: (v: string) => void;
  long?: boolean;
  type?: 'date' | 'datetime-local';
  placeholder?: string;
  required?: boolean;
  inputRef?: { current: HTMLInputElement | null };
}
/** Saves when it is left, always for the task and the value it was entered with. */
export function Field({ value, save, long, type, placeholder, required, inputRef }: FieldProps) {
  const field = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const entered = useRef({ value, save });
  useEffect(() => { if (field.current && document.activeElement !== field.current) field.current.value = value; }, [value]);
  const set = (el: HTMLInputElement | HTMLTextAreaElement | null) => {
    field.current = el;
    if (inputRef) inputRef.current = el as HTMLInputElement | null;
  };
  const props = {
    class: value ? 'f' : 'f blank', defaultValue: value, placeholder, required,
    onFocus: () => { entered.current = { value: field.current!.value, save }; },
    onBlur: () => {
      const el = field.current!;
      const typed = el.value.trim();
      const keep = typed === entered.current.value.trim() || el.validity.badInput || (required && !typed);
      if (keep) el.value = value; else entered.current.save(typed);
    },
  };
  if (long) return <textarea {...props} ref={set} />;
  return <input {...props} type={type as 'date'} ref={set} onKeyDown={(e: TargetedKeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && !e.isComposing) e.currentTarget.blur(); }} />;
}

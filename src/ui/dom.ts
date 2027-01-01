/** Whether someone is writing there. */
export const isField = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && !!t.closest('input:not([type=checkbox]),textarea,select');

/** For buttons that must not act twice on a double click. */
export const single = (f: () => unknown) => (e: MouseEvent) => { if (e.detail < 2) f(); };

/** Focuses something that is only drawn in a moment. */
export const focusSoon = (find: () => HTMLElement | null | undefined, ms = 30): void => { setTimeout(() => find()?.focus(), ms); };

export async function copyText(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); } catch {
    // An open dialog keeps the focus inside, so the helper goes there.
    const field = Object.assign(document.createElement('textarea'), { value: text });
    (document.querySelector('dialog[open]') ?? document.body).append(field);
    field.select();
    document.execCommand('copy');
    field.remove();
  }
}

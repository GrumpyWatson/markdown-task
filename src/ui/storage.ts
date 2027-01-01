/** The storage of the browser. It may be full or switched off, and the app then works without it. */
export function recall(key: string): string | undefined {
  try { return localStorage.getItem(key) ?? undefined; } catch { return undefined; }
}
export function remember(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* it then lasts until the window closes */ }
}
export function recallJson<T>(key: string): T | undefined {
  try { return JSON.parse(recall(key) ?? 'null') ?? undefined; } catch { return undefined; }
}

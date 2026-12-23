import type { FileInfo, TaskFolder } from '../src/core/store';

export class MemoryFolder implements TaskFolder {
  files = new Map<string, { text: string; v: number }>();
  others = new Set<string>();
  failOn?: string;
  writes: string[] = [];
  private v = 0;
  constructor(init: Record<string, string> = {}) { for (const [k, t] of Object.entries(init)) this.put(k, t); }
  put(name: string, text: string) { this.files.set(name, { text, v: ++this.v }); }
  text(name: string) { return this.files.get(name)!.text; }
  async list(): Promise<FileInfo[]> { return [...this.files].map(([name, f]) => ({ name, version: String(f.v) })); }
  async read(name: string) { const f = this.files.get(name); if (!f || f.text === 'OFFLINE') throw new Error('unreadable'); return f.text; }
  async write(name: string, text: string) { if (this.failOn === name) { this.failOn = undefined; throw new Error('disk'); } this.writes.push(name); this.put(name, text); }
  async create(name: string, text: string) { if (this.files.has(name)) throw new Error('exists'); this.put(name, text); }
  async remove(name: string) { this.files.delete(name); }
  async otherNames() { return this.others; }
}

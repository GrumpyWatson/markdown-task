// Collects the licences of everything that ends up inside the app into THIRD-PARTY.txt. Run it after changing a dependency.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const found = []; // { name, version, license, texts }
const texts = (dir) => readdirSync(dir).filter((n) => /^(licen[cs]e|copying|copyright|notice|unlicense|ofl)/i.test(n) && !/\.(js|ts|rs|json)$/i.test(n)).sort()
  .flatMap((n) => { try { return [readFileSync(join(dir, n), 'utf8').replace(/\r\n/g, '\n').trim()]; } catch { return []; } });

// What esbuild really puts into the interface and the MCP server. The Raycast commands share `src/core` and add nothing of their own.
const common = { bundle: true, write: false, metafile: true, logLevel: 'error', outdir: 'unused' };
const parts = await Promise.all([
  build({ ...common, entryPoints: ['src/ui/app.tsx'], jsx: 'automatic', jsxImportSource: 'preact' }),
  build({ ...common, entryPoints: ['src/mcp/server.ts'], platform: 'node', format: 'esm' }),
]);
const dirs = new Set(['node_modules/@fontsource-variable/instrument-sans']);
for (const part of parts) for (const file of Object.keys(part.metafile.inputs)) {
  const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file);
  if (m) dirs.add(m[1]);
}
for (const dir of dirs) {
  const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  found.push({ name: p.name, version: p.version, license: p.license, texts: texts(dir) });
}

// The Rust crates of both systems, without those that only help building.
const cargo = (...args) => execFileSync('cargo', args, { cwd: 'src-tauri', encoding: 'utf8', maxBuffer: 1 << 28 });
const seen = new Set();
for (const target of ['aarch64-apple-darwin', 'x86_64-pc-windows-msvc']) {
  cargo('fetch', '--target', target);
  const all = new Map(JSON.parse(cargo('metadata', '--format-version', '1', '--filter-platform', target)).packages.map((p) => [`${p.name} v${p.version}`, p]));
  for (const line of cargo('tree', '--target', target, '-e', 'normal,no-proc-macro', '--prefix', 'none', '-f', '{p}').split('\n')) {
    const id = /^\S+ v\S+/.exec(line)?.[0];
    const p = id && all.get(id);
    if (!p || seen.has(id) || !p.source) continue;
    seen.add(id);
    found.push({ name: p.name, version: p.version, license: p.license ?? 'see text', texts: texts(dirname(p.manifest_path)), authors: p.authors, url: p.repository });
  }
}
found.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

// The same text is printed once, with everything it belongs to.
const byText = new Map();
for (const f of found) for (const t of f.texts) byText.set(t, [...(byText.get(t) ?? []), `${f.name} ${f.version}`]);
const none = found.filter((f) => !f.texts.length);
const line = '='.repeat(78);
writeFileSync('THIRD-PARTY.txt', [
  'Markdown Task contains the following software and the font Instrument Sans.', '',
  ...found.map((f) => `${f.name} ${f.version}: ${f.license}`), '',
  ...(none.length ? ['These come without a licence file of their own; the licence is the one named above:', '', ...none.map((f) => `${f.name} ${f.version}${f.url ? `, ${f.url}` : ''}`), ''] : []),
  ...[...byText].flatMap(([t, names]) => [line, ...names, line, '', t, '']),
].join('\n'));
console.log(`${found.length} parts, ${byText.size} texts, ${none.length} without a file`);
for (const f of found) if (!f.license || /GPL|UNLICENSED/i.test(f.license)) console.log('look at:', f.name, f.license);

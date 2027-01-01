// Writes the licences of everything inside the app into THIRD-PARTY.txt. Run it after changing a dependency.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';

const FONT = '@fontsource-variable/instrument-sans';
const TARGETS = ['aarch64-apple-darwin', 'x86_64-pc-windows-msvc'];
const isLicence = (name) => /^(licen[cs]e|copying|copyright|notice|unlicense|ofl)/i.test(name) && !/\.(js|ts|rs|json)$/i.test(name);
const textsIn = (dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && isLicence(e.name))
  .map((e) => readFileSync(join(dir, e.name), 'utf8').replaceAll('\r\n', '\n').trim()).sort();

/** What esbuild really puts into the interface and the MCP server. The Raycast commands add nothing of their own. */
async function packages() {
  const common = { bundle: true, write: false, metafile: true, logLevel: 'error', outdir: 'unused' };
  const results = await Promise.all([
    build({ ...common, entryPoints: ['src/ui/main.tsx'], jsx: 'automatic', jsxImportSource: 'preact', format: 'esm' }),
    build({ ...common, entryPoints: ['src/mcp/server.ts'], platform: 'node', format: 'esm' }),
  ]);
  const files = results.flatMap((r) => Object.keys(r.metafile.inputs));
  const dirs = new Set([`node_modules/${FONT}`, ...files.flatMap((f) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(f) ?? [])]);
  return [...dirs].map((dir) => {
    const { name, version, license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return { name, version, license, texts: textsIn(dir) };
  });
}

/** The Rust crates of both systems, without those that only help to build. */
function crates() {
  const cargo = (...args) => execFileSync('cargo', args, { cwd: 'src-tauri', encoding: 'utf8', maxBuffer: 1 << 28 });
  const found = new Map();
  for (const target of TARGETS) {
    const known = new Map(JSON.parse(cargo('metadata', '--format-version', '1', '--filter-platform', target)).packages.map((p) => [`${p.name} v${p.version}`, p]));
    const tree = cargo('tree', '--target', target, '-e', 'normal,no-proc-macro', '--prefix', 'none', '-f', '{p}');
    for (const [id] of tree.matchAll(/^\S+ v[^\s]+/gm)) {
      const p = known.get(id);
      if (p?.source) found.set(id, { name: p.name, version: p.version, license: p.license ?? 'see text', texts: textsIn(dirname(p.manifest_path)), url: p.repository });
    }
  }
  return [...found.values()];
}

const all = [...await packages(), ...crates()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const label = (p) => `${p.name} ${p.version}`;
// The same text is printed once, with everything it belongs to.
const owners = new Map();
for (const p of all) for (const text of p.texts) owners.set(text, [...(owners.get(text) ?? []), label(p)]);
const silent = all.filter((p) => !p.texts.length);
const line = '='.repeat(78);
writeFileSync('THIRD-PARTY.txt', [
  'Markdown Task contains the following software and the font Instrument Sans.', '',
  ...all.map((p) => `${label(p)}: ${p.license}`), '',
  ...(silent.length ? ['These come without a licence file of their own. The licence is the one named above:', '', ...silent.map((p) => [label(p), p.url].filter(Boolean).join(', ')), ''] : []),
  ...[...owners].flatMap(([text, names]) => [line, ...names, line, '', text, '']),
].join('\n'));
console.log(`${all.length} parts, ${owners.size} texts, ${silent.length} without a file`);
for (const p of all) if (!p.license || /GPL|UNLICENSED/i.test(p.license)) console.log('look at:', p.name, p.license);

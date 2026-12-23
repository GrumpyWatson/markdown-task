// Builds and runs check-brain.ts, which needs the core of the app.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { build } from 'esbuild';
const folder = process.argv[2];
if (!folder || !existsSync(folder)) { console.error('Usage: npm run check:brain -- "<folder>"'); process.exit(1); }
const outfile = new URL('../dist/check-brain.mjs', import.meta.url).pathname;
await build({ entryPoints: [new URL('check-brain.ts', import.meta.url).pathname], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'warning', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
process.exit(spawnSync(process.execPath, [outfile, folder], { stdio: 'inherit' }).status ?? 1);

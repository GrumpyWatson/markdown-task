// Builds the Raycast extension into dist/raycast, ready to be copied into Raycast.
// With --core it only copies the shared code: Raycast needs everything inside its own folder.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const shared = at('raycast/src/shared');
const out = at('dist/raycast');

rmSync(shared, { recursive: true, force: true });
for (const part of ['core', 'node']) cpSync(at(`src/${part}`), `${shared}/${part}`, { recursive: true });

if (!process.argv.includes('--core')) {
  rmSync(out, { recursive: true, force: true });
  execFileSync(process.execPath, [at('raycast/node_modules/@raycast/api/bin/run.js'), 'build', '-e', 'dist', '-o', out], { cwd: at('raycast'), stdio: 'inherit' });
  // Source maps hold the folder names of the computer that built them.
  for (const file of readdirSync(out, { recursive: true })) if (file.endsWith('.map')) rmSync(`${out}/${file}`);
  if (!existsSync(`${out}/package.json`)) throw new Error('the extension was not built');
}

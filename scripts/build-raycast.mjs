// Builds the Raycast extension into dist/raycast, ready to be copied into Raycast.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
rmSync(at('dist/raycast'), { recursive: true, force: true });
execFileSync(process.execPath, [at('raycast/node_modules/@raycast/api/bin/run.js'), 'build', '-e', 'dist', '-o', at('dist/raycast')], { cwd: at('raycast'), stdio: 'inherit' });
// Source maps contain the folders of the computer that built them.
for (const f of readdirSync(at('dist/raycast'), { recursive: true })) if (f.endsWith('.map')) rmSync(at(`dist/raycast/${f}`));
if (!existsSync(at('dist/raycast/package.json'))) throw new Error('the extension was not built');

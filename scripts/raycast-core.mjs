// Raycast needs everything inside its own folder, so the shared core is copied in.
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
rmSync(at('raycast/src/shared'), { recursive: true, force: true });
for (const d of ['core', 'node']) cpSync(at(`src/${d}`), at(`raycast/src/shared/${d}`), { recursive: true });

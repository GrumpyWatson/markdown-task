// Builds the interface twice, for the desktop app (dist/app) and as one HTML file for the browser,
// and the MCP server as a single file.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const FONT = { family: 'Instrument Sans Variable', weight: '400 700', file: 'node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2' };

const bundle = async (options) => {
  const { outputFiles } = await build({ bundle: true, minify: true, write: false, legalComments: 'none', logOverride: { 'import-is-undefined': 'silent' }, ...options });
  return outputFiles[0].text;
};
const face = (src) => `@font-face{font-family:'${FONT.family}';font-weight:${FONT.weight};src:url(${src}) format('woff2')}\n`;
const page = (head, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${head}<title>Markdown Task</title></head><body><div id="app"></div>${body}</body></html>`;

const js = await bundle({ entryPoints: ['src/ui/main.tsx'], format: 'iife', target: ['chrome120', 'safari16.4'], jsx: 'automatic', jsxImportSource: 'preact' });
const css = await bundle({ entryPoints: ['src/ui/style.css'], target: ['chrome120', 'safari16.4'] });
const font = readFileSync(FONT.file);

mkdirSync('dist/app', { recursive: true });
writeFileSync('dist/app/font.woff2', font);
writeFileSync('dist/app/app.js', js);
writeFileSync('dist/app/app.css', face('font.woff2') + css);
writeFileSync('dist/app/index.html', page('<link rel="stylesheet" href="app.css">', '<script src="app.js"></script>'));

// One file without any access to the network.
const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; connect-src 'none'";
writeFileSync('dist/Markdown Task Test.html', page(
  `<meta http-equiv="Content-Security-Policy" content="${policy}"><style>${face(`data:font/woff2;base64,${font.toString('base64')}`)}${css}</style>`,
  `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`));

const require = "import{createRequire}from'node:module';const require=createRequire(import.meta.url);";
writeFileSync('dist/mcp-server.mjs', await bundle({ entryPoints: ['src/mcp/server.ts'], platform: 'node', format: 'esm', target: 'node20', banner: { js: require } }));

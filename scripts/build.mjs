// Builds the interface twice, for the desktop app (dist/app) and as one HTML file for the browser,
// plus the MCP server as a single file.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const common = { bundle: true, minify: true, write: false, legalComments: 'none', logOverride: { 'import-is-undefined': 'silent' } };
const ui = await build({ ...common, entryPoints: ['src/ui/app.tsx'], format: 'iife', target: ['chrome120', 'safari16.4'], jsx: 'automatic', jsxImportSource: 'preact' });
const js = ui.outputFiles[0].text;
const css = readFileSync('src/ui/style.css', 'utf8');
const fontFile = 'node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2';
const face = (src) => `@font-face{font-family:'Instrument Sans Variable';font-weight:400 700;src:url(${src}) format('woff2')}\n`;
const page = (head, body) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${head}<title>Markdown Task</title></head><body><div id="app"></div>${body}</body></html>`;

mkdirSync('dist/app', { recursive: true });
copyFileSync(fontFile, 'dist/app/font.woff2');
writeFileSync('dist/app/app.js', js);
writeFileSync('dist/app/app.css', face('font.woff2') + css);
writeFileSync('dist/app/index.html', page('<link rel="stylesheet" href="app.css">', '<script src="app.js"></script>'));
writeFileSync('dist/Markdown Task Test.html', page(
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; connect-src 'none'"><style>${face(`data:font/woff2;base64,${readFileSync(fontFile).toString('base64')}`)}${css}</style>`,
  `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`));

const mcp = await build({ ...common, entryPoints: ['src/mcp/server.ts'], platform: 'node', format: 'esm', target: 'node20', banner: { js: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);" } });
writeFileSync('dist/mcp-server.mjs', mcp.outputFiles[0].text);

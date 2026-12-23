import { motion } from './motion';

const PALETTE = ['#3d7bff', '#a259e6', '#e08a1e', '#1f9d6b', '#d6457a', '#0f9bb8', '#8a7a2a', '#7a6cf0'];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h: string) => {
  const [r, g, b] = rgb(h).map((c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
const mix = (a: string, b: string, t: number) => { const [x, y] = [rgb(a), rgb(b)]; return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('')}`; };

/** Moves a chosen colour towards the text colour until it is readable on the background. */
export function readable(color: string, bg: string, min: number): string {
  const to = lum(bg) > 0.4 ? '#000000' : '#ffffff';
  let c = color;
  for (let i = 1; contrast(c, bg) < min && i <= 20; i++) c = mix(color, to, i / 20);
  return c;
}
export function accentVars(accent: string, dark: boolean): Record<string, string> {
  const bg = dark ? '#191b1f' : '#ffffff';
  const a = readable(accent, bg, 4.5);
  const soft = mix(bg, a, dark ? 0.16 : 0.08);
  return { '--accent': a, '--accent-ink': contrast(a, '#ffffff') >= 4.5 ? '#ffffff' : '#101216', '--sel': soft, '--tip': soft };
}
export const defaultAccent = (dark: boolean) => (dark ? '#8ab6ff' : '#2251dc');
export function projectColor(name: string | undefined, chosen: Record<string, string>, all: string[], dark: boolean) {
  if (!name) return dark ? '#7e8691' : '#8d95a3';
  const c = chosen[name] ?? PALETTE[Math.max(0, all.indexOf(name)) % PALETTE.length]!;
  return readable(c, dark ? '#191b1f' : '#ffffff', 3);
}
export const rawProjectColor = (name: string, chosen: Record<string, string>, all: string[]) => chosen[name] ?? PALETTE[Math.max(0, all.indexOf(name)) % PALETTE.length]!;

/** Sets the colours, the language and whether things may move, for the whole window. */
export function applyLook(s: { accent?: string; lang: string; animations: boolean }, dark: boolean) {
  const el = document.documentElement;
  el.toggleAttribute('data-dark', dark);
  el.lang = s.lang;
  motion.on = s.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.toggleAttribute('data-still', !motion.on);
  for (const [k, v] of Object.entries(accentVars(s.accent ?? defaultAccent(dark), dark))) el.style.setProperty(k, v);
}

import { motion } from './motion';

type Rgb = [number, number, number];
const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = parse(hex).map((c) => linear(c / 255)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Contrast of two colours as WCAG defines it, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function mix(a: string, b: string, share: number): string {
  const to = parse(b);
  return `#${parse(a).map((v, i) => Math.round(v + (to[i]! - v) * share).toString(16).padStart(2, '0')).join('')}`;
}
/** Moves a chosen colour towards black or white until it can be read on the background. */
export function readable(color: string, background: string, min: number): string {
  const end = luminance(background) > 0.4 ? '#000000' : '#ffffff';
  for (let i = 0; i < 20; i++) {
    const c = mix(color, end, i / 20);
    if (contrast(c, background) >= min) return c;
  }
  return end;
}

const background = (dark: boolean) => (dark ? '#09090b' : '#ffffff');
/** Labels also stand on cards, which are a little lighter in the dark. */
const card = (dark: boolean) => (dark ? '#18181b' : '#ffffff');
export const defaultAccent = (dark: boolean) => (dark ? '#fafafa' : '#18181b');
function accentColors(chosen: string, dark: boolean): Record<string, string> {
  const accent = readable(chosen, background(dark), 4.5);
  return {
    '--accent': accent,
    '--accent-ink': contrast(accent, '#ffffff') >= 4.5 ? '#ffffff' : '#18181b',
    '--soft': mix(background(dark), accent, dark ? 0.1 : 0.06),
  };
}

const PALETTE = ['#3d7bff', '#a259e6', '#e08a1e', '#1f9d6b', '#d6457a', '#0f9bb8', '#8a7a2a', '#7a6cf0'];
type Colors = Record<string, string>;
/** The colour of a label as chosen, or by its place among all labels. */
export const labelColor = (name: string, chosen: Colors, all: string[]): string =>
  chosen[name] ?? PALETTE[Math.max(0, all.indexOf(name)) % PALETTE.length]!;
/** A colour for one more label, if possible one that no other label has. */
export const freshColor = (chosen: Colors, all: string[]): string => {
  const used = all.map((name) => labelColor(name, chosen, all));
  return PALETTE.find((c) => !used.includes(c)) ?? PALETTE[all.length % PALETTE.length]!;
};
/** The colour of a label, but readable on the background of the app. */
export const shownColor = (name: string | undefined, chosen: Colors, all: string[], dark: boolean): string =>
  (name ? readable(labelColor(name, chosen, all), card(dark), 3) : dark ? '#71717a' : '#a1a1aa');

export const prefersDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
export const isDark = (look: string, system = prefersDark()) => look === 'dark' || (look === 'system' && system);

/** Sets the colours, the language and whether things may move, for the whole window. */
export function applyLook(s: { accent?: string; lang: string; animations: boolean; clean: boolean }, dark: boolean): void {
  const root = document.documentElement;
  root.lang = s.lang;
  root.toggleAttribute('data-dark', dark);
  root.toggleAttribute('data-clean', s.clean);
  motion.on = s.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.toggleAttribute('data-still', !motion.on);
  for (const [name, color] of Object.entries(accentColors(s.accent ?? defaultAccent(dark), dark))) root.style.setProperty(name, color);
}

import { type Texts, de } from './de';
import { en } from './en';

export type Lang = 'de' | 'en';
export type { Texts };
export const texts: Record<Lang, Texts> = { de, en };

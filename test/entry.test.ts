import { describe, expect, it } from 'vitest';
import { fromText, newFromEntry, parseQuickEntry, withDate } from '../src/core/quick-entry';
import { commonRules, describeRule, plainRule } from '../src/core/recurrence';
import { findLinks } from '../src/core/links';
import { NOW, TODAY } from './helpers';

const PROJECTS = ['Kundenportal', 'R&D Lab', 'Management'];
const read = (text: string, ignore: string[] = []) => parseQuickEntry(text, PROJECTS, TODAY, ignore, ['Kim Berg'], ['Einkaufen']);
const parts = (text: string) => { const { chips, ...rest } = read(text); return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)); };

describe('a sentence becomes a task', () => {
  it.each<[string, Record<string, unknown>]>([
    ['Protokoll schicken morgen #kunden !', { title: 'Protokoll schicken', scheduled: '2026-12-23', project: 'Kundenportal', priority: 'high' }],
    ['Send the offer tomorrow', { title: 'Send the offer', scheduled: '2026-12-23' }],
    ['Bericht bis Freitag', { title: 'Bericht', due: '2026-12-25' }],
    ['Report by friday', { title: 'Report', due: '2026-12-25' }],
    ['Messe 01.02.2027', { title: 'Messe', scheduled: '2027-02-01' }],
    ['Anruf am 24.12.', { title: 'Anruf', scheduled: '2026-12-24' }],
    ['Test #r-d-lab', { title: 'Test', project: 'R&D Lab' }],
  ])('%s', (text, want) => expect(parts(text)).toMatchObject(want));

  it('waits for people and repeats', () => {
    expect(parts('Zahlen @Kim-Berg')).toMatchObject({ title: 'Zahlen', waitingFor: 'Kim Berg' });
    expect(parts('Bericht jeden Freitag')).toMatchObject({ title: 'Bericht', recurrence: expect.stringContaining('BYDAY=FR') });
    expect(parts('Water the plants every 2 weeks').recurrence).toContain('INTERVAL=2');
  });
  it('reminds at a time', () => {
    expect(newFromEntry(read('Anruf um 15 Uhr'), TODAY, NOW).remindAt).toBe(`${TODAY}T15:00`);
    expect(newFromEntry(read('Call at 5pm tomorrow'), TODAY, NOW).remindAt).toBe('2026-12-23T17:00');
    expect(newFromEntry(read('Tee in 20 Minuten'), TODAY, NOW).remindAt).toBe(`${TODAY}T14:20`);
  });
  it('does not guess', () => {
    for (const text of ['Morgenrunde planen', 'Version 1.2.3 testen', 'Raum 12 buchen', '31.02.2027', 'Plan für morgen', 'Bericht morgen bis Freitag']) {
      const r = read(text);
      expect(r.title, text).toBe(text);
      expect(r.chips, text).toEqual([]);
    }
  });
  it('leaves words alone that the user has switched off', () => {
    const [chip] = read('Plan morgen').chips;
    expect(chip).toMatchObject({ kind: 'scheduled', value: '2026-12-23' });
    expect(read('Plan morgen', [chip!.raw])).toEqual({ title: 'Plan morgen', chips: [] });
  });
  it('replaces only the date that was picked in the calendar', () => {
    const text = 'Bericht morgen #kunden';
    expect(parts(withDate(text, read(text), 'scheduled', '2026-12-28', 'de'))).toMatchObject({ title: 'Bericht', scheduled: '2026-12-28', project: 'Kundenportal' });
    const both = parts(withDate(text, read(text), 'due', '2026-12-28', 'de'));
    expect(both).toMatchObject({ title: 'Bericht', scheduled: '2026-12-23', due: '2026-12-28' });
  });
});

describe('rules in words', () => {
  it('say what they do in both languages', () => {
    for (const rule of commonRules(TODAY)) for (const lang of ['de', 'en'] as const) expect(describeRule(rule, lang), rule).toBeTruthy();
    expect(describeRule('FREQ=YEARLY;BYSETPOS=3;BYDAY=MO', 'en')).toBeUndefined();
  });
  it('are compared without their start', () => expect(plainRule('DTSTART:20261222T000000Z\nRRULE:FREQ=WEEKLY;BYDAY=TU')).toBe('FREQ=WEEKLY;BYDAY=TU'));
});

describe('text from other programs', () => {
  it('has its first line as the title and keeps the whole text as notes', () => {
    expect(fromText('  Ask Kim\n\nabout the offer ')).toEqual({ title: 'Ask Kim', notes: 'Ask Kim\n\nabout the offer' });
    expect(fromText('One line')).toEqual({ title: 'One line', notes: '' });
  });
  it('shows only links that are safe to open', () => {
    const text = 'https://example.org/a. [Board](https://example.org/b) file:///etc/passwd javascript:alert(1)';
    expect(findLinks(text).map((l) => l.url).sort()).toEqual(['https://example.org/a', 'https://example.org/b']);
  });
});

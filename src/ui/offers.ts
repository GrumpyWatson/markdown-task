import { useEffect, useState } from 'preact/hooks';
import type { Day } from '../core/dates';
import { app, native } from './native';
import type { Settings } from './settings';

/** Functions that are off at first and easy to miss. The setup guide shows the same ones. */
export const OFFERS = ['calendar', 'raycast', 'daily', 'login'] as const;
export type Offer = (typeof OFFERS)[number];

const useful = async (o: Offer, s: Settings): Promise<boolean> => {
  if (o === 'calendar') return !s.calendar && ['ask', 'granted'].includes(await app.calendarAccess());
  if (o === 'raycast') return (await app.raycast()) === 'ready';
  if (o === 'daily') return !s.remindAt;
  return !(await app.preferences()).autostart;
};

const KEY = 'markdown-task-offer';

/** At most one a day, and none again that was answered. */
export function useOffer(on: boolean, today: Day, settings: Settings): [Offer | undefined, () => void] {
  const [offer, setOffer] = useState<Offer>();
  useEffect(() => {
    if (!on || !native) { setOffer(undefined); return; }
    let gone = false;
    void (async () => {
      if (localStorage.getItem(KEY) === today) return;
      for (const o of OFFERS) {
        if (settings.offered.includes(o) || !(await useful(o, settings).catch(() => false))) continue;
        if (!gone) setOffer(o);
        return;
      }
    })();
    return () => { gone = true; };
  }, [on, today]);
  return [offer, () => { try { localStorage.setItem(KEY, today); } catch { /* then the next one may come today */ } setOffer(undefined); }];
}

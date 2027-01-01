import { useEffect, useState } from 'preact/hooks';
import type { Day } from '../../core/dates';
import { native, shell } from '../native';
import type { Settings } from '../settings';
import { recall, remember } from '../storage';

/** Functions that are off at first and easy to miss. The setup shows the same ones. */
export const OFFERS = ['calendar', 'raycast', 'daily', 'login'] as const;
export type Offer = (typeof OFFERS)[number];

/** Whether an offer would change anything. */
const USEFUL: Record<Offer, (s: Settings) => Promise<boolean>> = {
  calendar: async (s) => !s.calendar && ['ask', 'granted'].includes(await shell.calendarAccess()),
  raycast: async () => (await shell.raycast()) === 'ready',
  daily: async (s) => !s.remindAt,
  login: async () => !(await shell.preferences()).autostart,
};
export const ACCEPT: Record<Offer, () => Promise<Partial<Settings>>> = {
  calendar: async () => { await shell.askForCalendar(); return { calendar: true }; },
  raycast: async () => { await shell.installRaycast(); return {}; },
  daily: async () => ({ remindAt: '09:00' }),
  login: async () => { await shell.setAutostart(true); return {}; },
};

const KEY = 'markdown-task-offer';
/** At most one a day, and none again that was answered. */
export function useOffer(on: boolean, today: Day, settings: Settings): [Offer | undefined, close: () => void] {
  const [offer, setOffer] = useState<Offer>();
  useEffect(() => {
    if (!on || !native) { setOffer(undefined); return; }
    let gone = false;
    const find = async () => {
      if (recall(KEY) === today) return;
      for (const o of OFFERS) {
        if (settings.offered.includes(o) || !(await USEFUL[o](settings).catch(() => false))) continue;
        if (!gone) setOffer(o);
        return;
      }
    };
    void find();
    return () => { gone = true; };
  }, [on, today]);
  return [offer, () => { remember(KEY, today); setOffer(undefined); }];
}

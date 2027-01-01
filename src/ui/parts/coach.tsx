import { useEffect } from 'preact/hooks';
import type { Texts } from '../i18n';
import { type KeyMap, type Skill, skillKey } from '../keys';
import { Dots, Key } from './basics';

export const LESSON = ['done', 'undo', 'day', 'new', 'steps', 'commands'] as const satisfies readonly Skill[];

/** A round of practice: every card waits until the thing has really been done. */
export function Coach({ x, own, step, stop }: { x: Texts; own: KeyMap; step: number; stop: () => void }) {
  const skill = LESSON[step];
  // The stylesheet points at what the card talks about.
  useEffect(() => {
    if (!skill) return;
    document.documentElement.dataset.coach = skill;
    return () => { delete document.documentElement.dataset.coach; };
  }, [skill]);
  const key = skill && (skillKey(own, skill) || skillKey({}, skill));
  return (
    <section class="coach" aria-live="polite" aria-label={x.practice}>
      <Dots count={LESSON.length} at={step} />
      <div class="card" key={step}>
        <h2>{key && <Key>{key}</Key>}{skill ? x.lesson[skill][0] : x.lessonDone}</h2>
        <p>{skill ? x.lesson[skill][1]!.replace('{key}', key!) : x.lessonDoneText}</p>
      </div>
      <button class={skill ? 'link' : 'btn main'} onClick={stop}>{skill ? x.skip : x.start}</button>
    </section>
  );
}

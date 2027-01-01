import { Icon } from '../icons';
import { useDesk } from './desk';

type Side = 'left' | 'right';

function useFold(side: Side) {
  const d = useDesk();
  const left = side === 'left';
  const key = d.settings.clean ? '' : d.key(left ? 'sideLeft' : 'sideRight');
  return { d, icon: left ? 'sidebar' as const : 'details' as const, toggle: left ? d.toggleSidebar : d.panel.toggle, hint: (name: string) => (key ? `${name} (${key})` : name) };
}

/** A quiet sign in a corner of a column that folds it in. */
export function FoldIn({ side }: { side: Side }) {
  const { d, icon, toggle, hint } = useFold(side);
  const name = d.x.foldIn[side];
  return <button class="foldin" aria-expanded={true} aria-label={name} title={hint(name)} onClick={toggle}><Icon name={icon} size={14} /></button>;
}

/** What is left of a folded column. All of it can be clicked. */
export function Rail({ side }: { side: Side }) {
  const { d, icon, toggle, hint } = useFold(side);
  // What the folded sidebar would warn about must not go unseen.
  const alarm = side === 'left' && (d.offline || d.store.problems.length > 0);
  const name = alarm ? `${d.x.foldOut[side]}, ${d.x.needsYou}` : d.x.foldOut[side];
  return <button class={`rail at-${side}`} aria-expanded={false} aria-label={name} title={hint(name)} onClick={toggle}><span><Icon name={icon} size={14} />{alarm && <i />}</span></button>;
}

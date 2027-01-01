import { useRef, useState } from 'preact/hooks';
import type { Task } from '../../core/task';

/** What is being dragged: a task, or one of its steps. */
export interface Held { task: Task; step?: number }
const REST = 600;

/** Whether the pointer is in the lower half of the element it is over. */
export const lowerHalf = (e: DragEvent): boolean => {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return e.clientY > box.top + box.height / 2;
};

export function useDrag() {
  const held = useRef<Held | undefined>(undefined);
  /** the place the pointer is over, by a name the place chose */
  const [over, setOver] = useState<string>();
  const [dragged, setDragged] = useState<string>();
  const resting = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | undefined>(undefined);

  const stopResting = () => { clearTimeout(resting.current?.timer); resting.current = undefined; };
  const end = () => { held.current = undefined; setOver(undefined); setDragged(undefined); stopResting(); };
  const accept = (e: DragEvent): boolean => {
    if (!held.current) return false;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    return true;
  };
  const drop = (e: DragEvent, use: (h: Held) => unknown) => {
    e.preventDefault();
    e.stopPropagation();
    const h = held.current;
    end();
    if (h) use(h);
  };
  return {
    over, dragged, held, accept, drop,
    hover: (place: string) => { if (over !== place) setOver(place); },
    /** Makes an element draggable. */
    source: (h: Held) => ({
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.stopPropagation();
        held.current = h;
        // Changing the element right away would also change the picture that is dragged along.
        if (h.step === undefined) setTimeout(() => setDragged(h.task.file), 0);
        if (!e.dataTransfer) return;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', h.step === undefined ? h.task.title : h.task.steps[h.step]!.text);
      },
      onDragEnd: end,
    }),
    /** Makes an element a place to drop things on. */
    zone: (place: string, use: (h: Held) => unknown) => ({
      // WebKit decides already on entering whether something may be dropped here.
      onDragEnter: (e: DragEvent) => { accept(e); },
      onDragOver: (e: DragEvent) => { if (accept(e) && over !== place) setOver(place); },
      onDrop: (e: DragEvent) => drop(e, use),
    }),
    /** Runs a job when something is held over the same thing for a moment. */
    rest: (id: string, job: () => void) => {
      if (resting.current?.id === id) return;
      stopResting();
      resting.current = { id, timer: setTimeout(() => { if (held.current) job(); }, REST) };
    },
  };
}
export type Drag = ReturnType<typeof useDrag>;

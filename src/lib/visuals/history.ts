/** Small immutable undo/redo stack with a hard cap, used by the diagram editor. */
export type History<T> = { past: T[]; present: T; future: T[] };

export const HISTORY_CAP = 50;

export const createHistory = <T,>(present: T): History<T> => ({ past: [], present, future: [] });

/** Records `next` as the new present. No-op when it is reference-equal or serialises identically. */
export function commit<T>(history: History<T>, next: T, cap = HISTORY_CAP): History<T> {
  if (next === history.present || JSON.stringify(next) === JSON.stringify(history.present)) return history;
  return { past: [...history.past, history.present].slice(-cap), present: next, future: [] };
}

export function undo<T>(history: History<T>): History<T> {
  if (!history.past.length) return history;
  const previous = history.past[history.past.length - 1];
  return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] };
}

export function redo<T>(history: History<T>): History<T> {
  if (!history.future.length) return history;
  const [next, ...rest] = history.future;
  return { past: [...history.past, history.present], present: next, future: rest };
}

export const canUndo = <T,>(history: History<T>) => history.past.length > 0;
export const canRedo = <T,>(history: History<T>) => history.future.length > 0;

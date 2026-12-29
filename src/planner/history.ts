import type { SceneObject } from '../types';

/** Ctrl+Z of the planner. A step keeps only what it changed, so taking it back leaves alone what others did in the room since */
interface Change { id: string; before: SceneObject | null; after: SceneObject | null }
interface Step { changes: Change[]; at: number; what: string }

const MAX_STEPS = 100;
/** A drag or a slider commits many times a second: one step (ms) */
const JOIN_MS = 700;
/** They live on during the game and have their own rules for which one is newer */
const NOT_OURS: ReadonlySet<string> = new Set(['fuel', 'trailer']);

let done: Step[] = [];
let undone: Step[] = [];

function changedKeys(a: SceneObject, b: SceneObject): string[] {
  const [x, y] = [a, b] as unknown as Array<Record<string, unknown>>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k] && !NOT_OURS.has(k) && !(k === 'stretch' && String(x[k]) === String(y[k])));
}

export function rememberEdit(before: readonly SceneObject[], after: readonly SceneObject[]): void {
  if (before === after) return;
  const old = new Map(before.map((o) => [o.id, o]));
  const changes: Change[] = [];
  for (const o of after) {
    const was = old.get(o.id);
    old.delete(o.id);
    if (!was) changes.push({ id: o.id, before: null, after: o });
    else if (was !== o && changedKeys(was, o).length > 0) changes.push({ id: o.id, before: was, after: o });
  }
  for (const o of old.values()) changes.push({ id: o.id, before: o, after: null });
  if (changes.length === 0) return;

  const [one] = changes;
  // Only the same edit of the same object joins
  const what = changes.length === 1 && one.before && one.after ? `${one.id}:${changedKeys(one.before, one.after).sort().join()}` : '';
  const at = Date.now();
  undone = [];
  const last = done[done.length - 1];
  const joins = last && what !== '' && at - last.at < JOIN_MS && last.changes.length === 1 && last.changes[0].id === one.id && !!last.changes[0].before
    && (last.what === what || isMove(last.what) && isMove(what));
  if (joins) {
    last.changes[0].after = one.after;
    last.at = at;
  } else done = [...done.slice(1 - MAX_STEPS), { changes, at, what }];
}

/** A drag along one axis and then along both is still the same drag */
const isMove = (what: string): boolean => /:(rotationY|x|z|,)+$/.test(what);

function apply(objects: readonly SceneObject[], step: Step, back: boolean): SceneObject[] {
  let next = [...objects];
  for (const c of step.changes) {
    const from = back ? c.after : c.before;
    const to = back ? c.before : c.after;
    if (!to) next = next.filter((o) => o.id !== c.id);
    else if (!from) {
      if (!next.some((o) => o.id === c.id)) next.push(to);
    } else {
      const source = to as unknown as Record<string, unknown>;
      const patch = Object.fromEntries(changedKeys(from, to).map((k) => [k, source[k]]));
      next = next.map((o) => (o.id === c.id ? { ...o, ...patch } : o));
    }
  }
  return next;
}

/** null: there is nothing to take back, or `isLocked` holds one of the objects */
function walk(objects: readonly SceneObject[], back: boolean, isLocked: (id: string) => boolean): SceneObject[] | null {
  const from = back ? done : undone;
  const step = from[from.length - 1];
  if (!step || step.changes.some((c) => isLocked(c.id))) return null;
  if (back) {
    done = done.slice(0, -1);
    undone = [...undone, step];
  } else {
    undone = undone.slice(0, -1);
    done = [...done, { ...step, at: 0 }];
  }
  return apply(objects, step, back);
}

export const undoEdit = (objects: readonly SceneObject[], isLocked: (id: string) => boolean) => walk(objects, true, isLocked);
export const redoEdit = (objects: readonly SceneObject[], isLocked: (id: string) => boolean) => walk(objects, false, isLocked);

/** Another room holds another hall */
export function forgetEdits(): void {
  done = [];
  undone = [];
}

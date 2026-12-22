import { SceneObject } from '../types';
import { mergePreservingRefs } from './sanitizeLayout';
import { keepNewerTrailer } from './trailer';

export interface LayoutState {
  objects: SceneObject[];
  liftHeight: number;
}

/**
 * Applies a layout received from the room without losing local edits that were not sent yet.
 *
 * `baseline` is the last state this player knows the room has (last received or last sent).
 * Anything in `current` that differs from it (by object reference) is a pending local edit
 * and is re-applied on top of `incoming`.
 *
 * Returns the new local state and the new baseline (= incoming, sharing object references with
 * the result so that unchanged objects are not mistaken for local edits later).
 */
export function rebaseLocalEdits(
  current: LayoutState,
  baseline: LayoutState | null,
  incoming: LayoutState
): { result: LayoutState; baseline: LayoutState } {
  const incomingObjects = mergePreservingRefs(current.objects, incoming.objects);
  const newBaseline: LayoutState = { objects: incomingObjects, liftHeight: incoming.liftHeight };
  if (!baseline) {
    return { result: newBaseline, baseline: newBaseline };
  }

  const baselineById = new Map(baseline.objects.map((o) => [o.id, o]));
  const currentIds = new Set(current.objects.map((o) => o.id));
  const localEdits = new Map<string, SceneObject>();
  for (const o of current.objects) {
    if (baselineById.get(o.id) !== o) localEdits.set(o.id, o);
  }
  const localDeletes = new Set<string>();
  for (const id of baselineById.keys()) {
    if (!currentIds.has(id)) localDeletes.add(id);
  }

  const liftHeight =
    current.liftHeight !== baseline.liftHeight ? current.liftHeight : incoming.liftHeight;

  if (localEdits.size === 0 && localDeletes.size === 0) {
    return { result: { objects: incomingObjects, liftHeight }, baseline: newBaseline };
  }

  const seen = new Set<string>();
  const objects: SceneObject[] = [];
  for (const o of incomingObjects) {
    if (localDeletes.has(o.id)) continue;
    seen.add(o.id);
    const edited = localEdits.get(o.id);
    objects.push(edited ? keepNewerTrailer(edited, o) : o);
  }
  for (const [id, o] of localEdits) {
    // Re-add only objects we created ourselves. An object the room deleted stays deleted even
    // if we changed it meanwhile (e.g. committed an exit pose): deletion wins.
    if (!seen.has(id) && !baselineById.has(id)) objects.push(o);
  }
  return {
    result: { objects: mergePreservingRefs(current.objects, objects), liftHeight },
    baseline: newBaseline,
  };
}

/** Replaces one object in both the local state and the baseline with the same new object. */
export function replaceById(objects: SceneObject[], replacement: SceneObject): SceneObject[] {
  let changed = false;
  const next = objects.map((o) => {
    if (o.id !== replacement.id) return o;
    changed = true;
    return replacement;
  });
  return changed ? next : objects;
}

/** What a guest changed relative to the room's state. Untrusted when received: sanitize first. */
export interface LayoutEdit {
  /** Objects that existed in the room and were modified: ignored if the room deleted them */
  changed: SceneObject[];
  /** Objects created by this player */
  added: SceneObject[];
  removed: string[];
  /** Present only when the lift height was changed */
  liftHeight?: number;
}

export function diffLayout(current: LayoutState, baseline: LayoutState): LayoutEdit {
  const baselineById = new Map(baseline.objects.map((o) => [o.id, o]));
  const currentIds = new Set(current.objects.map((o) => o.id));
  const edit: LayoutEdit = {
    changed: current.objects.filter((o) => baselineById.has(o.id) && baselineById.get(o.id) !== o),
    added: current.objects.filter((o) => !baselineById.has(o.id)),
    removed: baseline.objects.filter((o) => !currentIds.has(o.id)).map((o) => o.id),
  };
  if (current.liftHeight !== baseline.liftHeight) edit.liftHeight = current.liftHeight;
  return edit;
}

export function isEmptyEdit(edit: LayoutEdit): boolean {
  return (
    edit.changed.length === 0 &&
    edit.added.length === 0 &&
    edit.removed.length === 0 &&
    edit.liftHeight === undefined
  );
}

/** Applies a (sanitized) edit on top of a state; untouched objects keep their references. */
export function applyLayoutEdit(state: LayoutState, edit: LayoutEdit): LayoutState {
  const removed = new Set(edit.removed);
  const changedById = new Map([...edit.changed, ...edit.added].map((o) => [o.id, o]));
  const seen = new Set<string>();
  const objects: SceneObject[] = [];
  for (const o of state.objects) {
    if (removed.has(o.id)) continue;
    seen.add(o.id);
    const changed = changedById.get(o.id);
    objects.push(changed ? keepNewerTrailer(changed, o) : o);
  }
  // Changes to objects that are gone (deleted by someone else) are dropped; only additions add
  for (const o of edit.added) {
    if (seen.has(o.id) || removed.has(o.id)) continue;
    seen.add(o.id);
    objects.push(o);
  }
  return { objects, liftHeight: edit.liftHeight ?? state.liftHeight };
}

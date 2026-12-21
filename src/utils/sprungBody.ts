import * as THREE from 'three';

/** Name of the child group inside a car model that carries the sprung mass (body without wheels) */
export const SPRUNG_BODY_NAME = 'sprung-body';

interface SprungLookup {
  obj: THREE.Object3D | null;
  /** Earliest time (ms) of the next lookup after a miss (GLB still loading / procedural fallback) */
  retryAt: number;
}

const lookups = new WeakMap<THREE.Object3D, SprungLookup>();

function isDescendantOf(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = obj;
  while (p) {
    if (p === root) return true;
    p = p.parent;
  }
  return false;
}

/** Cached lookup of the sprung body under a car group; null for models without one */
export function getSprungBody(carGroup: THREE.Object3D): THREE.Object3D | null {
  let entry = lookups.get(carGroup);
  if (entry && entry.obj && isDescendantOf(entry.obj, carGroup)) return entry.obj;
  const now = performance.now();
  if (entry && !entry.obj && now < entry.retryAt) return null;
  const found = carGroup.getObjectByName(SPRUNG_BODY_NAME) ?? null;
  if (!entry) {
    entry = { obj: found, retryAt: now + 500 };
    lookups.set(carGroup, entry);
  } else {
    entry.obj = found;
    entry.retryAt = now + 500;
  }
  return found;
}

/** Move only the body relative to the wheels (heave in m, pitch/roll in rad) */
export function applySprungPose(
  carGroup: THREE.Object3D,
  heave: number,
  pitch: number,
  roll: number
): void {
  const body = getSprungBody(carGroup);
  if (!body) return;
  body.position.set(0, heave, 0);
  body.rotation.set(pitch, 0, roll);
}

export function resetSprungPose(carGroup: THREE.Object3D): void {
  applySprungPose(carGroup, 0, 0, 0);
}

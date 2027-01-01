import type { ObjectKind, SceneObject } from '../types';

/** Folding roofs: which cars have one and whether it is open. Drawn by RoofRig.ts */

/** Open or closed by hand (absent = as the car comes) */
export type RoofState = 'open' | 'closed';

interface RoofSpec {
  type: 'soft' | 'hard';
  /** How the car stands until somebody touches the roof */
  stock: RoofState;
  /** A model made without a roof wears the one of the NB, moved by this much (m): the cabins are the same */
  borrowed?: [y: number, z: number];
  /** The model shows its own folded roof behind the seats */
  ownStack?: true;
}

export const ROOFS: Partial<Record<ObjectKind, RoofSpec>> = {
  mazda_mx5_nb: { type: 'soft', stock: 'closed' },
  mazda_mx5_na: { type: 'soft', stock: 'open', borrowed: [-0.03, 0], ownStack: true },
  mazda_mx5_na_stock: { type: 'soft', stock: 'open', borrowed: [-0.02, 0], ownStack: true },
  mazda_mx5_rf: { type: 'hard', stock: 'closed' },
};

/** The car whose model has the soft top */
export const SOFT_TOP_DONOR: ObjectKind = 'mazda_mx5_nb';

export const ROOF_KEY = 'Digit2';

export const hasRoof = (kind: ObjectKind): boolean => kind in ROOFS;

export const isRoofOpen = (car: Pick<SceneObject, 'kind' | 'roof'>): boolean => (car.roof ?? ROOFS[car.kind]?.stock) === 'open';

/** What to write into the car to open or close its roof; back to how it comes = nothing */
export function toggledRoof(car: Pick<SceneObject, 'kind' | 'roof'>): RoofState | undefined {
  const next: RoofState = isRoofOpen(car) ? 'closed' : 'open';
  return next === ROOFS[car.kind]?.stock ? undefined : next;
}

/** Untrusted `roof` of a car */
export const sanitizeRoof = (kind: ObjectKind, raw: unknown): RoofState | undefined =>
  hasRoof(kind) && (raw === 'open' || raw === 'closed') ? raw : undefined;

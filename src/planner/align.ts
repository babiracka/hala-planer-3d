import type { Camera } from 'three';
import type { SceneObject } from '../types';
import type { Patches } from './group';
import { halves } from './snap';

let camera: Camera | null = null;
export const setPlanCamera = (next: Camera | null): void => { camera = next; };

export type Side = 'left' | 'right' | 'up' | 'down';
type Axis = 'x' | 'z';

/** Which way of the hall is that side of the screen: the nearest axis */
export function wayOf(side: Side): { axis: Axis; sign: number } {
  const m = camera?.matrixWorld.elements;
  // From above without a camera: the gate is up
  const [rx, rz] = m ? [m[0], m[2]] : [0, -1];
  const alongX = Math.abs(rx) > Math.abs(rz);
  const right = alongX ? Math.sign(rx) : Math.sign(rz) || 1;
  if (side === 'left' || side === 'right') return { axis: alongX ? 'x' : 'z', sign: side === 'right' ? right : -right };
  const up = alongX ? -right : right;
  return { axis: alongX ? 'z' : 'x', sign: side === 'up' ? up : -up };
}

const cm = (v: number): number => Math.round(v * 100) / 100;
/** Routes and fittings stay where they were drawn */
const solid = (members: readonly SceneObject[]): SceneObject[] => members.filter((o) => o.kind !== 'installation');

/** Everything with one side in line with the outermost of them. A locked one counts but stays */
export function alignedTo(members: readonly SceneObject[], side: Side): Patches {
  const { axis, sign } = wayOf(side);
  const all = solid(members);
  const line = Math.max(...all.map((o) => o[axis] * sign + halves(o)[axis]));
  return new Map(all.filter((o) => !o.locked).map((o) => [o.id, { [axis]: cm((line - halves(o)[axis]) * sign) }]));
}

/** Middles on one line that runs across the screen or up it */
export function centred(members: readonly SceneObject[], line: 'across' | 'up'): Patches {
  const { axis } = wayOf(line === 'across' ? 'up' : 'right');
  const all = solid(members);
  // One that cannot move is what the others go by
  const by = all.filter((o) => o.locked);
  const at = (by.length ? by : all).map((o) => o[axis]);
  const middle = cm((Math.min(...at) + Math.max(...at)) / 2);
  return new Map(all.filter((o) => !o.locked).map((o) => [o.id, { [axis]: middle }]));
}

/** The same gap between all of them, the first and the last stay */
export function spread(members: readonly SceneObject[], line: 'across' | 'up'): Patches {
  const { axis } = wayOf(line === 'across' ? 'right' : 'up');
  const all = solid(members).filter((o) => !o.locked).sort((a, b) => a[axis] - b[axis]);
  const patches = new Map<string, Partial<SceneObject>>();
  if (all.length < 3) return patches;
  const size = all.map((o) => halves(o)[axis] * 2);
  const from = all[0][axis] - size[0] / 2;
  const to = all[all.length - 1][axis] + size[size.length - 1] / 2;
  const gap = (to - from - size.reduce((a, b) => a + b, 0)) / (all.length - 1);
  let at = from;
  all.forEach((o, i) => {
    if (i > 0 && i < all.length - 1) patches.set(o.id, { [axis]: cm(at + size[i] / 2) });
    at += size[i] + gap;
  });
  return patches;
}

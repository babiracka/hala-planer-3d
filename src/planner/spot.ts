import { HANG_HEIGHT, isWallKind, objectSize, type SceneObject } from '../types';
import { moveLimits } from '../utils/geometry';
import { nearestWall } from '../installations/fitting';
import type { Spot } from './carry';

const STEP = 0.05;
/** How near a wall catches what hangs on it (m) */
const WALL_REACH = 1.5;

const snap = (v: number): number => Math.round(v / STEP) / Math.round(1 / STEP);

/** Where an object held at x, z goes: every 5 cm, or on the nearest wall when it belongs on one */
export function spotFor(obj: Pick<SceneObject, 'kind' | 'rotationY' | 'customWidth' | 'stretch'>, x: number, z: number): Spot {
  const { width, length } = objectSize(obj);
  if (isWallKind(obj.kind)) {
    const wall = nearestWall(x, z, HANG_HEIGHT, width, WALL_REACH);
    if (wall) {
      const out = Math.min(length / 2, 0.05);
      return {
        x: Math.round((wall.x + Math.sin(wall.rotationY) * out) * 100) / 100,
        z: Math.round((wall.z + Math.cos(wall.rotationY) * out) * 100) / 100,
        rotationY: wall.rotationY,
      };
    }
  }
  const lim = moveLimits({ x, z });
  return {
    x: snap(Math.max(lim.X_MIN + 0.5, Math.min(lim.X_MAX - 0.5, x))),
    z: snap(Math.max(lim.Z_MIN + 0.5, Math.min(lim.Z_MAX - 0.5, z))),
    rotationY: obj.rotationY,
  };
}

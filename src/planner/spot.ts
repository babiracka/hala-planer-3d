import { HANG_HEIGHT, isWallKind, objectSize, type SceneObject } from '../types';
import { moveLimits } from '../utils/geometry';
import { nearestWall } from '../installations/fitting';
import type { Spot } from './carry';
import { snapMiddle } from './snap';

/** How near a wall catches what hangs on it (m) */
const WALL_REACH = 1.5;

/** Where an object held at x, z goes: on the grid or against a wall (see snap.ts), or on the nearest wall when it belongs on one. `free`: exactly there */
export function spotFor(obj: Pick<SceneObject, 'kind' | 'rotationY' | 'customWidth' | 'stretch'>, x: number, z: number, free = false): Spot {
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
  // A route has no sides, its points were drawn where they should be
  const at = free || obj.kind === 'installation' ? { x, z } : snapMiddle(obj, x, z);
  return {
    x: Math.round(Math.max(lim.X_MIN + 0.5, Math.min(lim.X_MAX - 0.5, at.x)) * 100) / 100,
    z: Math.round(Math.max(lim.Z_MIN + 0.5, Math.min(lim.Z_MAX - 0.5, at.z)) * 100) / 100,
    rotationY: obj.rotationY,
  };
}

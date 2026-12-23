import { isAway, projectS67, s67Direction } from '../utils/s67';
import { isInPoznan, POZNAN_LINE } from '../utils/poznanTrack';
import { getSurfaceAt, Surface } from '../utils/surfaces';
import { isBogdanCarryingPlayer } from '../utils/bogdanShuttle';
import { rig } from '../utils/trailer';
import { isOnSite } from '../city/bounds';
import { isCityOpen } from '../city/cityWorld';
import { showCityNotice } from '../city/cityNotice';
import type { Position } from './roads';

/**
 * The room host's jump to the GPS goal. The button asks for it; `CityTiles` then loads the ground there as well,
 * and `WalkthroughController` carries the jump out once it is known (it owns the car and the camera).
 */

/** Ground that has to be loaded around the goal: the search below, a run along the street and a trailer */
export const ARRIVAL_RADIUS = 140;
const SEARCH_RADIUS = 110;
/** A proper street this near beats a pavement or a yard that is nearer still */
const STREET_RADIUS = 60;
const PATIENCE_MS = 15_000;

let goal: Position | null = null;
let since = 0;

export const getTeleport = (): Position | null => goal;
export const clearTeleport = (): void => { goal = null; };
export const isTeleportLate = (): boolean => performance.now() - since > PATIENCE_MS;

export function requestTeleport(p: Position): void {
  goal = { x: p.x, z: p.z };
  since = performance.now();
  showCityNotice('Teleportacja…');
}

/** Why the player cannot be moved right now, or null */
export function teleportBlock(drivenCarId: string | null, passenger: boolean): string | null {
  if (passenger) return 'Jedziesz jako pasażer';
  if (drivenCarId && isBogdanCarryingPlayer()) return 'Bogdan wiezie auto';
  if (drivenCarId && rig.hitch === drivenCarId && rig.guest) return 'Auto na lawecie nie jest zabezpieczone';
  return null;
}

const isStreet = (s: Surface) => s === Surface.Asphalt || s === Surface.Setts;
const isHard = (s: Surface) => isStreet(s) || s === Surface.Concrete || s === Surface.Paving;

/** How far the surface goes on from a point (m, up to 24) */
function run(x: number, z: number, dx: number, dz: number, fits: (s: Surface) => boolean): number {
  let d = 0;
  while (d < 24 && fits(getSurfaceAt(x + dx * (d + 1), z + dz * (d + 1)))) d++;
  return d;
}

/** Along the street, on its right-hand side; null when there is hardly any street */
function headingAt(x: number, z: number, fits: (s: Surface) => boolean): number | null {
  if (isInPoznan(x, z)) {
    const { x: lx, z: lz } = POZNAN_LINE;
    let best = 15 ** 2;
    let at = -1;
    for (let i = 0; i < lx.length; i++) {
      const d = (lx[i] - x) ** 2 + (lz[i] - z) ** 2;
      if (d < best) { best = d; at = i; }
    }
    if (at >= 0) {
      const next = (at + 1) % lx.length;
      return Math.atan2(lx[next] - lx[at], lz[next] - lz[at]);
    }
  } else if (isAway(x, z)) {
    const { i, d } = projectS67(x, z);
    if (i >= 0 && Math.abs(d) < 14) {
      const [dx, dz] = s67Direction(i);
      return d > 0 ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz);
    }
  }
  let best = 0;
  let rotY = 0;
  for (let k = 0; k < 12; k++) {
    const h = (k / 12) * Math.PI;
    const length = run(x, z, Math.sin(h), Math.cos(h), fits) + run(x, z, -Math.sin(h), -Math.cos(h), fits);
    if (length > best) { best = length; rotY = h; }
  }
  if (best < 12) return null;
  // A car's left is (cos, -sin)
  const left = run(x, z, Math.cos(rotY), -Math.sin(rotY), fits);
  const right = run(x, z, -Math.cos(rotY), Math.sin(rotY), fits);
  return right > left ? rotY + Math.PI : rotY;
}

/** Nearest place on a street where the car (with its trailer) fits, or null. Only once the ground is loaded */
export function findStreetSpot(
  to: Position, isFree: (x: number, z: number, rotY: number) => boolean
): { x: number; z: number; rotY: number } | null {
  for (const [fits, reach] of [[isStreet, STREET_RADIUS], [isHard, SEARCH_RADIUS]] as const) {
    for (let r = 0; r <= reach; r += 2) {
      const n = Math.max(1, Math.round(r * 2));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const x = to.x + Math.cos(a) * r;
        const z = to.z + Math.sin(a) * r;
        if (!isOnSite(x, z) && !isAway(x, z) && !isCityOpen(x, z)) continue;
        if (!fits(getSurfaceAt(x, z))) continue;
        const rotY = headingAt(x, z, fits);
        if (rotY !== null && isFree(x, z, rotY)) return { x, z, rotY };
      }
    }
  }
  return null;
}

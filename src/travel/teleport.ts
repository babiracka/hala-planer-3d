import { isInPoznan, POZNAN_LINE } from '../utils/poznanTrack';
import { getSurfaceAt, Surface } from '../utils/surfaces';
import { isBogdanCarryingPlayer } from '../utils/bogdanShuttle';
import { rig } from '../utils/trailer';
import { isLevel, isOnSite } from '../city/bounds';
import { isCityOpen } from '../city/cityWorld';
import { showCityNotice } from '../city/cityNotice';
import { isStranded } from '../utils/tireOff';
import { isCarStuck } from '../qte/carRescue';
import { isJailed } from '../police/jail';

/**
 * Moving the player, with the car, the trailer and the passengers, anywhere in the world. Somebody asks for it;
 * `CityTiles` then loads the ground there as well, and `WalkthroughController` carries the jump out once it is known
 * (it owns the car and the camera).
 */
export interface Jump {
  x: number;
  z: number;
  /** A car goes to its usual places in front of the hall */
  home?: boolean;
  /** Any hard ground will do, no need to look for a street further on */
  yard?: boolean;
  /** A car looking for a street takes no place this rejects */
  clear?: (x: number, z: number, rotY: number) => boolean;
  /** How many free places to leave to others who jump together with us */
  skip?: number;
  /** Asked for once the ground is loaded: a car goes to the first free one of these, if any */
  places?: () => Array<{ x: number; z: number; rotY: number }>;
  /** On foot: back to this very spot, at this height, wherever it is (see resume.ts) */
  exact?: { y: number };
  /** On foot: right there, behind a shut door (police/jail.ts) */
  cell?: boolean;
  /** Our car comes along on a tow truck, to the first free one of these places. `carId` null: the one we left somewhere */
  tow?: { carId: string | null; places: (trailer: boolean) => Array<{ x: number; z: number; rotY: number }>; done: (carId: string) => void };
  /** Moved, not given up */
  onArrive?: () => void;
  /** Given up; it then says so itself */
  onFail?: () => void;
}

/** Ground that has to be loaded around the goal: the search below, a run along the street and a trailer */
export const ARRIVAL_RADIUS = 140;
const SEARCH_RADIUS = 110;
/** A proper street this near beats a pavement or a yard that is nearer still */
const STREET_RADIUS = 60;
const PATIENCE_MS = 15_000;

let goal: Jump | null = null;
let since = 0;
const listeners = new Set<() => void>();

export const getTeleport = (): Jump | null => goal;
export function clearTeleport(): void {
  if (!goal) return;
  goal = null;
  listeners.forEach((fn) => fn());
}
/** Called when a jump begins and when it is over */
export function subscribeTeleport(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const isTeleportLate = (): boolean => performance.now() - since > PATIENCE_MS;

export function requestTeleport(jump: Jump, notice: string | null = 'Teleportacja…'): void {
  goal = jump;
  since = performance.now();
  if (notice) showCityNotice(notice);
  listeners.forEach((fn) => fn());
}

/** Why the player cannot be moved right now, or null */
export function teleportBlock(drivenCarId: string | null, passenger: boolean): string | null {
  if (isJailed() && !goal?.cell) return 'Siedzisz w celi';
  if (passenger) return 'Jedziesz jako pasażer';
  if (drivenCarId && isStranded()) return 'Spadł naciąg: poczekaj na ziomka albo lawetę';
  if (drivenCarId && isCarStuck()) return 'Auto ugrzęzło: poczekaj na ziomka albo lawetę';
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
  to: Jump, isFree: (x: number, z: number, rotY: number) => boolean, gap = 9
): { x: number; z: number; rotY: number } | null {
  const passed: Array<{ x: number; z: number; rotY: number }> = [];
  for (const [fits, reach] of [[isStreet, to.yard ? -1 : STREET_RADIUS], [isHard, SEARCH_RADIUS]] as const) {
    // In a yard the post itself stands on that hard ground
    for (let r = to.yard ? 4 : 0; r <= reach; r += 2) {
      const n = Math.max(1, Math.round(r * 2));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const x = to.x + Math.cos(a) * r;
        const z = to.z + Math.sin(a) * r;
        if (!isOnSite(x, z) && !isLevel(x, z) && !isCityOpen(x, z)) continue;
        if (!fits(getSurfaceAt(x, z)) || passed.some((p) => Math.hypot(p.x - x, p.z - z) < gap)) continue;
        const rotY = headingAt(x, z, fits);
        if (rotY === null) continue;
        // Both sides of the car on it, not just the middle
        const [sx, sz] = [Math.cos(rotY) * 1.1, -Math.sin(rotY) * 1.1];
        if (!fits(getSurfaceAt(x + sx, z + sz)) || !fits(getSurfaceAt(x - sx, z - sz)) || !isFree(x, z, rotY) || (to.clear && !to.clear(x, z, rotY))) continue;
        if (passed.length >= (to.skip ?? 0)) return { x, z, rotY };
        passed.push({ x, z, rotY });
      }
    }
  }
  return passed[0] ?? null;
}

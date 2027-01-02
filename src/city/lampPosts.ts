import { assetUrl } from '../utils/assetUrl';
import { deeper, postContact, type CarContact } from '../utils/carContact.ts';
import { areaDistance, HOME_AREA, POZNAN_MIASTO, type WorldArea } from './bounds.ts';
import { isGateway } from './landmarks/sites';
import { decodeLamps, LAMP_N, LAMP_SIZE } from './lampFormat.ts';
import { TILE_SIZE } from './tileFormat.ts';

/**
 * Things that stand along the streets of the city: where they are, and what happens when somebody drives into one.
 * Street lamps here, benches and bins in furniture.ts. All of a sort lie in one small file per city
 * (lampFormat.ts), loaded when one comes near it. They stop a slow car like a wall does; a fast one knocks them over, and they stand up
 * again after a while. Only this player sees that.
 */
const FALL_TIME = 0.55;
const LIE = 14;
const RISE_TIME = 1.2;

export interface FallenPost { x: number; z: number; since: number; /** Direction it falls in */ yaw: number; until: number; rising: boolean }
export interface MovingCar { x: number; z: number; y: number; vx: number; vz: number; rotY: number; width: number; length: number }
/** What one bumps into: a circle, or one drawn out by `half` to either side, across the way the thing faces */
export interface PostShape { radius: number; half: number }

/** Each city has a file of its own; a few of its lamps stand up to 3 km outside its rectangle */
const CITIES: ReadonlyArray<readonly [name: string, area: WorldArea]> = [['city', HOME_AREA], ['poznan', POZNAN_MIASTO]];
const LOAD_DISTANCE = 6000;

const keyOf = (ix: number, iz: number): number => (ix + 512) * 1024 + (iz + 512);
const nameOf = (x: number, z: number): string => `${x.toFixed(1)},${z.toFixed(1)}`;

export class Posts {
  readonly fallen = new Map<string, FallenPost>();
  private readonly tiles = new Map<number, Float64Array>();
  private requested = new Set<string>();
  /** On phones every other one may be left out, for the eye and the bumper alike */
  private every = 1;
  /** Told when a car knocks one over: the post at `i` of `l`, and the car */
  onFell: ((l: Float64Array, i: number, c: MovingCar) => void) | null = null;
  /** Radius and half length at most */
  private readonly reach: number;

  /** `sort`: public/<sort>-<city>.bin. `fellSpeed`: knocked over from here on (m/s). `gone`: not where a landmark stands */
  constructor(private readonly sort: string, readonly shapes: readonly PostShape[], private readonly fellSpeed: number, private readonly gone: (x: number, z: number) => boolean) {
    this.reach = Math.max(...shapes.map((s) => s.radius + s.half));
  }

  /** Called all the time with where the player is */
  load(sparse: boolean, x: number, z: number): void {
    this.every = sparse ? 2 : 1;
    for (const [city, area] of CITIES) {
      const file = `${this.sort}-${city}.bin`;
      if (this.requested.has(file) || areaDistance(area, x, z) > LOAD_DISTANCE) continue;
      this.requested.add(file);
      fetch(assetUrl(file))
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
        .then((b) => decodeLamps(b).forEach((l, name) => { const [ix, iz] = name.split('_').map(Number); this.tiles.set(keyOf(ix, iz), this.without(l)); }))
        .catch(() => window.setTimeout(() => { this.requested.delete(file); }, 10_000));
    }
  }

  private without(l: Float64Array): Float64Array {
    const keep: number[] = [];
    for (let i = 0; i < l.length; i += LAMP_N) if (!this.gone(l[i], l[i + 1])) keep.push(i);
    if (keep.length * LAMP_N === l.length) return l;
    return Float64Array.from(keep.flatMap((i) => [...l.subarray(i, i + LAMP_N)]));
  }

  get ready(): boolean { return this.tiles.size > 0; }

  /** Calls `fn` with every one in the box until it returns true. The numbers: see lampFormat.ts */
  some(x0: number, z0: number, x1: number, z1: number, fn: (l: Float64Array, i: number) => boolean): boolean {
    for (let ix = Math.floor(x0 / TILE_SIZE); ix <= Math.floor(x1 / TILE_SIZE); ix++) for (let iz = Math.floor(z0 / TILE_SIZE); iz <= Math.floor(z1 / TILE_SIZE); iz++) {
      const l = this.tiles.get(keyOf(ix, iz));
      if (!l) continue;
      for (let i = 0; i < l.length; i += LAMP_N * this.every) if (l[i] >= x0 && l[i] <= x1 && l[i + 1] >= z0 && l[i + 1] <= z1 && fn(l, i)) return true;
    }
    return false;
  }

  private stands(l: Float64Array, i: number, y: number): boolean {
    return Math.abs(l[i + 2] - y) < 1.8 && !(this.fallen.size && this.fallen.has(nameOf(l[i], l[i + 1])));
  }

  /** Is the post at `i`, seen from (x, z), in a box turned by an angle? Its middle and both ends count */
  private inBox(l: Float64Array, i: number, x: number, z: number, cos: number, sin: number, hw: number, hl: number): boolean {
    const { radius, half } = this.shapes[l[i + 4]];
    for (let e = -half; e <= half; e += half || 1) {
      const dx = l[i] + Math.cos(l[i + 3]) * e - x;
      const dz = l[i + 1] - Math.sin(l[i + 3]) * e - z;
      if (Math.abs(dx * cos - dz * sin) < hw + radius && Math.abs(dx * sin + dz * cos) < hl + radius) return true;
    }
    return false;
  }

  /** Does a car (rectangle) at height `y` touch one that stands? */
  hits(x: number, z: number, y: number, rotY: number, width: number, length: number): boolean {
    if (!this.tiles.size) return false;
    const [cos, sin] = [Math.cos(rotY), Math.sin(rotY)];
    const r = Math.hypot(width, length) / 2 + this.reach;
    return this.some(x - r, z - r, x + r, z + r, (l, i) => this.inBox(l, i, x, z, cos, sin, width / 2, length / 2) && this.stands(l, i, y));
  }

  /** Deepest contact of a car (rectangle) at height `y` with those that stand */
  contact(x: number, z: number, y: number, rotY: number, width: number, length: number): CarContact | null {
    if (!this.tiles.size) return null;
    const [cos, sin] = [Math.cos(rotY), Math.sin(rotY)];
    const r = Math.hypot(width, length) / 2 + this.reach;
    let best: CarContact | null = null;
    this.some(x - r, z - r, x + r, z + r, (l, i) => {
      if (!this.stands(l, i, y)) return false;
      const { radius, half } = this.shapes[l[i + 4]];
      for (let e = -half; e <= half; e += half || 1) {
        best = deeper(best, postContact(x, z, sin, cos, width / 2, length / 2, l[i] + Math.cos(l[i + 3]) * e, l[i + 1] - Math.sin(l[i + 3]) * e, radius));
      }
      return false;
    });
    return best;
  }

  /** Pushes somebody on foot (a circle) out of them */
  clamp(p: [number, number], y: number, radius: number): void {
    if (!this.tiles.size) return;
    const [x, z] = p;
    const box = radius + this.reach;
    this.some(x - box, z - box, x + box, z + box, (l, i) => {
      const shape = this.shapes[l[i + 4]];
      const r = radius + shape.radius;
      const [ux, uz] = [Math.cos(l[i + 3]), -Math.sin(l[i + 3])];
      const along = Math.max(-shape.half, Math.min(shape.half, (p[0] - l[i]) * ux + (p[1] - l[i + 1]) * uz));
      const [dx, dz] = [p[0] - l[i] - ux * along, p[1] - l[i + 1] - uz * along];
      const d = Math.hypot(dx, dz);
      if (d >= r || d < 1e-6 || !this.stands(l, i, y)) return false;
      p[0] += (dx / d) * (r - d);
      p[1] += (dz / d) * (r - d);
      return false;
    });
  }

  /**
   * A fast car is about to run into one: it falls before the car gets there, so that the car is not stopped.
   * True if one fell.
   */
  fell(c: MovingCar, now: number): boolean {
    const speed = Math.hypot(c.vx, c.vz);
    if (speed < this.fellSpeed || !this.tiles.size) return false;
    // Where the car will be within the next frames
    const ahead = speed * 0.09 + 0.25;
    const [ux, uz] = [c.vx / speed, c.vz / speed];
    const [cos, sin, hw, hl] = [Math.cos(c.rotY), Math.sin(c.rotY), c.width / 2 + 0.05, c.length / 2 + 0.05];
    const r = Math.hypot(hw, hl) + this.reach + ahead;
    let any = false;
    this.some(c.x - r, c.z - r, c.x + r, c.z + r, (l, i) => {
      for (let s = 0; s <= ahead + 0.2; s += 0.2) {
        if (!this.inBox(l, i, c.x + ux * s, c.z + uz * s, cos, sin, hw, hl)) continue;
        if (!this.stands(l, i, c.y)) break;
        this.fallen.set(nameOf(l[i], l[i + 1]), { x: l[i], z: l[i + 1], since: now, yaw: Math.atan2(ux, uz), until: now + LIE, rising: false });
        this.onFell?.(l, i, c);
        any = true;
        break;
      }
      return false;
    });
    return any;
  }

  /** Those that have lain long enough stand up again, unless `busy`: somebody is in the way */
  raise(now: number, busy: (x: number, z: number) => boolean): void {
    this.fallen.forEach((f, key) => {
      if (now < f.until) return;
      if (f.rising && now < f.until + RISE_TIME) return;
      if (busy(f.x, f.z)) { f.until = now + 1; f.rising = false; return; }
      if (f.rising) this.fallen.delete(key);
      else { f.rising = true; f.until = now; }
    });
  }

  /** Is one of them on its way down or up? */
  moving(now: number): boolean {
    let any = false;
    this.fallen.forEach((f) => { any ||= f.rising || now - f.since < FALL_TIME + 0.1; });
    return any;
  }

  /** How far over one leans (rad), and which way; null = it stands */
  lean(x: number, z: number, now: number): { angle: number; yaw: number } | null {
    if (!this.fallen.size) return null;
    const f = this.fallen.get(nameOf(x, z));
    if (!f) return null;
    const down = Math.min(1, (now - f.since) / FALL_TIME) ** 2;
    const up = Math.max(0, Math.min(1, (now - f.until) / RISE_TIME));
    return { angle: 1.52 * down * (1 - up * up * (3 - 2 * up)), yaw: f.yaw };
  }
}

export const lamps = new Posts('lamps', LAMP_SIZE.map(() => ({ radius: 0.16, half: 0 })), 11, isGateway);

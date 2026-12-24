/**
 * Where a car touches something and what that does to it. One response for walls, cars, posts and barriers:
 * the car keeps its speed along the obstacle, bounces off it and turns to lie along it. Leaf module.
 */

export type ImpactMaterial = 'metal' | 'concrete' | 'tire' | 'barrel';

export interface CarContact {
  /** Unit normal out of the obstacle, towards the car */
  nx: number;
  nz: number;
  /** How far along the normal the car has to move to be free (m) */
  pen: number;
  /** Point of contact (world) */
  px: number;
  pz: number;
  otherVx: number;
  otherVz: number;
  /** The other car, or null for things that stand still for good */
  otherId: string | null;
  /** Part of the impulse our car takes: 1 against a wall, less when the other one gives way too */
  share: number;
  bounce: number;
  /** Impact as the damage model sees it: tyre walls soften the blow */
  hardness: number;
  kind: ImpactMaterial;
}

/** Fields of DriftCarState the response touches */
export interface ContactCar {
  x: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  vFwd: number;
  vLat: number;
  yawRate: number;
  colliding: boolean;
  impactSpeed: number;
  /** World direction into the obstacle */
  impactDirX: number;
  impactDirZ: number;
  /** Point of contact, car-local (+X left, +Z front) */
  impactPointX?: number;
  impactPointZ?: number;
  /** Sum of the normals of what it leans on, and on which side of the car (+ left; see slipOff in driftPhysics.ts) */
  pressX?: number;
  pressZ?: number;
  pressSide?: number;
  impactOtherId: string | null;
  impactKind: ImpactMaterial;
}

const WALL_BOUNCE = 0.35;
/** Part of `bounce` that survives: bodywork crumples, it is no spring */
const SPRING = 0.5;
/** Speed along the obstacle lost in a crash: per m/s of impact, and at most */
const CRUMPLE = 0.025;
const MAX_CRUMPLE = 0.4;
/** Slower impacts are leaning and scraping, not crashes (m/s) */
const CRUMPLE_FROM = 1.5;
/** Left between the car and the obstacle, so that a car leaning on a wall does not count as stuck in it (m) */
const GAP = 0.002;
/** Coulomb friction of bodywork: speed lost along the obstacle per speed taken by it */
const SCRAPE = 0.1;
/** Deeper than this the car is only pushed out, not turned (m) */
const TURN_MAX_PEN = 0.15;
const MAX_TURN = 0.06;
const MAX_SPIN = 2.8;
/** Part of the turning blow left after the tyres and the bodywork had theirs */
const SPIN_KEPT = 0.75;
/** Sides closer to parallel than this (sine) touch along their whole length */
const FLAT = 0.06;

export function wallContact(nx: number, nz: number, pen: number, px: number, pz: number): CarContact {
  return { nx, nz, pen, px, pz, otherVx: 0, otherVz: 0, otherId: null, share: 1, bounce: WALL_BOUNCE, hardness: 1, kind: 'concrete' };
}

const clamp1 = (v: number): number => Math.max(-1, Math.min(1, v));

/**
 * Car rectangle against another one (half sizes; the angle as sine and cosine). A wall without thickness is a
 * box of zero width. The way out is always towards the side the middle of the car is on.
 */
export function boxContact(
  ax: number, az: number, aSin: number, aCos: number, aw: number, al: number,
  bx: number, bz: number, bSin: number, bCos: number, bw: number, bl: number
): CarContact | null {
  const dx = ax - bx;
  const dz = az - bz;
  let pen = Infinity;
  let nx = 0;
  let nz = 0;
  for (let i = 0; i < 4; i++) {
    const ux = i === 0 ? bCos : i === 1 ? bSin : i === 2 ? aCos : aSin;
    const uz = i === 0 ? -bSin : i === 1 ? bCos : i === 2 ? -aSin : aCos;
    const d = dx * ux + dz * uz;
    const reach =
      aw * Math.abs(ux * aCos - uz * aSin) + al * Math.abs(ux * aSin + uz * aCos) +
      bw * Math.abs(ux * bCos - uz * bSin) + bl * Math.abs(ux * bSin + uz * bCos);
    const p = reach - Math.abs(d);
    if (p <= 0) return null;
    // The slightest preference for the first axes keeps the normal steady between two parallel sides
    if (p < pen - 1e-6) {
      pen = p;
      nx = d < 0 ? -ux : ux;
      nz = d < 0 ? -uz : uz;
    }
  }
  // Where the two touch, measured along the obstacle from the middle of the car
  const tx = -nz;
  const tz = nx;
  const aX = -clamp1((nx * aCos - nz * aSin) / FLAT);
  const aZ = -clamp1((nx * aSin + nz * aCos) / FLAT);
  const aXt = aw * (tx * aCos - tz * aSin);
  const aZt = al * (tx * aSin + tz * aCos);
  const aMid = aX * aXt + aZ * aZt;
  const aExt = (1 - Math.abs(aX)) * Math.abs(aXt) + (1 - Math.abs(aZ)) * Math.abs(aZt);
  const bX = clamp1((nx * bCos - nz * bSin) / FLAT);
  const bZ = clamp1((nx * bSin + nz * bCos) / FLAT);
  const bXt = bw * (tx * bCos - tz * bSin);
  const bZt = bl * (tx * bSin + tz * bCos);
  const bMid = bX * bXt + bZ * bZt - dx * tx - dz * tz;
  const bExt = (1 - Math.abs(bX)) * Math.abs(bXt) + (1 - Math.abs(bZ)) * Math.abs(bZt);
  const along = (Math.max(aMid - aExt, bMid - bExt) + Math.min(aMid + aExt, bMid + bExt)) / 2;
  const deep = aw * Math.abs(nx * aCos - nz * aSin) + al * Math.abs(nx * aSin + nz * aCos);
  return wallContact(nx, nz, pen, ax + tx * along - nx * deep, az + tz * along - nz * deep);
}

/** Car rectangle against a post (circle) */
export function postContact(
  ax: number, az: number, aSin: number, aCos: number, aw: number, al: number, x: number, z: number, r: number
): CarContact | null {
  const lx = (x - ax) * aCos - (z - az) * aSin;
  const lz = (x - ax) * aSin + (z - az) * aCos;
  const cx = Math.max(-aw, Math.min(aw, lx));
  const cz = Math.max(-al, Math.min(al, lz));
  let ex = cx - lx;
  let ez = cz - lz;
  const d = Math.hypot(ex, ez);
  let pen: number;
  if (d > 1e-6) {
    pen = r - d;
    if (pen <= 0) return null;
    ex /= d;
    ez /= d;
  } else if (aw - Math.abs(lx) < al - Math.abs(lz)) {
    pen = aw - Math.abs(lx) + r;
    ex = lx < 0 ? 1 : -1;
    ez = 0;
  } else {
    pen = al - Math.abs(lz) + r;
    ex = 0;
    ez = lz < 0 ? 1 : -1;
  }
  return wallContact(ex * aCos + ez * aSin, ez * aCos - ex * aSin, pen, ax + cx * aCos + cz * aSin, az - cx * aSin + cz * aCos);
}

export const deeper = (a: CarContact | null, b: CarContact | null): CarContact | null => (!a || (b && b.pen > a.pen) ? b : a);

/** Push the car out of the obstacle and let it bounce off. `pushOnly`: the blow itself was dealt already */
export function resolveContact(car: ContactCar, c: CarContact, width: number, length: number, pushOnly = false): void {
  const { nx, nz } = c;
  const rx = c.px - car.x;
  const rz = c.pz - car.z;
  // Off the middle the blow partly turns the car instead of stopping it
  const lever = rz * nx - rx * nz;
  const turn = (lever * 12) / (width * width + length * length);
  const inv = 1 / (1 + lever * turn);
  const sin = Math.sin(car.rotY);
  const cos = Math.cos(car.rotY);

  const push = c.pen + GAP;
  const angle = turn * push * inv;
  const turns = push < TURN_MAX_PEN && Math.abs(angle) < MAX_TURN;
  car.x += nx * push * (turns ? inv : 1);
  car.z += nz * push * (turns ? inv : 1);
  if (turns) car.rotY += angle;
  car.colliding = true;
  car.pressX = (car.pressX ?? 0) + nx;
  car.pressZ = (car.pressZ ?? 0) + nz;
  car.pressSide = (car.pressSide ?? 0) + rx * cos - rz * sin;
  if (pushOnly) return;

  const vx = car.vx - c.otherVx;
  const vz = car.vz - c.otherVz;
  const vn = vx * nx + vz * nz + car.yawRate * lever;
  if (vn >= 0) return;
  // Leaning on a wall is no bounce, and a big crash eats most of its energy
  const bounce = (SPRING * c.bounce * Math.max(0, Math.min(1, (-vn - 0.5) / 1.5))) / (1 - vn / 40);
  const j = -(1 + bounce) * vn * inv * c.share;
  const vt = vz * nx - vx * nz;
  const crumple = vt * Math.min(MAX_CRUMPLE, Math.max(0, -vn - CRUMPLE_FROM) * CRUMPLE) * c.hardness * c.share;
  const scrape = crumple + Math.max(-SCRAPE * j, Math.min(SCRAPE * j, vt - crumple));
  car.vx += nx * j + nz * scrape;
  car.vz += nz * j - nx * scrape;
  car.yawRate = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, car.yawRate + turn * j * SPIN_KEPT));
  const s = Math.sin(car.rotY);
  const k = Math.cos(car.rotY);
  car.vFwd = car.vx * s + car.vz * k;
  car.vLat = car.vx * k - car.vz * s;

  // A corner that only gets knocked aside takes less than a square hit
  const impact = -vn * Math.sqrt(inv) * c.hardness;
  if (!(impact > car.impactSpeed)) return;
  car.impactSpeed = impact;
  car.impactDirX = -nx;
  car.impactDirZ = -nz;
  car.impactPointX = rx * cos - rz * sin;
  car.impactPointZ = rx * sin + rz * cos;
  car.impactOtherId = c.otherId;
  car.impactKind = c.kind;
}

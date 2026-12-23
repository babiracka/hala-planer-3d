import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { islandsByVertex } from './carDamageParts';

/**
 * Per-wheel rig for GLB cars.
 *
 * At load time the merged car template is split into the body and 4 wheels, each wheel
 * re-centred on its hub (see `splitGeometryByWheel`). Every car instance then gets, per wheel:
 *
 *   wrapper root
 *   └─ pivot   position = hub (+ static track/hub offsets), rotation.y = steering   (wheelMotion)
 *      └─ static rotation = camber (Z) / toe (Y), scale = free for tuning         (offsets / tuning)
 *         ├─ fixed  non-rotating parts: calipers, hub carriers
 *         └─ spin   rotation.x = rolling angle                                     (wheelMotion)
 *            ├─ tire  tyre rubber
 *            └─ rim   rim, hubcap, brake disc
 *
 * One owner per node, so tuning (camber/toe/scale) never fights steering or spinning.
 *
 * Car-template space: front faces +Z, +X is the car's LEFT (driver side, LHD), floor at y = 0.
 * Wheel index = quadrant: bit 0 = +X (left) side, bit 1 = front axle.
 */

const TIRE_NAME_RE = /tire|tyre|pneumat|reifen|pneu/;

/**
 * Is this (lowercase) mesh / material name a tyre? `tireMaterial` = exact lowercase name of the tyre
 * material in models whose names say nothing (see GlbCarConfig.tireMaterial).
 */
export function isTireName(meshName: string, matName: string, tireMaterial?: string): boolean {
  return TIRE_NAME_RE.test(meshName) || TIRE_NAME_RE.test(matName) || matName === tireMaterial;
}

/** Parts inside a wheel zone that stay put while the wheel rolls (calipers, uprights) */
export const FIXED_WHEEL_PART_RE = /caliper|bremssattel|zacisk|porcelain_sat_red|zaveseni/;
/** Highest point of a road wheel in car-template space (m); above that a tyre is a spare */
const MAX_ROAD_WHEEL_TOP = 0.95;

export const WHEEL_RIG_ROOT_NAME = 'wheel-rig-root';
const PIVOT_NAME_PREFIX = 'wheel-pivot-';

/** Wheel cylinder in car-template space (axle along X); elliptical because model normalization may scale Y and Z differently */
export interface WheelZone {
  cx: number;
  cy: number;
  cz: number;
  ry: number;
  rz: number;
  xMin: number;
  xMax: number;
}

export type WheelPart = 'tire' | 'rim' | 'fixed';
export type WheelAxle = 'front' | 'rear';
export type WheelSideName = 'left' | 'right';

export function wheelIsFront(index: number): boolean {
  return (index & 2) !== 0;
}

/** +1 for the +X (left) side wheel, -1 for the -X (right) side */
export function wheelSide(index: number): 1 | -1 {
  return index & 1 ? 1 : -1;
}

/**
 * Locate the 4 road wheels from tyre-material (or tyre-named mesh) vertices, clustered by quadrant.
 * Returns [] when the model has no plausible tyres (then the car is not split and nothing rolls).
 */
export function findWheelZones(root: THREE.Object3D, tireMaterial?: string): WheelZone[] {
  const boxes = [0, 1, 2, 3].map(() => new THREE.Box3());
  const v = new THREE.Vector3();
  let found = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const meshName = (mesh.name || '').toLowerCase();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const matIsTire = mats.map((m) => Boolean(m) && isTireName('', (m.name || '').toLowerCase(), tireMaterial));
    const wholeTire = isTireName(meshName, '');
    if (!wholeTire && !matIsTire.some(Boolean)) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const groups = mesh.geometry.groups;
    const index = mesh.geometry.index;
    const addVertex = (i: number) => {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      // Road wheels sit low (template floor = 0); skip spare tyres on roof racks / tailgates
      if (v.y > MAX_ROAD_WHEEL_TOP) return;
      const q = (v.x >= 0 ? 1 : 0) + (v.z >= 0 ? 2 : 0);
      boxes[q].expandByPoint(v);
      found++;
    };
    if (!wholeTire && Array.isArray(mesh.material) && groups.length > 0 && index) {
      for (const grp of groups) {
        if (!matIsTire[grp.materialIndex ?? 0]) continue;
        for (let k = grp.start; k < grp.start + grp.count; k++) addVertex(index.getX(k));
      }
    } else if (wholeTire || matIsTire[0]) {
      for (let i = 0; i < pos.count; i++) addVertex(i);
    }
  });
  if (found < 24) return [];
  const zones: WheelZone[] = [];
  for (const b of boxes) {
    if (b.isEmpty()) return [];
    const ry = (b.max.y - b.min.y) * 0.5;
    const rz = (b.max.z - b.min.z) * 0.5;
    // Reject odd clusters that are not a plausible road wheel
    if (ry < 0.15 || ry > 0.55 || rz < 0.15 || rz > 0.55 || b.min.y > 0.25) return [];
    zones.push({
      cx: (b.min.x + b.max.x) * 0.5,
      cy: (b.min.y + b.max.y) * 0.5,
      cz: (b.min.z + b.max.z) * 0.5,
      ry,
      rz,
      xMin: b.min.x - 0.03,
      xMax: b.max.x + 0.03,
    });
  }
  return zones;
}

function wheelZoneAt(zones: WheelZone[], x: number, y: number, z: number, radiusScale: number): number {
  for (let i = 0; i < zones.length; i++) {
    const w = zones[i];
    if (x < w.xMin || x > w.xMax) continue;
    const dy = (y - w.cy) / (w.ry * radiusScale);
    const dz = (z - w.cz) / (w.rz * radiusScale);
    if (dy * dy + dz * dz <= 1) return i;
  }
  return -1;
}

/**
 * Rolling radius of a wheel zone. The geometry is made round at radius ry and the pivot stretches
 * it back to rz along Z, so the tread at the contact patch moves at spinRate * rz.
 * (Hub height comes from `hubLocal.y`, not from this.)
 */
export function wheelZoneRadius(z: WheelZone): number {
  return z.rz;
}

export interface WheelSplitPart {
  geometry: THREE.BufferGeometry;
  /** -1 = body, 0..3 = wheel (geometry is then centred on the hub and made round) */
  wheelIndex: number;
}

/**
 * Hands arch and body pieces that dip into a wheel zone back to the body. A real rim, disc or hub is
 * a connected island that fits inside the tyre, while an arch liner carries on far beyond it.
 */
function releaseBodyIslands(
  geom: THREE.BufferGeometry,
  zones: WheelZone[],
  owner: Int8Array,
  counts: number[]
): void {
  // Weld by position only: UV / normal seams would cut an arch into small wheel-sized islands
  const bare = new THREE.BufferGeometry();
  bare.setAttribute('position', geom.getAttribute('position'));
  bare.setIndex(geom.index);
  const welded = mergeVertices(bare);
  const pos = welded.getAttribute('position');
  const index = welded.index!; // keeps the triangle order of `geom`
  const island = islandsByVertex(index, pos.count, owner.length);

  // Islands with a vertex outside the tyre, per wheel (bit = wheel index)
  const outside = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    zones.forEach((z, w) => {
      if (Math.hypot((pos.getY(i) - z.cy) / z.ry, (pos.getZ(i) - z.cz) / z.rz) > 1.05) {
        outside[island[i]] |= 1 << w;
      }
    });
  }
  for (let t = 0; t < owner.length; t++) {
    const w = owner[t];
    if (w < 0 || !(outside[island[index.getX(t * 3)]] & (1 << w))) continue;
    owner[t] = -1;
    counts[w + 1]--;
    counts[0]++;
  }
}

/**
 * Split a baked (car-template space) geometry into body + per-wheel pieces.
 * `part` = what the geometry is when it belongs to a wheel. Tyre: every road-level triangle goes to
 * its quadrant's wheel. Rim: only pieces that fit inside the tyre (see `releaseBodyIslands`).
 * Wheel pieces are centred on their hub, and their Z is scaled by ry/rz so the wheel is round
 * (a non-uniformly normalized model would otherwise roll an ellipse that visibly pulses).
 * Pieces of an indexed geometry stay indexed, so split meshes keep their shared vertices (GPU vertex
 * reuse, smooth normals on dents, connected islands in the damage split).
 * Consumes `geom` when it is split. Load-time only.
 */
export function splitGeometryByWheel(
  geom: THREE.BufferGeometry,
  zones: WheelZone[],
  part: WheelPart
): WheelSplitPart[] {
  if (zones.length !== 4) return [{ geometry: geom, wheelIndex: -1 }];
  const pos = geom.getAttribute('position');
  const index = geom.index;
  const corner = (i: number) => (index ? index.getX(i) : i);
  const triCount = Math.floor((index ? index.count : pos.count) / 3);
  const owner = new Int8Array(triCount);
  const counts = [0, 0, 0, 0, 0]; // [body, w0..w3]
  for (let t = 0; t < triCount; t++) {
    const a = corner(t * 3);
    const b = corner(t * 3 + 1);
    const c = corner(t * 3 + 2);
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    let w = -1;
    if (part === 'tire') {
      // A spare tyre (roof rack, tailgate) stays with the body
      if (cy <= MAX_ROAD_WHEEL_TOP) w = (cx >= 0 ? 1 : 0) + (cz >= 0 ? 2 : 0);
    } else {
      const zone = wheelZoneAt(zones, cx, cy, cz, 1.04);
      if (
        zone >= 0 &&
        wheelZoneAt(zones, pos.getX(a), pos.getY(a), pos.getZ(a), 1.15) === zone &&
        wheelZoneAt(zones, pos.getX(b), pos.getY(b), pos.getZ(b), 1.15) === zone &&
        wheelZoneAt(zones, pos.getX(c), pos.getY(c), pos.getZ(c), 1.15) === zone
      ) {
        w = zone;
      }
    }
    owner[t] = w;
    counts[w + 1]++;
  }
  if (part === 'rim' && counts[0] < triCount) releaseBodyIslands(geom, zones, owner, counts);
  if (counts[0] === triCount) {
    return [{ geometry: geom, wheelIndex: -1 }];
  }

  const build = (wanted: number, count: number): THREE.BufferGeometry => {
    const out = new THREE.BufferGeometry();
    // Source vertices this piece uses, in first-use order
    const remap = new Int32Array(pos.count).fill(-1);
    const used: number[] = [];
    const tris = new Uint32Array(count * 3);
    let o = 0;
    for (let t = 0; t < triCount; t++) {
      if (owner[t] !== wanted) continue;
      for (let k = 0; k < 3; k++) {
        const i = corner(t * 3 + k);
        if (remap[i] < 0) {
          remap[i] = used.length;
          used.push(i);
        }
        tris[o++] = remap[i];
      }
    }
    for (const name of Object.keys(geom.attributes)) {
      const attr = geom.getAttribute(name);
      const size = attr.itemSize;
      const arr = new Float32Array(used.length * size);
      for (let v = 0; v < used.length; v++) {
        for (let k = 0; k < size; k++) arr[v * size + k] = attr.getComponent(used[v], k);
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    if (index) {
      out.setIndex(new THREE.BufferAttribute(used.length > 65535 ? tris : new Uint16Array(tris), 1));
    }
    if (wanted >= 0) {
      const z = zones[wanted];
      out.translate(-z.cx, -z.cy, -z.cz);
      const round = z.ry / z.rz;
      if (Math.abs(round - 1) > 0.005) {
        // scale() also transforms normals (normal matrix), so smooth shading survives
        out.scale(1, 1, round);
      }
    }
    return out;
  };

  const parts: WheelSplitPart[] = [];
  for (let w = -1; w < 4; w++) {
    const count = counts[w + 1];
    if (count > 0) parts.push({ geometry: build(w, count), wheelIndex: w });
  }
  geom.dispose();
  return parts;
}

/**
 * Static per-wheel offsets (tuning). Physical conventions, mirrored per side by `applyWheelStatic`:
 * - camber: rad, negative = top of the wheel leans in
 * - toe:    rad, positive = toe-in (front of the wheel points in)
 * - track:  m, positive = hub pushed outwards (spacers)
 * - hubY:   m, hub raised (bigger tyres)
 * - radiusScale: rolling radius multiplier (bigger tyres roll slower)
 */
export interface WheelStaticOffsets {
  camber: number;
  toe: number;
  track: number;
  hubY: number;
  radiusScale: number;
}

export interface RigWheel {
  index: number;
  axle: WheelAxle;
  side: WheelSideName;
  /** +1 = left (+X), -1 = right (-X) */
  sideSign: 1 | -1;
  pivot: THREE.Group;
  /** Owned by tuning: camber / toe rotation and any scale */
  static: THREE.Group;
  /** Non-rotating parts (calipers) */
  fixed: THREE.Group;
  spin: THREE.Group;
  tire: THREE.Group;
  rim: THREE.Group;
  /** Hub centre in car-template space (stock, before offsets); read-only */
  hubLocal: THREE.Vector3;
  /** Stock rolling radius (m) */
  radius: number;
  offsets: WheelStaticOffsets;
  /** Flat tyre: how far the hub sits below its place (m), see flatTirePose.ts */
  sink: number;
  /** Live state written by wheelMotion */
  steer: number;
  spinAngle: number;
  /** Angular speed (rad/s), positive = rolling forwards */
  spinRate: number;
  /** Set by damage when the wheel has come off: motion leaves it alone */
  detached: boolean;
}

export interface WheelRig {
  root: THREE.Group;
  wheels: RigWheel[];
  /** Front-to-rear hub distance (m) */
  wheelbase: number;
  /** Front hub-to-hub distance (m) */
  frontTrack: number;
  /** Share of the steering angle the wheels are drawn with (tuning: a slammed or wide car shows less) */
  steerScale: number;
}

const DEFAULT_OFFSETS: WheelStaticOffsets = { camber: 0, toe: 0, track: 0, hubY: 0, radiusScale: 1 };

/**
 * Build the instance rig under `root` (the car's wrapper group). Returns null with fewer than
 * 4 zones (procedural car, odd wheel layout): such a car simply has no rolling wheels.
 */
export function createWheelRig(root: THREE.Group, zones: WheelZone[]): WheelRig | null {
  if (zones.length !== 4) return null;
  root.name = WHEEL_RIG_ROOT_NAME;
  const wheels: RigWheel[] = zones.map((z, i) => {
    const pivot = new THREE.Group();
    pivot.name = `${PIVOT_NAME_PREFIX}${i}`;
    pivot.position.set(z.cx, z.cy, z.cz);
    const stat = new THREE.Group();
    stat.name = 'wheel-static';
    stat.rotation.order = 'YZX';
    const fixed = new THREE.Group();
    fixed.name = 'wheel-fixed';
    const spin = new THREE.Group();
    spin.name = 'wheel-spin';
    const tire = new THREE.Group();
    tire.name = 'wheel-tire';
    const rim = new THREE.Group();
    rim.name = 'wheel-rim';
    spin.add(tire, rim);
    stat.add(fixed, spin);
    pivot.add(stat);
    // Round wheel geometry (see splitGeometryByWheel) -> restore the model's own proportions
    // outside the spin, so the rolling wheel keeps the arch-filling shape without pulsing
    pivot.scale.set(1, 1, z.rz / z.ry);
    root.add(pivot);
    const sideSign = wheelSide(i);
    return {
      index: i,
      axle: wheelIsFront(i) ? 'front' : 'rear',
      side: sideSign > 0 ? 'left' : 'right',
      sideSign,
      pivot,
      static: stat,
      fixed,
      spin,
      tire,
      rim,
      hubLocal: new THREE.Vector3(z.cx, z.cy, z.cz),
      radius: wheelZoneRadius(z),
      offsets: { ...DEFAULT_OFFSETS },
      sink: 0,
      steer: 0,
      spinAngle: 0,
      spinRate: 0,
      detached: false,
    };
  });
  const front = (zones[2].cz + zones[3].cz) * 0.5;
  const rear = (zones[0].cz + zones[1].cz) * 0.5;
  const rig: WheelRig = {
    root,
    wheels,
    wheelbase: Math.max(0.5, front - rear),
    frontTrack: Math.max(0.5, Math.abs(zones[3].cx - zones[2].cx)),
    steerScale: 1,
  };
  root.userData.wheelRig = rig;
  if (import.meta.env.DEV) registerDevRig(rig);
  return rig;
}

const devRigs = new Set<WheelRig>();

/**
 * DEV only: `window.__wheelRigs()` lists the live rigs (world position + per-wheel steer / spin, deg),
 * for checking angles from a script.
 */
function registerDevRig(rig: WheelRig): void {
  devRigs.add(rig);
  const w = window as unknown as Record<string, unknown>;
  if (w.__wheelRigs) return;
  const p = new THREE.Vector3();
  const deg = (r: number) => Math.round((r * 180) / Math.PI * 10) / 10;
  w.__wheelRigs = () => {
    const out: unknown[] = [];
    devRigs.forEach((r) => {
      let top: THREE.Object3D = r.root;
      while (top.parent) top = top.parent;
      if (top === r.root) {
        devRigs.delete(r); // unmounted
        return;
      }
      r.root.getWorldPosition(p);
      out.push({
        x: Math.round(p.x * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        wheelbase: Math.round(r.wheelbase * 1000) / 1000,
        frontTrack: Math.round(r.frontTrack * 1000) / 1000,
        wheels: r.wheels.map((wh) => ({
          i: wh.index,
          pos: `${wh.axle}-${wh.side}`,
          radius: Math.round(wh.radius * 1000) / 1000,
          ellipse: Math.round(wh.pivot.scale.z * 1000) / 1000,
          steerDeg: deg(wh.steer),
          pivotYDeg: deg(wh.pivot.rotation.y),
          spinDeg: deg(wh.spin.rotation.x),
          spinRate: Math.round(wh.spinRate * 100) / 100,
          meshes: wh.tire.children.length + wh.rim.children.length + wh.fixed.children.length,
          fixed: wh.fixed.children.length,
        })),
      });
    });
    return out;
  };
}

/** Puts a template mesh into its wheel (or returns false when it belongs to the body) */
export function addMeshToWheelRig(
  rig: WheelRig | null,
  mesh: THREE.Object3D,
  wheelIndex: number,
  part: WheelPart
): boolean {
  const wheel = rig && wheelIndex >= 0 ? rig.wheels[wheelIndex] : undefined;
  if (!wheel) return false;
  (part === 'tire' ? wheel.tire : part === 'fixed' ? wheel.fixed : wheel.rim).add(mesh);
  return true;
}

/** Writes pivot position and static rotation from the wheel's offsets (no allocations) */
export function applyWheelStatic(wheel: RigWheel): void {
  const o = wheel.offsets;
  const s = wheel.sideSign;
  wheel.pivot.position.set(wheel.hubLocal.x + s * o.track, wheel.hubLocal.y + o.hubY - wheel.sink, wheel.hubLocal.z);
  wheel.static.rotation.set(0, -s * o.toe, -s * o.camber);
}

/** Tuning entry point: change some offsets of one wheel (index 0..3) and apply them at once */
export function setWheelOffsets(rig: WheelRig, index: number, offsets: Partial<WheelStaticOffsets>): void {
  const wheel = rig.wheels[index];
  if (!wheel) return;
  Object.assign(wheel.offsets, offsets);
  applyWheelStatic(wheel);
}

/** Rolling radius with tuning applied */
export function wheelRollingRadius(wheel: RigWheel): number {
  return Math.max(0.05, wheel.radius * wheel.offsets.radiusScale);
}

interface RigLookup {
  rig: WheelRig | null;
  /** Earliest time (ms) of the next lookup after a miss (GLB still loading / procedural car) */
  retryAt: number;
}

const lookups = new WeakMap<THREE.Object3D, RigLookup>();

function isDescendantOf(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = obj;
  while (p) {
    if (p === root) return true;
    p = p.parent;
  }
  return false;
}

/** Cached lookup of the wheel rig under a car group; null for cars without rolling wheels */
export function getWheelRig(carGroup: THREE.Object3D): WheelRig | null {
  let entry = lookups.get(carGroup);
  if (entry && entry.rig && isDescendantOf(entry.rig.root, carGroup)) return entry.rig;
  const now = performance.now();
  if (entry && !entry.rig && now < entry.retryAt) return null;
  const root = carGroup.getObjectByName(WHEEL_RIG_ROOT_NAME);
  const rig = (root?.userData.wheelRig as WheelRig | undefined) ?? null;
  if (!entry) {
    entry = { rig, retryAt: now + 500 };
    lookups.set(carGroup, entry);
  } else {
    entry.rig = rig;
    entry.retryAt = now + 500;
  }
  return rig;
}

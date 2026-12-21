import * as THREE from 'three';
import type { ObjectKind } from '../types';
import { SPRUNG_BODY_NAME } from './sprungBody';
import {
  CarTuning,
  getStockTire,
  getTireSize,
  resolveTuning,
  tireOuterDiameterMm,
} from './carTuning';

/**
 * Per-wheel rig for GLB cars (workshop tuning): the merged car template is split into the body
 * and 4 wheels, each wheel re-centred on its hub so it can be cambered, toed, pushed out by
 * spacers and resized. Load-time splitting only; posing is a handful of transform writes.
 *
 * Wheel index = quadrant in car-template space (front faces +Z): bit 0 = +X side, bit 1 = front.
 */

export const TIRE_NAME_RE = /tire|tyre|pneumat|reifen|pneu/;
export const TUNING_BODY_NAME = 'tuning-body';
const HUB_NAME_PREFIX = 'tuning-hub-';
const TIRE_GROUP_NAME = 'tuning-tire';
const RIM_GROUP_NAME = 'tuning-rim';
/** Highest point of a road wheel in car-template space (m) */
const MAX_ROAD_WHEEL_TOP = 0.95;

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

export function wheelIsFront(index: number): boolean {
  return (index & 2) !== 0;
}

/** +1 for the +X side wheel, -1 for the -X side */
export function wheelSide(index: number): 1 | -1 {
  return index & 1 ? 1 : -1;
}

/**
 * Locate the 4 road wheels from tyre-material (or tyre-named mesh) vertices, clustered by quadrant.
 * Returns [] when the model has no plausible tyres (then the car is not split and only the body moves).
 */
export function findWheelZones(root: THREE.Object3D): WheelZone[] {
  const boxes = [0, 1, 2, 3].map(() => new THREE.Box3());
  const v = new THREE.Vector3();
  let found = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const meshName = (mesh.name || '').toLowerCase();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const matIsTire = mats.map((m) => Boolean(m) && TIRE_NAME_RE.test((m.name || '').toLowerCase()));
    const wholeTire = TIRE_NAME_RE.test(meshName);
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
    // Reject spare wheels / odd clusters that are not a plausible road wheel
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

export interface WheelSplitPart {
  geometry: THREE.BufferGeometry;
  /** -1 = body, 0..3 = wheel (geometry is then centred on the hub) */
  wheelIndex: number;
}

/**
 * Split a baked (car-template space) geometry into body + per-wheel pieces.
 * `wholeWheel` = the geometry is tyre: every triangle goes to its nearest wheel.
 * Consumes `geom` when it is split.
 */
export function splitGeometryByWheel(
  geom: THREE.BufferGeometry,
  zones: WheelZone[],
  wholeWheel: boolean
): WheelSplitPart[] {
  if (zones.length !== 4) return [{ geometry: geom, wheelIndex: -1 }];
  const src = geom.index ? geom.toNonIndexed() : geom;
  const pos = src.getAttribute('position');
  const triCount = Math.floor(pos.count / 3);
  const owner = new Int8Array(triCount);
  const counts = [0, 0, 0, 0, 0]; // [body, w0..w3]
  for (let t = 0; t < triCount; t++) {
    const a = t * 3;
    const cx = (pos.getX(a) + pos.getX(a + 1) + pos.getX(a + 2)) / 3;
    const cy = (pos.getY(a) + pos.getY(a + 1) + pos.getY(a + 2)) / 3;
    const cz = (pos.getZ(a) + pos.getZ(a + 1) + pos.getZ(a + 2)) / 3;
    let w = -1;
    if (wholeWheel) {
      // A spare tyre (roof rack, tailgate) stays with the body
      if (cy <= MAX_ROAD_WHEEL_TOP) w = (cx >= 0 ? 1 : 0) + (cz >= 0 ? 2 : 0);
    } else {
      const c = wheelZoneAt(zones, cx, cy, cz, 1.04);
      if (
        c >= 0 &&
        wheelZoneAt(zones, pos.getX(a), pos.getY(a), pos.getZ(a), 1.15) === c &&
        wheelZoneAt(zones, pos.getX(a + 1), pos.getY(a + 1), pos.getZ(a + 1), 1.15) === c &&
        wheelZoneAt(zones, pos.getX(a + 2), pos.getY(a + 2), pos.getZ(a + 2), 1.15) === c
      ) {
        w = c;
      }
    }
    owner[t] = w;
    counts[w + 1]++;
  }
  if (counts[0] === triCount) {
    if (src !== geom) src.dispose();
    return [{ geometry: geom, wheelIndex: -1 }];
  }

  const build = (wanted: number, count: number): THREE.BufferGeometry => {
    const out = new THREE.BufferGeometry();
    for (const name of Object.keys(src.attributes)) {
      const attr = src.getAttribute(name);
      const size = attr.itemSize;
      const arr = new Float32Array(count * 3 * size);
      let o = 0;
      for (let t = 0; t < triCount; t++) {
        if (owner[t] !== wanted) continue;
        for (let k = 0; k < 3; k++) {
          const i = t * 3 + k;
          arr[o++] = attr.getX(i);
          if (size > 1) arr[o++] = attr.getY(i);
          if (size > 2) arr[o++] = attr.getZ(i);
          if (size > 3) arr[o++] = attr.getW(i);
        }
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    if (wanted >= 0) {
      const z = zones[wanted];
      out.translate(-z.cx, -z.cy, -z.cz);
    }
    return out;
  };

  const parts: WheelSplitPart[] = [];
  for (let w = -1; w < 4; w++) {
    const count = counts[w + 1];
    if (count > 0) parts.push({ geometry: build(w, count), wheelIndex: w });
  }
  if (src !== geom) src.dispose();
  geom.dispose();
  return parts;
}

/** Instance rig: body group + 4 hub groups (each with tyre & rim child groups) */
export interface TuningRig {
  root: THREE.Group;
  /** Static tuning offset (ride height, bigger wheels); never touched by the suspension */
  body: THREE.Group;
  /** Child of `body` named SPRUNG_BODY_NAME: Scene's suspension sets its heave / pitch / roll */
  sprung: THREE.Group;
  hubs: THREE.Group[];
}

export function createTuningRig(zones: WheelZone[]): TuningRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.name = TUNING_BODY_NAME;
  root.add(body);
  const sprung = new THREE.Group();
  sprung.name = SPRUNG_BODY_NAME;
  body.add(sprung);
  const hubs: THREE.Group[] = [];
  if (zones.length === 4) {
    zones.forEach((z, i) => {
      const hub = new THREE.Group();
      hub.name = `${HUB_NAME_PREFIX}${i}`;
      hub.position.set(z.cx, z.cy, z.cz);
      hub.rotation.order = 'YZX';
      const tire = new THREE.Group();
      tire.name = TIRE_GROUP_NAME;
      const rim = new THREE.Group();
      rim.name = RIM_GROUP_NAME;
      hub.add(tire, rim);
      hub.userData.zone = z;
      root.add(hub);
      hubs.push(hub);
    });
  }
  return { root, body, sprung, hubs };
}

/** Adds a template mesh to the right place of the rig */
export function addMeshToRig(rig: TuningRig, mesh: THREE.Object3D, wheelIndex: number, isTire: boolean): void {
  const hub = wheelIndex >= 0 ? rig.hubs[wheelIndex] : undefined;
  if (!hub) {
    rig.sprung.add(mesh);
    return;
  }
  hub.children[isTire ? 0 : 1].add(mesh);
}

const DEG = Math.PI / 180;

/**
 * Pose the rig for a tuning setup. Safe to call every time tuning changes (no allocations of geometry).
 * - ride height: body group Y (wheels stay on the ground)
 * - tyre size/profile/rim: tyre & rim radial / width scale, hubs and body rise with a bigger wheel
 * - stretch: tyre narrower than the rim
 * - camber (rotation Z), toe (rotation Y), spacers (hub X pushed outwards); mirrored per side
 */
export function applyTuningPose(rig: TuningRig, kind: ObjectKind, tuningIn: CarTuning | undefined): void {
  const t = resolveTuning(tuningIn);
  const stock = getStockTire(kind);
  const tire = getTireSize(kind, t);
  const kDiameter = tireOuterDiameterMm(tire) / tireOuterDiameterMm(stock);
  const kRim = tire.rimIn / stock.rimIn;
  const kWidth = tire.widthMm / stock.widthMm;
  const tireWidthScale = t.tireStretch ? kWidth * 0.78 : kWidth;
  const rimWidthScale = t.tireStretch ? kWidth * 1.1 : 0.5 + 0.5 * kWidth;
  // Rim never grows past the tyre's outer edge
  const rimRadial = Math.min(kRim, kDiameter * 0.97);

  let wheelRise = 0;
  for (let i = 0; i < rig.hubs.length; i++) {
    const hub = rig.hubs[i];
    const z = hub.userData.zone as WheelZone;
    const front = wheelIsFront(i);
    const side = wheelSide(i);
    const rise = z.ry * (kDiameter - 1);
    wheelRise += rise / rig.hubs.length;
    const spacer = (front ? t.spacerFrontMm : t.spacerRearMm) / 1000;
    const camber = (front ? t.camberFrontDeg : t.camberRearDeg) * DEG;
    const toe = (front ? t.toeFrontDeg : t.toeRearDeg) * DEG;
    hub.position.set(z.cx + side * spacer, z.cy + rise, z.cz);
    hub.rotation.set(0, -side * toe, -side * camber);
    hub.children[0].scale.set(tireWidthScale, kDiameter, kDiameter);
    hub.children[1].scale.set(rimWidthScale, rimRadial, rimRadial);
  }
  rig.body.position.y = t.rideHeightMm / 1000 + wheelRise;
}

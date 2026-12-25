import * as THREE from 'three';
import { CATALOG, type ObjectKind } from '../types';
import { engineShapes, RADIATOR, type EngineShapes } from './geometry';
import type { LidShape } from './lid';
import type { EnginePart } from './parts';
import { HEN_HEIGHT } from './hen';
import { enginePlace, isRearEngine } from './places';
import type { EngineLook } from './spec';

/** Room under the lid, in car space (+Z front, +X left, y = 0 on the ground) */
export interface EngineBayBox {
  /** Middle of the opening, about as high as the skin above it: steam comes out here */
  x: number;
  y: number;
  z: number;
  width: number;
  length: number;
  /** Behind the seats, under its own lid */
  rear: boolean;
}

/** Known without loading the model. Null for cars without an engine under a lid */
export function engineBayOf(kind: ObjectKind): EngineBayBox | null {
  const place = enginePlace(kind);
  if (!place) return null;
  const { hinge, edge } = place;
  return {
    x: 0,
    y: CATALOG[kind].height * (kind === 'trabant' ? 0.5 : 0.62),
    z: (hinge[0] + edge[0]) / 2,
    width: hinge[1] + edge[1],
    length: Math.abs(hinge[0] - edge[0]),
    rear: isRearEngine(place),
  };
}

export interface BayFit {
  tub: THREE.BufferGeometry;
  shapes: EngineShapes;
  pose: Partial<Record<EnginePart, THREE.Matrix4>>;
}

/** Share of the bonnet's height: a tall car has its bumper higher up */
const FLOOR = 0.34;
/** Behind the rear axle the bodywork ends higher up */
const TAIL_FLOOR = 0.34;
/** An engine behind the axle reaches under the back seats (m) */
const REACH = 0.22;
const behindAxle = (lid: LidShape): boolean => lid.place.hinge[0] < -1.4;
const floorOf = (lid: LidShape): number => (behindAxle(lid) ? TAIL_FLOOR : Math.max(0.19, lid.topAt(0, lid.zMax) * FLOOR));
/** Radiator with its fan */
const RAD_DEPTH = 0.13;
/** An upright tailgate opens far above the engine: its bay ends at the boot floor */
const BOOT_FLOOR = 0.78;
const fits = new WeakMap<LidShape, Map<EngineLook['family'] | string, BayFit>>();

/** Everything under the lid, fitted to the car. Shared by all cars of a kind with the same engine */
export function fitBay(lid: LidShape, look: EngineLook): BayFit {
  let byLook = fits.get(lid);
  if (!byLook) fits.set(lid, (byLook = new Map()));
  const key = Object.values(look).join('|');
  let fit = byLook.get(key);
  if (!fit) byLook.set(key, (fit = build(lid, look)));
  return fit;
}

/** The nest stands on the floor of the bay, the comb stays under the lid */
export function henPose(lid: LidShape): THREE.Matrix4 {
  const z = (lid.zMin + lid.zMax) / 2;
  const floor = floorOf(lid);
  const roof = Math.min(lid.topAt(0, z), lid.topAt(0, z + 0.2));
  const scale = Math.min(1.3, (roof - floor - 0.04) / HEN_HEIGHT);
  return new THREE.Matrix4().makeTranslation(0, floor, z).multiply(new THREE.Matrix4().makeScale(scale, scale, scale));
}

function build(lid: LidShape, look: EngineLook): BayFit {
  const { place, rear, zMin, zMax } = lid;
  const shapes = engineShapes(look);
  const top = (x: number, z: number): number => (place.deep ? Math.min(BOOT_FLOOR, lid.topAt(x, z)) : lid.topAt(x, z));
  const freeHalf = (z: number): number => Math.min(lid.inner, lid.halfAt(z) - 0.03);

  // ---- the engine as a whole ----
  // Crankshaft across: belts to the right, intake to the front. An engine hung behind the axle has its belts at the back
  const turn = place.across ? -Math.PI / 2 : behindAxle(lid) ? Math.PI : 0;
  const rotate = new THREE.Matrix4().makeRotationY(turn);
  const box = new THREE.Box3();
  for (const [part, s] of Object.entries(shapes)) {
    if (part === 'radiator' || part === 'battery' || (part === 'gearbox' && !place.across)) continue;
    box.union(new THREE.Box3().setFromCenterAndSize(s.at, s.size));
  }
  box.applyMatrix4(rotate);
  const size = box.getSize(new THREE.Vector3());
  const mid = box.getCenter(new THREE.Vector3());
  const water = !place.airCooled;
  const zBack = zMin + 0.03 + (rear && water ? RAD_DEPTH : 0);
  const zFront = zMax - 0.03 - (!rear && water ? RAD_DEPTH : 0) + (behindAxle(lid) ? REACH : 0);
  const z = (zBack + zFront) / 2;
  const lowest = (k: number): number => {
    let y = Infinity;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) y = Math.min(y, top((i / 6) * size.x * k, z + (j / 6) * Math.min(size.z * k, zFront - zBack)));
    return y;
  };
  const wide = Math.min(1, (2 * freeHalf(z)) / size.x, (zFront - zBack) / size.z);
  const roof = lowest(wide) - 0.055;
  const scale = Math.max(0.45, Math.min(wide, (roof - 0.13) / size.y));
  const engine = new THREE.Matrix4()
    .makeTranslation(-mid.x * scale, roof - box.max.y * scale, z - mid.z * scale)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
    .multiply(rotate);

  const pose: BayFit['pose'] = {};
  for (const [part, s] of Object.entries(shapes)) pose[part as EnginePart] = engine.clone().multiply(new THREE.Matrix4().makeTranslation(s.at.x, s.at.y, s.at.z));

  // ---- radiator across the end, battery in the corner by the bulkhead ----
  const zRad = rear ? zMin + 0.05 : zMax - 0.05;
  const radTop = Math.min(top(0, zRad), top(freeHalf(zRad) * 0.8, zRad), top(-freeHalf(zRad) * 0.8, zRad)) - 0.05;
  const radH = Math.min(0.48, radTop - floorOf(lid));
  pose.radiator = new THREE.Matrix4().makeTranslation(0, radTop - radH / 2, zRad)
    .multiply(new THREE.Matrix4().makeRotationY(rear ? Math.PI : 0))
    .multiply(new THREE.Matrix4().makeScale((Math.min(0.5, freeHalf(zRad)) * 2) / RADIATOR.x, radH / (RADIATOR.y + 0.02), 1));
  const battery = shapes.battery!.size;
  const zBat = rear ? zMax - 0.13 : zMin + 0.13;
  const xBat = freeHalf(zBat) - battery.x * 0.45 - 0.02;
  const yBat = Math.min(top(xBat, zBat), top(xBat + 0.1, zBat)) - 0.06 - battery.y / 2;
  pose.battery = new THREE.Matrix4().makeTranslation(xBat, yBat, zBat).multiply(new THREE.Matrix4().makeScale(0.9, 0.9, 0.9));

  return { tub: buildTub(lid, (x, z) => lid.topAt(x, z), [xBat, yBat - battery.y * 0.46, zBat]), shapes, pose };
}

/** Sheet metal round the engine: gutter under the edge of the lid, inner wings, bulkhead, tray underneath */
function buildTub(lid: LidShape, top: (x: number, z: number) => number, shelf: readonly [number, number, number]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  type P = readonly [x: number, y: number, z: number, shade: number];
  const quad = (a: P, b: P, c: P, d: P) => {
    for (const [x, y, z, k] of [a, b, c, a, c, d]) { pos.push(x, y, z); col.push(k, k, k); }
  };
  const STEPS = 14;
  const { zMin, zMax } = lid;
  const floor = floorOf(lid);
  const profile = (side: number, z: number): P[] => {
    const half = lid.halfAt(z) - 0.002;
    const rim = top(side * half, z) - 0.008;
    const x = Math.min(half - 0.025, lid.inner + 0.02);
    return [[side * half, rim, z, 0.8], [side * (half - 0.012), rim - 0.035, z, 0.55], [side * x, rim - 0.05 - (half - x) * 0.25, z, 0.7], [side * x, floor, z, 0.2]];
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < STEPS; i++) {
      const a = profile(side, zMin + ((zMax - zMin) * i) / STEPS);
      const b = profile(side, zMin + ((zMax - zMin) * (i + 1)) / STEPS);
      for (let k = 0; k < 3; k++) quad(a[k], b[k], b[k + 1], a[k + 1]);
    }
  }
  for (const [z, inward] of [[zMin, 1], [zMax, -1]]) {
    const at = z + inward * 0.002;
    const half = lid.halfAt(z) - 0.002;
    for (let i = 0; i < STEPS; i++) {
      const [x0, x1] = [i, i + 1].map((k) => half * ((k / STEPS) * 2 - 1));
      const [y0, y1] = [x0, x1].map((x) => top(x, z + inward * 0.01) - 0.008);
      quad([x0, y0, at, 0.75], [x1, y1, at, 0.75], [x1, y1 - 0.1, at, 0.55], [x0, y0 - 0.1, at, 0.55]);
      quad([x0, y0 - 0.1, at, 0.55], [x1, y1 - 0.1, at, 0.55], [x1, floor, at, 0.18], [x0, floor, at, 0.18]);
    }
  }
  const w = lid.inner + 0.03;
  quad([-w, floor, zMin, 0.08], [w, floor, zMin, 0.08], [w, floor, zMax, 0.08], [-w, floor, zMax, 0.08]);
  // Tray of the battery
  const [sx, sy, sz] = shelf;
  quad([sx - 0.13, sy, sz - 0.1, 0.4], [sx + 0.13, sy, sz - 0.1, 0.4], [sx + 0.13, sy, sz + 0.1, 0.4], [sx - 0.13, sy, sz + 0.1, 0.4]);
  quad([sx - 0.13, sy, sz - 0.1, 0.4], [sx - 0.13, sy, sz + 0.1, 0.4], [sx - 0.13, sy - 0.05, sz + 0.1, 0.3], [sx - 0.13, sy - 0.05, sz - 0.1, 0.3]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

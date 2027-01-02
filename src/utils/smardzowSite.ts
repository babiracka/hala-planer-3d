import type { WallBox2D } from './geometry';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';

/**
 * Real-world layout of the walled industrial estate in Smardzów around our hall, in hall coordinates
 * (1 unit = 1 m). Source: OpenStreetMap footprints (EGiB/BDOT) cross-checked against satellite imagery
 * (Esri World Imagery, Dec 2026), transformed into the hall frame:
 *   -X = North, +X = South, -Z = East, +Z = West, origin = inner NW corner of our hall.
 * The estate grid is rotated ~2.7° from true north; all buildings are within ±1° of the hall axes,
 * so they are kept axis-aligned (render == collision AABB).
 */

export type Point2 = [number, number]; // [x, z]

export type RoofStyle = 'gable' | 'segmented';

export interface SiteBuilding {
  name: string;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  wallHeight: number;
  ridgeHeight: number;
  /** Ridge direction for 'gable'; long axis along which transverse gables repeat for 'segmented' */
  ridgeAlong: 'x' | 'z';
  roof: RoofStyle;
  wallColor: string;
  roofColor: string;
}

/** Drivable bounds: whole walled estate, the public road south of it and the field beyond */
export const SITE_BOUNDS = {
  X_MIN: -215.0,
  X_MAX: 235.0,
  Z_MIN: -450.0,
  Z_MAX: 318.0,
} as const;

/** Neighbouring buildings at yard level (our own long hall is modelled separately in ExteriorYard / geometry) */
const ESTATE_BUILDINGS: SiteBuilding[] = [
  // Large dark-grey hall across the north concrete lane (two adjoining parts)
  { name: 'Hala NE (część zachodnia)', xMin: -55.0, xMax: -36.1, zMin: -52.8, zMax: -13.5, wallHeight: 6.0, ridgeHeight: 2.2, ridgeAlong: 'z', roof: 'gable', wallColor: '#cbd1d8', roofColor: '#50565f' },
  { name: 'Hala NE (część wschodnia)', xMin: -36.1, xMax: -15.7, zMin: -52.8, zMax: -13.5, wallHeight: 6.0, ridgeHeight: 2.2, ridgeAlong: 'z', roof: 'gable', wallColor: '#cbd1d8', roofColor: '#50565f' },
  // Pair of halls at the far north-east corner of the estate
  { name: 'Hala północno-wschodnia A', xMin: -183.1, xMax: -163.0, zMin: -52.2, zMax: -12.0, wallHeight: 5.6, ridgeHeight: 2.0, ridgeAlong: 'z', roof: 'gable', wallColor: '#cfd4da', roofColor: '#4b515b' },
  { name: 'Hala północno-wschodnia B', xMin: -164.2, xMax: -143.5, zMin: -52.4, zMax: -12.3, wallHeight: 5.6, ridgeHeight: 2.0, ridgeAlong: 'z', roof: 'gable', wallColor: '#cfd4da', roofColor: '#4b515b' },
  // Long N-S warehouses with rows of small transverse gables (the striped roofs on the satellite photo)
  { name: 'Magazyn segmentowy wschodni (płd.)', xMin: -95.4, xMax: -15.6, zMin: 15.7, zMax: 35.5, wallHeight: 4.2, ridgeHeight: 1.3, ridgeAlong: 'x', roof: 'segmented', wallColor: '#d5d9df', roofColor: '#7c838b' },
  { name: 'Magazyn segmentowy wschodni (płn.)', xMin: -170.1, xMax: -95.4, zMin: 16.6, zMax: 36.7, wallHeight: 4.2, ridgeHeight: 1.3, ridgeAlong: 'x', roof: 'segmented', wallColor: '#d5d9df', roofColor: '#7c838b' },
  { name: 'Magazyn segmentowy zachodni', xMin: -169.4, xMax: -15.0, zMin: 70.9, zMax: 91.6, wallHeight: 4.2, ridgeHeight: 1.3, ridgeAlong: 'x', roof: 'segmented', wallColor: '#d5d9df', roofColor: '#7c838b' },
  { name: 'Magazyn segmentowy północny', xMin: -178.4, xMax: -99.4, zMin: 168.1, zMax: 182.5, wallHeight: 4.0, ridgeHeight: 1.2, ridgeAlong: 'x', roof: 'segmented', wallColor: '#d5d9df', roofColor: '#7c838b' },
  // North-west part of the estate
  { name: 'Hala magazynowa północno-zachodnia', xMin: -185.4, xMax: -94.8, zMin: 198.5, zMax: 223.6, wallHeight: 6.2, ridgeHeight: 2.4, ridgeAlong: 'x', roof: 'gable', wallColor: '#d3d7dc', roofColor: '#6b7178' },
  { name: 'Wiata przy hali NW', xMin: -198.7, xMax: -185.4, zMin: 198.9, zMax: 223.6, wallHeight: 4.0, ridgeHeight: 1.0, ridgeAlong: 'z', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5a6068' },
  { name: 'Hala warsztatowa A', xMin: -156.7, xMax: -143.0, zMin: 110.3, zMax: 147.1, wallHeight: 4.4, ridgeHeight: 1.8, ridgeAlong: 'z', roof: 'gable', wallColor: '#d2d6db', roofColor: '#3f454d' },
  { name: 'Hala warsztatowa B', xMin: -132.6, xMax: -122.8, zMin: 110.6, zMax: 144.3, wallHeight: 4.2, ridgeHeight: 1.6, ridgeAlong: 'z', roof: 'gable', wallColor: '#d2d6db', roofColor: '#3f454d' },
  { name: 'Hala warsztatowa C', xMin: -100.9, xMax: -87.7, zMin: 96.7, zMax: 139.4, wallHeight: 4.6, ridgeHeight: 1.8, ridgeAlong: 'z', roof: 'gable', wallColor: '#d0d5da', roofColor: '#555b63' },
  { name: 'Hala długa (zachód)', xMin: -46.8, xMax: -32.8, zMin: 109.2, zMax: 179.7, wallHeight: 4.4, ridgeHeight: 1.6, ridgeAlong: 'z', roof: 'gable', wallColor: '#cfd4da', roofColor: '#2f343b' },
  { name: 'Hala przy parkingu (zachód)', xMin: -82.2, xMax: -64.0, zMin: 181.1, zMax: 218.5, wallHeight: 4.8, ridgeHeight: 1.8, ridgeAlong: 'z', roof: 'gable', wallColor: '#d0d5da', roofColor: '#3b4048' },
  // South-west: two-storey office building in the wooded corner + gatehouse at the main entrance
  { name: 'Biurowiec', xMin: -14.5, xMax: 12.5, zMin: 127.0, zMax: 147.3, wallHeight: 6.4, ridgeHeight: 2.6, ridgeAlong: 'x', roof: 'gable', wallColor: '#e6e1d8', roofColor: '#4a4f57' },
  { name: 'Portiernia', xMin: 12.2, xMax: 19.1, zMin: 83.6, zMax: 93.3, wallHeight: 3.0, ridgeHeight: 0.9, ridgeAlong: 'z', roof: 'gable', wallColor: '#d8dde3', roofColor: '#464c56' },
  // Small utility buildings
  { name: 'Łącznik magazynów', xMin: -95.3, xMax: -89.7, zMin: 36.7, zMax: 55.7, wallHeight: 3.4, ridgeHeight: 0.8, ridgeAlong: 'z', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5d636b' },
  { name: 'Budynek gospodarczy 1', xMin: -101.5, xMax: -95.3, zMin: 36.7, zMax: 44.5, wallHeight: 3.4, ridgeHeight: 0.9, ridgeAlong: 'z', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5d636b' },
  { name: 'Budynek gospodarczy 2', xMin: -89.7, xMax: -83.8, zMin: 35.5, zMax: 44.1, wallHeight: 3.4, ridgeHeight: 0.9, ridgeAlong: 'z', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5d636b' },
  { name: 'Budynek gospodarczy 3', xMin: -102.0, xMax: -91.0, zMin: 3.7, zMax: 15.7, wallHeight: 3.8, ridgeHeight: 1.0, ridgeAlong: 'z', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5d636b' },
  { name: 'Budynek gospodarczy 4', xMin: -105.6, xMax: -81.8, zMin: -5.6, zMax: 3.7, wallHeight: 4.2, ridgeHeight: 1.2, ridgeAlong: 'x', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5d636b' },
  { name: 'Budynek gospodarczy 5', xMin: -139.9, xMax: -133.0, zMin: 6.1, zMax: 16.6, wallHeight: 3.6, ridgeHeight: 1.0, ridgeAlong: 'z', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5d636b' },
  { name: 'Budynek gospodarczy 6', xMin: -94.1, xMax: -88.5, zMin: 91.6, zMax: 96.7, wallHeight: 3.2, ridgeHeight: 0.8, ridgeAlong: 'z', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5d636b' },
  { name: 'Budynek gospodarczy 7', xMin: -94.9, xMax: -89.5, zMin: 60.3, zMax: 70.9, wallHeight: 3.4, ridgeHeight: 0.9, ridgeAlong: 'z', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5d636b' },
  { name: 'Wiata przy silosach 1', xMin: -87.0, xMax: -79.1, zMin: -26.4, zMax: -17.9, wallHeight: 4.0, ridgeHeight: 0.8, ridgeAlong: 'z', roof: 'gable', wallColor: '#bfc5cc', roofColor: '#5d636b' },
  { name: 'Wiata przy silosach 2', xMin: -94.8, xMax: -87.0, zMin: -26.3, zMax: -17.8, wallHeight: 4.0, ridgeHeight: 0.8, ridgeAlong: 'z', roof: 'gable', wallColor: '#bfc5cc', roofColor: '#5d636b' },
  { name: 'Altana', xMin: -43.9, xMax: -37.8, zMin: 204.4, zMax: 208.0, wallHeight: 2.8, ridgeHeight: 0.8, ridgeAlong: 'x', roof: 'gable', wallColor: '#c9ced4', roofColor: '#5d636b' },
];

/** With haliniarstwo on, these are enterable rented halls instead (haliniarstwo/properties.ts and walls.ts) */
const RENTED_OUT = ['Hala warsztatowa A', 'Hala warsztatowa B', 'Hala warsztatowa C', 'Hala przy parkingu (zachód)'];
export const SITE_BUILDINGS: SiteBuilding[] = isHaliniarstwoOn() ? ESTATE_BUILDINGS.filter((b) => !RENTED_OUT.includes(b.name)) : ESTATE_BUILDINGS;

/** Round footprints from OSM: two tall silos by the north-east sheds and three low tanks in the north scrub */
export const SITE_SILOS: Array<{ name: string; x: number; z: number; r: number; h: number }> = [
  { name: 'Silos 1', x: -90.0, z: -29.6, r: 3.1, h: 11.0 },
  { name: 'Silos 2', x: -90.3, z: -37.5, r: 3.1, h: 11.0 },
  { name: 'Zbiornik 1', x: -182.2, z: 116.1, r: 3.9, h: 4.2 },
  { name: 'Zbiornik 2', x: -181.7, z: 128.9, r: 3.9, h: 4.2 },
  { name: 'Zbiornik 3', x: -182.4, z: 143.4, r: 3.9, h: 4.2 },
];

/** Precast concrete perimeter wall (OSM barrier=wall), closed polygon around the estate */
export const ESTATE_POLYGON: Point2[] = [
  [26.4, 235.7], [17.4, 237.0], [-87.3, 235.3], [-94.6, 235.2], [-184.3, 233.6], [-187.6, 233.5],
  [-187.7, 234.8], [-211.0, 234.6], [-212.7, 73.0], [-212.9, 0.7], [-213.5, -88.7], [-135.5, -89.5],
  [-49.8, -90.7], [55.6, -91.4], [52.3, -61.2], [42.8, 21.6], [34.9, 90.1], [22.1, 89.0],
  [21.9, 99.6], [21.5, 109.8], [33.1, 110.2], [29.4, 156.1],
];

/** Main entrance gate: opening in the recessed wall segment at X ≈ 22, where the access road comes in */
export const SITE_GATE = { x: 22.0, zMin: 94.5, zMax: 104.5 } as const;

/** Open sliding gate leaf parked inside the wall, east of the opening (drawn and collided from these dimensions) */
export const SITE_GATE_LEAF = {
  xMin: SITE_GATE.x - 0.39,
  xMax: SITE_GATE.x - 0.31,
  zMin: SITE_GATE.zMin - (SITE_GATE.zMax - SITE_GATE.zMin) - 0.2,
  zMax: SITE_GATE.zMin - 0.2,
  height: 1.9,
} as const;

export const WALL_HEIGHT = 2.2;
export const WALL_THICKNESS = 0.22;

/** Wall polylines with the gate opening removed */
export const SITE_WALL_LINES: Point2[][] = [
  [[21.97, 104.5], [21.5, 109.8], [33.1, 110.2], [29.4, 156.1], [26.4, 235.7], [17.4, 237.0], [-87.3, 235.3],
    [-94.6, 235.2], [-184.3, 233.6], [-187.6, 233.5], [-187.7, 234.8], [-211.0, 234.6], [-212.7, 73.0],
    [-212.9, 0.7], [-213.5, -88.7], [-135.5, -89.5], [-49.8, -90.7], [55.6, -91.4], [52.3, -61.2],
    [42.8, 21.6], [34.9, 90.1], [22.1, 89.0], [22.0, 94.5]],
];

export type GroundKind = 'grass' | 'scrub' | 'dirt';

/** Unpaved areas inside the wall (everything else inside ESTATE_POLYGON is poured concrete,
 *  incl. the 5 m service path along the east end of our building, Z = -61..-66.5) */
export const SITE_GREEN: Array<{ name: string; kind: GroundKind; pts: Point2[]; treesPer100m2: number }> = [
  {
    name: 'Pas zarośli przy murze północnym',
    kind: 'scrub',
    pts: [[-213.4, -88.0], [-191.0, -88.0], [-191.0, 98.0], [-176.0, 98.0], [-176.0, 158.0], [-201.0, 158.0], [-201.0, 234.0], [-210.8, 234.0], [-212.6, 73.0], [-212.8, 0.7]],
    treesPer100m2: 0.55,
  },
  {
    name: 'Zarośla wschodnie',
    kind: 'scrub',
    pts: [[-191.0, -56.0], [-140.0, -56.0], [-140.0, -16.0], [-62.0, -16.0], [-62.0, -55.0], [-3.0, -55.0], [-3.0, -66.5], [52.5, -66.5], [55.0, -90.8], [-49.8, -90.1], [-135.5, -88.9], [-191.0, -88.6]],
    treesPer100m2: 0.5,
  },
  {
    name: 'Pas drzew za halą (południe)',
    kind: 'scrub',
    pts: [[24.5, -61.2], [52.0, -61.2], [42.5, 21.6], [34.6, 89.5], [22.1, 88.5], [14.0, 88.0], [14.0, 30.0], [24.5, 30.0]],
    treesPer100m2: 1.6,
  },
  {
    name: 'Lasek z biurowcem (południowy zachód)',
    kind: 'grass',
    pts: [[-60.0, 235.0], [-60.0, 182.0], [-32.0, 182.0], [-32.0, 106.0], [21.4, 106.0], [21.4, 110.3], [32.6, 110.7], [28.9, 156.1], [25.9, 235.2], [17.4, 236.5]],
    treesPer100m2: 0.75,
  },
  {
    name: 'Pas zieleni przy murze zachodnim',
    kind: 'grass',
    pts: [[-201.0, 228.0], [-100.0, 228.0], [-100.0, 219.5], [-60.0, 219.5], [-60.0, 235.0], [-87.3, 234.8], [-187.7, 234.3], [-201.0, 234.2]],
    treesPer100m2: 0.6,
  },
  { name: 'Trawnik przy magazynie wschodnim', kind: 'grass', pts: [[-88.0, 1.0], [-18.0, 1.0], [-18.0, 14.8], [-88.0, 14.8]], treesPer100m2: 0 },
  { name: 'Trawnik przy magazynie zachodnim', kind: 'grass', pts: [[-87.0, 100.5], [-22.0, 100.5], [-22.0, 108.0], [-34.0, 108.0], [-50.0, 112.0], [-87.0, 112.0]], treesPer100m2: 0 },
  { name: 'Trawnik przy hali warsztatowej C', kind: 'grass', pts: [[-80.0, 122.0], [-63.0, 122.0], [-63.0, 152.0], [-80.0, 152.0]], treesPer100m2: 0 },
  { name: 'Trawnik przy parkingu', kind: 'grass', pts: [[-93.0, 158.0], [-64.0, 158.0], [-64.0, 166.5], [-93.0, 166.5]], treesPer100m2: 0 },
  { name: 'Plac składowy (grunt)', kind: 'dirt', pts: [[-152.0, 40.0], [-132.0, 40.0], [-132.0, 56.0], [-152.0, 56.0]], treesPer100m2: 0 },
];

/** Dirt track through the eastern scrub (OSM highway=track) */
export const SITE_TRACK: Point2[] = [
  [-8.8, -62.0], [-8.8, -67.3], [-17.2, -67.7], [-80.4, -67.5], [-108.2, -66.2], [-113.6, -61.0], [-115.9, -52.8], [-117.3, -23.3], [-117.5, -15.0],
];

/** Mikołaja Reja (powiat road 1938D), asphalt, ~7 m wide, runs along the south of the estate */
export const SITE_ROAD: Point2[] = [
  [33.9, 270.0], [34.6, 242.3], [36.4, 170.3], [40.1, 123.4], [42.2, 100.5], [45.0, 76.0], [63.3, -80.1], [65.2, -95.1], [66.5, -105.5], [86.4, -263.1], [102.6, -388.6], [107.2, -424.6], [111.0, -470.0],
];
export const SITE_ROAD_WIDTH = 7.0;

/** Asphalt cycle path between the estate wall and the road */
export const SITE_BIKE_PATH: Point2[] = [
  [59.6, -112.0], [58.4, -96.0], [51.3, -33.2], [40.0, 68.9], [36.3, 100.4], [35.4, 110.3], [32.9, 142.0], [31.6, 157.5], [30.7, 172.4], [29.1, 215.3], [28.6, 250.0],
];
export const SITE_BIKE_PATH_WIDTH = 3.0;

/** Access road from Mikołaja Reja through the gate (outside part only; inside is the concrete yard) */
export const SITE_GATE_ROAD: Point2[] = [
  [42.2, 100.5], [36.3, 100.4], [21.0, 99.6],
];
export const SITE_GATE_ROAD_WIDTH = 9.0;

/** Paved entrance recess in front of the gate (between the wall notch and the bike path) */
export const SITE_GATE_APRON: Point2[] = [[22.1, 89.0], [34.9, 90.1], [33.1, 110.2], [21.5, 109.8]];

/** Tilled field south of the road-side tree row */
export const SITE_FIELD: Point2[] = [
  [120.0, -480.0], [116.2, -424.6], [111.6, -388.6], [95.4, -263.1], [79.0, -150.0], [72.8, -92.1], [63.9, -19.9], [54.4, 68.7], [47.2, 130.7], [45.4, 156.3], [43.4, 215.0], [43.0, 278.0], [300.0, 278.0], [300.0, -480.0],
];

/** Road-side tree rows (OSM natural=tree_row) and tree belts outside the wall */
const TREE_ROWS: Array<{ pts: Point2[]; spacing: number }> = [
  { pts: [[115.5, -460.0], [111.2, -388.6], [95.0, -263.1], [78.5, -150.0], [70.8, -92.1], [61.9, -19.9], [52.4, 68.7], [45.2, 130.7], [43.4, 156.3], [41.4, 215.0], [41.0, 248.2]], spacing: 9 },
  { pts: [[-212.0, 243.0], [20.0, 243.5]], spacing: 7 },
  { pts: [[-219.5, -95.0], [-219.0, 238.0]], spacing: 8 },
];

export interface SiteTree {
  pos: [number, number, number];
  scale: number;
  shade: string;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pointInPolygon(x: number, z: number, poly: Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function polygonArea(poly: Point2[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  }
  return Math.abs(a) / 2;
}

export function distToPolyline(x: number, z: number, line: ReadonlyArray<readonly [number, number]>): number {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i];
    const [bx, bz] = line[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return best;
}

const SHADES = ['#3c6833', '#355c2d', '#416f37', '#345a2b', '#427038', '#38632f', '#447239', '#305729'];
const SCRUB_SHADES = ['#5b6b3a', '#4f6232', '#66713f', '#56663a'];

/** Hall pad (our long building) and ramp footprint that trees must keep clear of */
const OWN_BUILDING_BOX = { xMin: -4.0, xMax: 25.0, zMin: -62.0, zMax: 30.5 };

function clearOfStructures(x: number, z: number, margin: number): boolean {
  const boxes = [...SITE_BUILDINGS, OWN_BUILDING_BOX];
  for (const b of boxes) {
    if (x > b.xMin - margin && x < b.xMax + margin && z > b.zMin - margin && z < b.zMax + margin) return false;
  }
  for (const s of SITE_SILOS) {
    if (Math.hypot(x - s.x, z - s.z) < s.r + margin) return false;
  }
  for (const line of SITE_WALL_LINES) {
    if (distToPolyline(x, z, line) < 1.4) return false;
  }
  if (distToPolyline(x, z, SITE_TRACK) < 3.2) return false;
  return true;
}

/** Deterministic tree & bush placement (same layout for every player in multiplayer) */
function generateTrees(): SiteTree[] {
  const rand = mulberry32(51029821);
  const trees: SiteTree[] = [];

  for (const area of SITE_GREEN) {
    if (area.treesPer100m2 <= 0) continue;
    const target = Math.round((polygonArea(area.pts) / 100) * area.treesPer100m2);
    const xs = area.pts.map((p) => p[0]);
    const zs = area.pts.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const z0 = Math.min(...zs);
    const z1 = Math.max(...zs);
    let placed = 0;
    for (let attempt = 0; attempt < target * 12 && placed < target; attempt++) {
      const x = x0 + rand() * (x1 - x0);
      const z = z0 + rand() * (z1 - z0);
      if (!pointInPolygon(x, z, area.pts) || !clearOfStructures(x, z, 2.2)) continue;
      if (trees.some((t) => Math.abs(t.pos[0] - x) < 2.6 && Math.abs(t.pos[2] - z) < 2.6)) continue;
      const bush = area.kind === 'scrub' && rand() < 0.45;
      trees.push({
        pos: [Math.round(x * 10) / 10, 0, Math.round(z * 10) / 10],
        scale: bush ? 0.55 + rand() * 0.35 : 1.25 + rand() * 0.6,
        shade: bush ? SCRUB_SHADES[Math.floor(rand() * SCRUB_SHADES.length)] : SHADES[Math.floor(rand() * SHADES.length)],
      });
      placed++;
    }
  }

  for (const row of TREE_ROWS) {
    for (let i = 0; i < row.pts.length - 1; i++) {
      const [ax, az] = row.pts[i];
      const [bx, bz] = row.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.floor(len / row.spacing));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const tx = ax + (bx - ax) * t;
        const tz = az + (bz - az) * t;
        trees.push({
          pos: [Math.round((ax + (bx - ax) * t + (rand() - 0.5)) * 10) / 10, 0, Math.round((az + (bz - az) * t) * 10) / 10],
          scale: 1.45 + rand() * 0.45,
          shade: SHADES[Math.floor(rand() * SHADES.length)],
        });
      }
    }
  }
  return trees;
}

export const SITE_TREES: SiteTree[] = generateTrees();

function inBounds(x: number, z: number, pad = 0): boolean {
  return x > SITE_BOUNDS.X_MIN - pad && x < SITE_BOUNDS.X_MAX + pad && z > SITE_BOUNDS.Z_MIN - pad && z < SITE_BOUNDS.Z_MAX + pad;
}

/** Split each wall polyline into short pieces so their AABBs hug the (slightly diagonal) wall */
function wallObstacles(): WallBox2D[] {
  const out: WallBox2D[] = [];
  const half = WALL_THICKNESS / 2 + 0.05;
  for (const line of SITE_WALL_LINES) {
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      const minor = Math.min(Math.abs(bx - ax), Math.abs(bz - az));
      const pieces = Math.max(1, Math.ceil(minor / 0.8));
      for (let k = 0; k < pieces; k++) {
        const t0 = k / pieces;
        const t1 = (k + 1) / pieces;
        const x0 = ax + (bx - ax) * t0;
        const x1 = ax + (bx - ax) * t1;
        const z0 = az + (bz - az) * t0;
        const z1 = az + (bz - az) * t1;
        out.push({
          xMin: Math.min(x0, x1) - half,
          xMax: Math.max(x0, x1) + half,
          zMin: Math.min(z0, z1) - half,
          zMax: Math.max(z0, z1) + half,
          name: 'Mur ogrodzenia',
        });
      }
    }
  }
  return out;
}

/** Conservatively cover a round footprint with horizontal AABB slices: each slice takes the circle's widest
 *  half-width within it, so the cylinder never pokes out, while corners overshoot by at most ~0.6 m
 *  (a single bounding square overshoots by 1.6 m) */
function circleObstacles(x: number, z: number, r: number, name: string, slices = 12): WallBox2D[] {
  const out: WallBox2D[] = [];
  const h = (2 * r) / slices;
  for (let i = 0; i < slices; i++) {
    const z0 = -r + i * h;
    const z1 = z0 + h;
    const nearest = z0 <= 0 && z1 >= 0 ? 0 : Math.min(Math.abs(z0), Math.abs(z1));
    const hw = Math.sqrt(Math.max(0, r * r - nearest * nearest));
    out.push({ xMin: x - hw, xMax: x + hw, zMin: z + z0, zMax: z + z0 + h, name });
  }
  return out;
}

/** Every solid site object a car or walking player can bump into */
export const SITE_OBSTACLES: WallBox2D[] = [
  ...SITE_BUILDINGS.map((b) => ({ xMin: b.xMin, xMax: b.xMax, zMin: b.zMin, zMax: b.zMax, name: b.name })),
  ...SITE_SILOS.flatMap((s) => circleObstacles(s.x, s.z, s.r, s.name)),
  ...wallObstacles(),
  { xMin: SITE_GATE_LEAF.xMin, xMax: SITE_GATE_LEAF.xMax, zMin: SITE_GATE_LEAF.zMin, zMax: SITE_GATE_LEAF.zMax, name: 'Skrzydło bramy' },
  ...SITE_TREES.filter((t) => inBounds(t.pos[0], t.pos[2], 1)).map((t) => {
    const r = 0.22 * t.scale + 0.05;
    return { xMin: t.pos[0] - r, xMax: t.pos[0] + r, zMin: t.pos[2] - r, zMax: t.pos[2] + r, name: 'Drzewo' };
  }),
];

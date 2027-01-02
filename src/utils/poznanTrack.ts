/**
 * Tor Poznań (Przeźmierowo): the 4,083 km car circuit at 1:1 scale, in its real place (city/poznanSite.ts) with the
 * real surroundings around it (public/city/poznan).
 *
 * The centreline is our own hand-placed point list, eyeballed from a public map view (corner order, names,
 * gravel traps and pit side as on OpenStreetMap, © OpenStreetMap contributors), smoothed and scaled to the
 * published lap length. Published data: 4083 m, 12 m wide, driven clockwise.
 * Compass as in the rest of the world (-X = North, -Z = East), turned by 2° so the start straight is parallel to Z.
 *
 * Everything (surface, barriers, lap gates, meshes) is derived from the centreline. No imports
 * from geometry / surfaces, which call into this one.
 */
import { POZNAN_ACCESS_OFFSETS, POZNAN_ORIGIN, POZNAN_PLATE } from '../city/poznanSite.ts';
import { kartGroundAt, kartKerbLift, kartTyres, kerbRise, POZNAN_KART, type KartProjection } from './kartLine';
import {
  LineIndex, makeBarrierSet, pushOutOfBarriers, resample, resolveSegmentBarriers, SegmentGrid, type BarrierCar, type SegmentBarrier,
} from './segmentBarriers';

export const POZNAN_LAP_LENGTH = 4083;
export const POZNAN_HALF_WIDTH = 6;

/** The circuit's own ground (world X/Z); the city tiles carry on right at its edge */
export const POZNAN_BOUNDS = { X_MIN: POZNAN_PLATE[0], X_MAX: POZNAN_PLATE[2], Z_MIN: POZNAN_PLATE[1], Z_MAX: POZNAN_PLATE[3] } as const;

export function isInPoznan(x: number, z: number): boolean {
  return x >= POZNAN_BOUNDS.X_MIN && x <= POZNAN_BOUNDS.X_MAX && z >= POZNAN_BOUNDS.Z_MIN && z <= POZNAN_BOUNDS.Z_MAX;
}

/** Hand-placed points [east, south] in sketch units, in driving order from the start straight */
const SKETCH: ReadonlyArray<readonly [number, number]> = [
  // Prosta startowa
  [700, 248.2], [760, 250.4], [820, 252.5], [890, 255],
  // Zakręt 1 (Duża patelnia)
  [945, 258], [985, 264], [1010, 275], [1030, 293], [1044, 318], [1050, 345], [1047, 370], [1036, 391], [1018, 407],
  [990, 418], [950, 424], [900, 428], [860, 429],
  // Zakręt 2
  [825, 428], [795, 420], [760, 406], [715, 388], [670, 370], [620, 354],
  // Zakręt 3 (Sławińskiego)
  [590, 347], [570, 346], [554, 352], [547, 365], [549, 382], [558, 410], [570, 447], [583, 484],
  // Zakręt 4, 5
  [592, 508], [600, 525], [612, 537], [628, 543], [645, 540], [662, 531], [685, 516], [712, 502], [740, 493], [770, 490],
  [810, 491], [860, 494], [900, 497], [950, 499],
  // Zakręt 6
  [990, 500], [1012, 505], [1026, 518], [1033, 535], [1030, 553], [1018, 568], [1000, 580], [975, 597],
  // Zakręt 7, 8
  [950, 614], [932, 628], [922, 645], [918, 670], [916, 700], [913, 725], [905, 742], [890, 753], [870, 758], [840, 757],
  [800, 752], [760, 747],
  // Zakręt 9, 10
  [725, 744], [695, 740], [670, 728], [650, 711], [630, 688], [610, 664], [590, 645], [570, 634], [550, 631], [525, 636],
  [490, 647], [450, 658],
  // Zakręt 11, 12, 13
  [415, 670], [398, 680], [382, 694], [365, 706], [345, 711], [325, 708], [307, 698], [295, 682], [291, 660], [293, 635],
  [302, 590], [314, 530], [327, 470], [340, 410],
  // Zakręt 14
  [352, 355], [361, 315], [372, 285], [388, 262], [410, 246], [440, 239.5], [480, 240.4], [540, 242.5], [620, 245.3],
];
const SKETCH_ORIGIN = [670, 247] as const;
const SKETCH_TURN = -Math.atan2(16, 450);
const ORIGIN_X = POZNAN_ORIGIN.x;
const ORIGIN_Z = POZNAN_ORIGIN.z;

/** Centreline samples (~6 m apart) */
export const POZNAN_N = 680;
export const POZNAN_STEP = POZNAN_LAP_LENGTH / POZNAN_N;
export interface PoznanLine {
  x: Float64Array;
  z: Float64Array;
  /** Unit driving direction */
  tx: Float64Array;
  tz: Float64Array;
  /** Curvature (1/m), positive = right-hand corner */
  k: Float64Array;
}

function resampleClosed(px: number[], pz: number[], n: number): { x: number[]; z: number[]; length: number } {
  const m = px.length;
  const cum = [0];
  for (let i = 0; i < m; i++) cum.push(cum[i] + Math.hypot(px[(i + 1) % m] - px[i], pz[(i + 1) % m] - pz[i]));
  const x: number[] = [];
  const z: number[] = [];
  let seg = 0;
  for (let i = 0; i < n; i++) {
    const s = (cum[m] * i) / n;
    while (cum[seg + 1] < s) seg++;
    const t = (s - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    x.push(px[seg] + (px[(seg + 1) % m] - px[seg]) * t);
    z.push(pz[seg] + (pz[(seg + 1) % m] - pz[seg]) * t);
  }
  return { x, z, length: cum[m] };
}

/** Metres per sketch unit after fitting the published length (sanity check against the map's scale: ~1.46) */
export let poznanSketchScale = 0;

function buildLine(): PoznanLine {
  const c = Math.cos(SKETCH_TURN);
  const s = Math.sin(SKETCH_TURN);
  const m = SKETCH.length;
  const wx: number[] = [];
  const wz: number[] = [];
  for (let i = 0; i < m; i++) {
    // Uniform Catmull-Rom through the hand-placed points
    const p = [-1, 0, 1, 2].map((o) => SKETCH[(i + o + m) % m]);
    for (let j = 0; j < 12; j++) {
      const t = j / 12;
      const at = (a: 0 | 1) =>
        0.5 * (2 * p[1][a] + (p[2][a] - p[0][a]) * t + (2 * p[0][a] - 5 * p[1][a] + 4 * p[2][a] - p[3][a]) * t * t +
          (3 * p[1][a] - p[0][a] - 3 * p[2][a] + p[3][a]) * t * t * t);
      const e = at(0) - SKETCH_ORIGIN[0];
      const so = at(1) - SKETCH_ORIGIN[1];
      wx.push(e * s + so * c); // south -> +X
      wz.push(-(e * c - so * s)); // east -> -Z
    }
  }
  let r = resampleClosed(wx, wz, POZNAN_N);
  // Iron out the wobble of hand-placed points
  for (let pass = 0; pass < 14; pass++) {
    const avg = (a: number[]) => a.map((v, i) => 0.5 * v + 0.25 * (a[(i + 1) % POZNAN_N] + a[(i - 1 + POZNAN_N) % POZNAN_N]));
    r.x = avg(r.x);
    r.z = avg(r.z);
  }
  r = resampleClosed(r.x, r.z, POZNAN_N);
  const scale = POZNAN_LAP_LENGTH / r.length;
  poznanSketchScale = scale;

  const line: PoznanLine = {
    x: Float64Array.from(r.x, (v) => ORIGIN_X + v * scale),
    z: Float64Array.from(r.z, (v) => ORIGIN_Z + v * scale),
    tx: new Float64Array(POZNAN_N),
    tz: new Float64Array(POZNAN_N),
    k: new Float64Array(POZNAN_N),
  };
  for (let i = 0; i < POZNAN_N; i++) {
    const a = (i - 1 + POZNAN_N) % POZNAN_N;
    const b = (i + 1) % POZNAN_N;
    const dx = line.x[b] - line.x[a];
    const dz = line.z[b] - line.z[a];
    const l = Math.hypot(dx, dz) || 1;
    line.tx[i] = dx / l;
    line.tz[i] = dz / l;
  }
  const raw = new Float64Array(POZNAN_N);
  for (let i = 0; i < POZNAN_N; i++) {
    const a = (i - 1 + POZNAN_N) % POZNAN_N;
    const b = (i + 1) % POZNAN_N;
    raw[i] = (line.tx[a] * line.tz[b] - line.tz[a] * line.tx[b]) / (2 * POZNAN_STEP);
  }
  for (let i = 0; i < POZNAN_N; i++) {
    let sum = 0;
    for (let o = -2; o <= 2; o++) sum += raw[(i + o + POZNAN_N) % POZNAN_N];
    line.k[i] = sum / 5;
  }
  return line;
}

export const POZNAN_LINE = buildLine();
const L = POZNAN_LINE;
const wrap = (i: number) => ((i % POZNAN_N) + POZNAN_N) % POZNAN_N;

/** World point `d` metres to the right (negative: left) of sample i */
export function poznanOffset(i: number, d: number): [number, number] {
  const j = wrap(i);
  // Right of the driving direction, seen from above with -Z = East, +X = South
  return [L.x[j] - L.tz[j] * d, L.z[j] + L.tx[j] * d];
}

function sketchToWorld(east: number, south: number): [number, number] {
  const c = Math.cos(SKETCH_TURN);
  const s = Math.sin(SKETCH_TURN);
  const e = (east - SKETCH_ORIGIN[0]) * poznanSketchScale;
  const so = (south - SKETCH_ORIGIN[1]) * poznanSketchScale;
  return [ORIGIN_X + e * s + so * c, ORIGIN_Z - (e * c - so * s)];
}

/** Sample nearest to a sketch point */
function sampleAt(east: number, south: number): number {
  const [x, z] = sketchToWorld(east, south);
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < POZNAN_N; i++) {
    const d = (L.x[i] - x) ** 2 + (L.z[i] - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Spatial grid + projection onto the centreline
// ---------------------------------------------------------------------------

/** Projection reach: further away than this from the centreline is just meadow */
const REACH = 45;

const lineGrid = new SegmentGrid(POZNAN_N, (i) => [L.x[i], L.z[i], L.x[wrap(i + 1)], L.z[wrap(i + 1)]], REACH);

export interface PoznanProjection {
  /** Distance along the lap (m) from sample 0 */
  s: number;
  /** Signed distance from the centreline (m, right positive); Infinity when out of reach */
  d: number;
  i: number;
}

/** Nearest point of the centreline, written into `out` (no allocation) */
export function projectPoznan(x: number, z: number, out: PoznanProjection): PoznanProjection {
  let best = Infinity;
  out.d = Infinity;
  out.i = -1;
  const items = lineGrid.at(x, z);
  for (let n = 0; n < items.length; n++) {
    const i = items[n];
    const j = i + 1 === POZNAN_N ? 0 : i + 1;
    const dx = L.x[j] - L.x[i];
    const dz = L.z[j] - L.z[i];
    const px = x - L.x[i];
    const pz = z - L.z[i];
    const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz)));
    const ex = px - dx * t;
    const ez = pz - dz * t;
    const dsq = ex * ex + ez * ez;
    if (dsq < best) {
      best = dsq;
      out.i = i;
      out.s = (i + t) * POZNAN_STEP;
      out.d = Math.sqrt(dsq) * (dx * pz - dz * px >= 0 ? 1 : -1);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Start line, pit lane, paddock and buildings (the start straight runs along -Z at a constant X)
// ---------------------------------------------------------------------------

export const POZNAN_START_I = sampleAt(700, 248.2);
/** Lap distance of the start / finish line */
export const POZNAN_START_S = POZNAN_START_I * POZNAN_STEP;
const SX = L.x[POZNAN_START_I];
const SZ = L.z[POZNAN_START_I];
export const POZNAN_START = { x: SX, z: SZ } as const;

export const POZNAN_PIT_WIDTH = 8;
const PIT_X = SX + 17;
/** Pit lane centreline, entry to exit */
export const POZNAN_PIT_LANE: ReadonlyArray<readonly [number, number]> = [
  [SX + 3, SZ + 250], [SX + 5, SZ + 225], [SX + 13, SZ + 175], [PIT_X, SZ + 145], [PIT_X, SZ - 135],
  [SX + 13, SZ - 165], [SX + 5, SZ - 215], [SX + 3, SZ - 240],
];

export interface PoznanBox {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  name: string;
}
const box = (x0: number, x1: number, z0: number, z1: number, name: string): PoznanBox => ({
  xMin: SX + x0, xMax: SX + x1, zMin: SZ + z0, zMax: SZ + z1, name,
});

/** Paved paddock around the garages */
export const POZNAN_PADDOCK = box(13, 78, -125, 125, 'Padok');
export const POZNAN_PIT_BUILDING = box(28, 40, -88, 32, 'Tor Poznań — Boksy');
export const POZNAN_TOWER = box(28, 38, 36, 46, 'Tor Poznań — Wieża');
export const POZNAN_STAND = box(-46, -32, -60, 60, 'Tor Poznań — Trybuna');
export const POZNAN_BOARD = box(-29.6, -29, -92, -72, 'Tor Poznań — Tablica');
/** Start gantry posts, just off the asphalt */
export const POZNAN_GANTRY = [box(-8.6, -8.1, -0.25, 0.25, 'Bramownica'), box(8.1, 8.6, -0.25, 0.25, 'Bramownica')] as const;
export const POZNAN_BOXES: readonly PoznanBox[] = [
  POZNAN_PIT_BUILDING, POZNAN_TOWER, POZNAN_STAND, POZNAN_BOARD, ...POZNAN_GANTRY,
];

/**
 * The real way in: from the edge of the circuit's ground through a gap in the outer rail, level across the straight
 * between turns 13 and 14 (in reality on a viaduct) and through the infield to the paddock.
 */
export const POZNAN_ACCESS_HALF_WIDTH = 4;
export const POZNAN_ACCESS: ReadonlyArray<readonly [number, number]> = POZNAN_ACCESS_OFFSETS.map(([x, z]) => [ORIGIN_X + x, ORIGIN_Z + z] as const);
const accessIndex = new LineIndex(resample(POZNAN_ACCESS, 12));
/** Distance from the middle of the access road (Infinity when nowhere near) */
export function poznanAccessDistance(x: number, z: number): number {
  return accessIndex.distance(x, z);
}

const kartProj: KartProjection = { s: 0, d: 0, i: -1 };
/** Distance from the middle of the kart track (Infinity when nowhere near) */
const kartDistance = (x: number, z: number): number => Math.abs(POZNAN_KART.line.project(x, z, kartProj).d);

/** Painted starting grid: right / left of the centreline, metres behind the line */
export const POZNAN_GRID_SLOTS = Array.from({ length: 16 }, (_, i) => ({ d: i % 2 ? -3 : 3, back: 8 + i * 8 }));

// ---------------------------------------------------------------------------
// Kerbs, gravel traps, barriers
// ---------------------------------------------------------------------------

export const POZNAN_KERB_WIDTH = 1.2;
/** Bit 1: kerb on the right edge, bit 2: on the left edge (per sample) */
export const POZNAN_KERBS = new Uint8Array(POZNAN_N);
for (let i = 0; i < POZNAN_N; i++) {
  if (Math.abs(L.k[i]) < 1 / 170) continue;
  const inner = L.k[i] > 0 ? 1 : 2;
  POZNAN_KERBS[i] |= inner;
  // Exit kerb: outside, just after the corner opens
  if (Math.abs(L.k[wrap(i + 1)]) < 1 / 170) for (let o = -3; o < 7; o++) POZNAN_KERBS[wrap(i + o)] |= 3 - inner;
}

/** Gravel starts this far from the centreline, after a strip of grass */
export const POZNAN_GRAVEL_FROM = 8.5;
/** Outer edge of the gravel trap (0 = none), right and left */
export const POZNAN_GRAVEL = { right: new Float32Array(POZNAN_N), left: new Float32Array(POZNAN_N) };
/** Traps on the outside of these corners: from / to sketch points, side, how far out */
const TRAPS: ReadonlyArray<readonly [readonly [number, number], readonly [number, number], 'left' | 'right', number]> = [
  [[1010, 275], [1018, 407], 'left', 20], // 1
  [[600, 350], [560, 415], 'right', 27], // 3
  [[1012, 505], [1018, 568], 'left', 19], // 6
  [[913, 725], [860, 758], 'left', 20], // 8
  [[600, 654], [500, 644], 'right', 22], // 10
  [[372, 701], [291, 655], 'left', 24], // 12 and 13
  [[363, 308], [500, 241], 'left', 30], // 14
];
for (const [from, to, side, reach] of TRAPS) {
  const a = sampleAt(from[0], from[1]);
  const len = wrap(sampleAt(to[0], to[1]) - a);
  const arr = POZNAN_GRAVEL[side];
  for (let n = 0; n <= len; n++) {
    const taper = Math.min(1, Math.sin((Math.PI * n) / len) * 1.6);
    arr[wrap(a + n)] = POZNAN_GRAVEL_FROM + (reach - POZNAN_GRAVEL_FROM) * taper;
  }
}

const RAIL_OFFSET = 24;
function buildBarriers(): SegmentBarrier[] {
  const out: SegmentBarrier[] = [];
  const proj: PoznanProjection = { s: 0, d: 0, i: 0 };
  const inBox = (x: number, z: number, b: PoznanBox, m: number) =>
    x > b.xMin - m && x < b.xMax + m && z > b.zMin - m && z < b.zMax + m;
  for (const sign of [1, -1] as const) {
    const gravel = sign > 0 ? POZNAN_GRAVEL.right : POZNAN_GRAVEL.left;
    // Smooth offset: the rail steps back around the traps
    let off = Array.from({ length: POZNAN_N }, (_, i) => Math.max(RAIL_OFFSET, gravel[i] + 3));
    for (let p = 0; p < 6; p++) off = off.map((v, i) => Math.max(gravel[i] + 2, (off[wrap(i - 1)] + v + off[wrap(i + 1)]) / 3));
    const pts = off.map((o, i): [number, number] | null => {
      const [x, z] = poznanOffset(i, sign * o);
      projectPoznan(x, z, proj);
      // Folded inside a tight corner, or too close to another part of the lap
      if (Math.abs(proj.d) < o - 1.2) return null;
      // The paddock side of the start straight stays open
      if (sign > 0 && x < SX + 40 && Math.abs(z - SZ) < 262) return null;
      if (poznanAccessDistance(x, z) < POZNAN_ACCESS_HALF_WIDTH + 1.5) return null;
      // Open where the kart track leaves the circuit and comes back
      if (kartDistance(x, z) < POZNAN_KART.half + 2) return null;
      return POZNAN_BOXES.some((b) => inBox(x, z, b, 1)) ? null : [x, z];
    });
    for (let i = 0; i < POZNAN_N; i++) {
      const a = pts[i];
      const b = pts[wrap(i + 1)];
      if (!a || !b || Math.hypot(b[0] - a[0], b[1] - a[1]) > 14) continue;
      const tire = gravel[i] > 0 || L.k[i] * sign < -1 / 130;
      out.push({ x0: a[0], z0: a[1], x1: b[0], z1: b[1], r: tire ? 0.55 : 0.2, kind: tire ? 'tire' : 'rail', i, side: sign });
    }
  }
  // Concrete pit wall between the straight and the pit lane
  for (let z = -120; z < 120; z += 12) {
    out.push({ x0: SX + 10.5, z0: SZ + z, x1: SX + 10.5, z1: SZ + z + 12, r: 0.25, kind: 'wall', i: wrap(POZNAN_START_I - Math.round(z / POZNAN_STEP)) });
  }
  return out;
}
export const POZNAN_BARRIERS: readonly SegmentBarrier[] = buildBarriers();

/** Tyre walls outside the corners of the kart track */
export const POZNAN_KART_BARRIERS: readonly SegmentBarrier[] = (() => {
  const proj: PoznanProjection = { s: 0, d: 0, i: 0 };
  const { line, half } = POZNAN_KART;
  return kartTyres(line, half + 4, 0.5, 2, (x, z, i, side) => {
    let bend = 0;
    for (let o = -4; o <= 4; o++) bend += line.k[line.index(i + o)] / 9;
    return bend * side < -1 / 60 && Math.abs(projectPoznan(x, z, proj).d) > 27 && poznanAccessDistance(x, z) > POZNAN_ACCESS_HALF_WIDTH + 1.5;
  });
})();

/** Numbered boards at the 14 corners: outside of the entry, facing oncoming cars */
export const POZNAN_CORNER_SIGNS: ReadonlyArray<{ x: number; z: number; rotY: number; corner: number }> = (
  [[945, 258], [860, 429], [590, 347], [583, 484], [685, 516], [990, 500], [975, 597], [916, 700],
    [760, 747], [650, 711], [450, 658], [398, 680], [325, 708], [352, 355]] as const
).map(([e, s], n) => {
  const i = wrap(sampleAt(e, s) - 5);
  let ahead = 0;
  for (let o = 5; o < 20; o++) ahead += L.k[wrap(i + o)];
  const [x, z] = poznanOffset(i, ahead > 0 ? -12 : 12);
  return { x, z, rotY: Math.atan2(-L.tx[i], -L.tz[i]), corner: n + 1 };
});

export interface PoznanTree {
  x: number;
  z: number;
  scale: number;
  tone: number;
}
/** Woods as on the map, sketch ellipses: centre east / south, radii, number of trees */
const WOODS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [925, 340, 100, 58, 95], // inside turn 1
  [700, 430, 95, 48, 75], // inside turns 2 and 3
  [500, 512, 60, 38, 30],
  [405, 445, 40, 42, 20],
  [370, 600, 45, 45, 22],
  [510, 710, 115, 45, 70], // south of turns 10 to 12
  [500, 185, 170, 32, 70], // north of the start straight
  [860, 195, 200, 25, 50],
  [205, 600, 65, 150, 95], // west of the straight between 13 and 14
  [1110, 380, 45, 150, 60],
  [780, 545, 55, 28, 22],
];
function buildTrees(): PoznanTree[] {
  let seed = 4083;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const proj: PoznanProjection = { s: 0, d: 0, i: 0 };
  const out: PoznanTree[] = [];
  for (const [e, s, re, rs, count] of WOODS) {
    for (let n = 0; n < count; n++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand());
      const [x, z] = sketchToWorld(e + Math.cos(a) * r * re, s + Math.sin(a) * r * rs);
      const tree = { x, z, scale: 1.3 + rand() * 1.3, tone: rand() };
      const pad = POZNAN_PADDOCK;
      const nearPaddock = x > pad.xMin - 60 && x < pad.xMax + 8 && z > pad.zMin - 12 && z < pad.zMax + 12;
      // The woods around the circuit's ground are the city's
      if (!isInPoznan(x - 3, z - 3) || !isInPoznan(x + 3, z + 3)) continue;
      if (poznanAccessDistance(x, z) < 11 + tree.scale) continue;
      if (kartDistance(x, z) < POZNAN_KART.half + 9) continue;
      if (nearPaddock || Math.abs(projectPoznan(x, z, proj).d) < 34) continue;
      if (POZNAN_BOXES.some((b) => x > b.xMin - 8 && x < b.xMax + 8 && z > b.zMin - 8 && z < b.zMax + 8)) continue;
      if (out.some((t) => Math.hypot(t.x - x, t.z - z) < 5)) continue;
      out.push(tree);
    }
  }
  return out;
}
export const POZNAN_TREES: readonly PoznanTree[] = buildTrees();

/** Everything a car or a walker bumps into besides the buildings: barriers and tree trunks */
const COLLIDERS: readonly SegmentBarrier[] = [
  ...POZNAN_BARRIERS,
  ...POZNAN_KART_BARRIERS,
  ...POZNAN_TREES.map((t): SegmentBarrier => ({
    x0: t.x - 0.1, z0: t.z, x1: t.x + 0.1, z1: t.z, r: 0.2 * t.scale, kind: 'wall', i: 0,
  })),
];
export const POZNAN_COLLIDERS = makeBarrierSet(COLLIDERS);

// ---------------------------------------------------------------------------
// Surface
// ---------------------------------------------------------------------------

export type PoznanGround = 'asphalt' | 'kerb' | 'gravel' | 'concrete' | 'grass';
const surfProj: PoznanProjection = { s: 0, d: 0, i: 0 };

function onPitLane(x: number, z: number): boolean {
  if (x < SX - 2 || x > PIT_X + 5 || Math.abs(z - SZ) > 256) return false;
  const h = POZNAN_PIT_WIDTH / 2;
  for (let i = 0; i < POZNAN_PIT_LANE.length - 1; i++) {
    const [ax, az] = POZNAN_PIT_LANE[i];
    const [bx, bz] = POZNAN_PIT_LANE[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= h) return true;
  }
  return false;
}

/** What lies under a point of the region. Exact (no raster), a few segment tests per call */
export function poznanGroundAt(x: number, z: number): PoznanGround {
  const p = projectPoznan(x, z, surfProj);
  const a = Math.abs(p.d);
  if (a <= POZNAN_HALF_WIDTH) return 'asphalt';
  if (a <= POZNAN_HALF_WIDTH + POZNAN_KERB_WIDTH && POZNAN_KERBS[p.i] & (p.d > 0 ? 1 : 2)) return 'kerb';
  const kart = kartGroundAt(POZNAN_KART, x, z);
  if (kart) return kart;
  if (onPitLane(x, z) || poznanAccessDistance(x, z) <= POZNAN_ACCESS_HALF_WIDTH) return 'asphalt';
  const pad = POZNAN_PADDOCK;
  if (x > pad.xMin && x < pad.xMax && z > pad.zMin && z < pad.zMax) return 'concrete';
  if (a > POZNAN_GRAVEL_FROM && p.i >= 0 && a <= (p.d > 0 ? POZNAN_GRAVEL.right : POZNAN_GRAVEL.left)[p.i]) return 'gravel';
  return 'grass';
}

/** How high the kerb under a point is (m); none where the kart track leaves or joins */
export function poznanKerbLift(x: number, z: number): number {
  const p = projectPoznan(x, z, surfProj);
  const from = Math.abs(p.d) - POZNAN_HALF_WIDTH;
  const lift = POZNAN_KERBS[p.i] & (p.d > 0 ? 1 : 2) ? kerbRise(from, POZNAN_KERB_WIDTH) : 0;
  if (lift > 0) return kartDistance(x, z) < POZNAN_KART.half + 1 ? 0 : lift;
  // The kart track has no kerbs where the two are one
  return from <= 0 ? 0 : kartKerbLift(POZNAN_KART, x, z);
}

// ---------------------------------------------------------------------------
// Collisions
// ---------------------------------------------------------------------------

/** Push a circle (somebody on foot) out of buildings and barriers */
export function clampPoznanWalker(x: number, z: number, radius: number, out: [number, number]): [number, number] {
  out[0] = x;
  out[1] = z;
  pushOutOfBarriers(POZNAN_COLLIDERS, radius, out);
  let [px, pz] = out;
  for (const b of POZNAN_BOXES) {
    const cx = Math.max(b.xMin, Math.min(px, b.xMax));
    const cz = Math.max(b.zMin, Math.min(pz, b.zMax));
    const d = Math.hypot(px - cx, pz - cz);
    if (d >= radius) continue;
    if (d > 1e-6) {
      px = cx + ((px - cx) / d) * radius;
      pz = cz + ((pz - cz) / d) * radius;
    } else {
      const left = px - b.xMin;
      const right = b.xMax - px;
      const top = pz - b.zMin;
      const bottom = b.zMax - pz;
      const m = Math.min(left, right, top, bottom);
      if (m === left) px = b.xMin - radius;
      else if (m === right) px = b.xMax + radius;
      else if (m === top) pz = b.zMin - radius;
      else pz = b.zMax + radius;
    }
  }
  out[0] = px;
  out[1] = pz;
  return out;
}

/** Barriers and trees, for a driven car; the way since the last call is swept. Also counts just beyond the edge */
export function resolvePoznanBarriers(car: BarrierCar, prevX: number, prevZ: number, width: number, length: number): boolean {
  return resolveSegmentBarriers(POZNAN_COLLIDERS, car, prevX, prevZ, width, length);
}

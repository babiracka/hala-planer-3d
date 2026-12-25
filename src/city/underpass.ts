import { TILE_SIZE } from './tileFormat.ts';

/**
 * Streets that dive under the others. The tiles leave such tunnels out, so each one is listed here: the ground is cut
 * open along its ramps (`tileMesh.ts`), and physics finds its floor before anything else (`cityWorld.ts`).
 * Coordinates are those of the hall's map, axes from OpenStreetMap. No dependencies and only erasable TypeScript:
 * Node runs this file as is.
 */
interface Underpass {
  /** Middle of the carriageway: x, z ... */
  axis: readonly number[];
  /** Half of the width between the walls (m) */
  half: number;
  /** [metres along the axis, height above the yard of the hall]: outside the first and the last one the street is on the ground */
  floor: ReadonlyArray<readonly [number, number]>;
  /** Between these metres other streets run on top; without an end it leads into a car park (landmarks/cellarParks.ts) */
  cover: readonly [number, number];
  /** The ground is cut open further than that, up to here: a building stands over the slope, not a street */
  open?: number;
}

/** Plac Dominikański: both carriageways of the W-Z route under the square and its tram junction */
const TUNNELS: readonly Underpass[] = [
  {
    axis: [
      -8512.8, 2759.18, -8518.4, 2751.69, -8525.4, 2741.75, -8528.55, 2737.11, -8531.14, 2733.09, -8534.34, 2727.6, -8537.24, 2722.04, -8540.01, 2716.02,
      -8542.6, 2709.65, -8544.82, 2703.36, -8547.01, 2696.64, -8548.7, 2690.43, -8550.06, 2684.36, -8551.29, 2677.24, -8552.2, 2670.61, -8552.64, 2664.56,
      -8552.86, 2658.3, -8552.8, 2651.75, -8552.75, 2649.4, -8550.16, 2613.39, -8548.41, 2600.24, -8543.63, 2570.38, -8532.16, 2477.81, -8528.05, 2446.16,
    ],
    half: 3.4, floor: [[8, -11.08], [18, -11.08], [110, -15.9], [207, -15.9], [299, -9.66], [309, -9.57]], cover: [120.5, 199],
  },
  {
    axis: [
      -8549.5, 2443.44, -8559.17, 2519.92, -8563.57, 2557.53, -8570.2, 2605.99, -8572.36, 2627.34, -8572.9, 2646.13, -8572.64, 2652, -8572.45, 2657.12,
      -8571.95, 2662.45, -8571.29, 2668.05, -8570.64, 2672.71, -8569.42, 2679.6, -8568.1, 2685.7, -8566.71, 2691.32, -8565.04, 2697.21, -8563.31, 2702.82,
      -8561.32, 2708.6, -8559.13, 2714.23, -8556.75, 2720, -8554.39, 2725.25, -8551.84, 2730.63, -8549.02, 2735.85, -8545.81, 2741.25, -8541.92, 2747.23,
      -8538.49, 2752.24, -8534.62, 2758.39,
    ],
    half: 3.4, floor: [[2, -9.67], [12, -9.79], [106, -15.9], [213, -15.9], [305, -11.05], [315, -11.09]], cover: [115, 204],
  },
];

/** Driveways of the car parks below the ground, each down to a gap in its wall */
const DRIVEWAYS: readonly Underpass[] = [
  // Plac Wolności: from Krupnicza along NFM, and from Zamkowa
  { axis: [-8491, 3475, -8454.6, 3420.2, -8440, 3397.5, -8439.7, 3397], half: 3.4, floor: [[1, -9.8], [6, -9.9], [61, -15.2], [94, -15.2]], cover: [64, Infinity] },
  { axis: [-8475.6, 3246.6, -8429.9, 3264.1, -8391, 3281.1, -8390.5, 3281.3], half: 3.4, floor: [[2, -10.55], [6, -10.7], [45, -15.2], [92, -15.2]], cover: [48, Infinity] },
  // Main station: from Peronowa, and from the loop at Małachowskiego
  { axis: [-7596.5, 2837.9, -7592.6, 2829.5, -7590.7, 2822.4, -7591.2, 2815.3, -7594.9, 2806.3, -7600, 2800.2, -7613.8, 2784, -7616.6, 2780.8, -7617, 2780.4], half: 3.4, floor: [[2, -10.3], [6, -10.35], [43, -14.9], [70, -14.9]], cover: [46, Infinity] },
  { axis: [-7540.5, 2601, -7546.1, 2602.1, -7573.4, 2598.2, -7581.7, 2598, -7587.4, 2600.3, -7590.8, 2604.6, -7592.12, 2610.6, -7592.2, 2611.1], half: 3.4, floor: [[1, -9.6], [4, -9.6], [39, -14.9], [70, -14.9]], cover: [39.5, Infinity] },
  // Wroclavia: from Sucha to the kart track on level -2
  { axis: [-7275.3, 2953, -7275.3, 2938.6, -7274, 2933.1, -7269.8, 2927, -7268.5, 2920, -7268.5, 2894, -7268.5, 2893.5], half: 3.4, floor: [[1, -9.9], [5, -9.95], [50, -15.6], [90, -15.6]], cover: [13.4, Infinity], open: 45 },
];

/** Clear height, and the slab the streets above lie on (m) */
export const UNDER_CLEAR = 4.2;
/** Length of a piece, and how gently the slope sets in (m) */
const STEP = 4;
const EASE = 12;
/** From this height above the floor on the one who asks is on top of the tunnel, not in it */
const ON_TOP = 2.6;

/** Stretch of an underpass: heights of the floor at both ends; `ring`: left and right edge there, left and right edge at the end, turned like the axis */
export interface UnderPiece {
  ax: number; az: number; bx: number; bz: number; ya: number; yb: number;
  /** Corners: left a, left b, right b, right a */
  ring: [number, number, number, number, number, number, number, number];
  covered: boolean;
  /** Cut out of the ground */
  hole: boolean;
  /** Metres along the axis */
  s: number;
  half: number;
  /** The mouth of the tunnel is at this end */
  mouth: 'a' | 'b' | null;
}

function heightAlong(floor: Underpass['floor'], s: number): number {
  let i = 1;
  while (i < floor.length - 1 && s > floor[i][0]) i++;
  const [[s0, y0], [s1, y1]] = [floor[i - 1], floor[i]];
  return y0 + (y1 - y0) * Math.max(0, Math.min(1, (s - s0) / (s1 - s0)));
}

function piecesOf(u: Underpass): UnderPiece[] {
  const p = u.axis;
  const at = [0];
  for (let i = 2; i < p.length; i += 2) at.push(at[at.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  const point = (s: number): [number, number] => {
    let i = 1;
    while (i < at.length - 1 && s > at[i]) i++;
    const t = (s - at[i - 1]) / (at[i] - at[i - 1]);
    return [p[i * 2 - 2] + (p[i * 2] - p[i * 2 - 2]) * t, p[i * 2 - 1] + (p[i * 2 + 1] - p[i * 2 - 1]) * t];
  };
  const [from, to] = [u.floor[0][0], Math.min(at[at.length - 1], u.floor[u.floor.length - 1][0])];
  const stops = [...new Set([from, to, ...u.cover])].filter((s) => s <= to);
  for (let s = from + STEP; s < to; s += STEP) if (stops.every((q) => Math.abs(q - s) > 1)) stops.push(s);
  stops.sort((a, b) => a - b);
  const cuts = stops.map((s) => {
    const [x, z] = point(s);
    const [q, r] = [point(Math.max(0, s - 2)), point(Math.min(at[at.length - 1], s + 2))];
    const l = Math.hypot(r[0] - q[0], r[1] - q[1]);
    let y = 0;
    for (let k = -4; k <= 4; k++) y += heightAlong(u.floor, s + (k * EASE) / 8) / 9;
    // To the left of the axis
    return { s, x, z, y, nx: (r[1] - q[1]) / l, nz: -(r[0] - q[0]) / l };
  });
  return cuts.slice(1).map((b, i) => {
    const a = cuts[i];
    const h = u.half;
    return {
      ax: a.x, az: a.z, bx: b.x, bz: b.z, ya: a.y, yb: b.y, s: a.s, half: h,
      ring: [a.x + a.nx * h, a.z + a.nz * h, b.x + b.nx * h, b.z + b.nz * h, b.x - b.nx * h, b.z - b.nz * h, a.x - a.nx * h, a.z - a.nz * h],
      hole: a.s < u.cover[0] - 0.01 || b.s > u.cover[1] + 0.01 || a.s < (u.open ?? 0),
      covered: a.s >= u.cover[0] - 0.01 && b.s <= u.cover[1] + 0.01,
      mouth: Math.abs(a.s - u.cover[0]) < 0.01 ? 'a' : Math.abs(b.s - u.cover[1]) < 0.01 ? 'b' : null,
    };
  });
}

interface Way { pieces: UnderPiece[]; x0: number; z0: number; x1: number; z1: number }
const WAYS: readonly Way[] = [...TUNNELS, ...DRIVEWAYS].map((u) => {
  const pieces = piecesOf(u);
  const [xs, zs] = [pieces.flatMap((p) => [p.ax, p.bx]), pieces.flatMap((p) => [p.az, p.bz])];
  return { pieces, x0: Math.min(...xs) - 5, z0: Math.min(...zs) - 5, x1: Math.max(...xs) + 5, z1: Math.max(...zs) + 5 };
});
const isNear = (w: Way, x: number, z: number): boolean => x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1;

const isIn = (r: ArrayLike<number>, x: number, z: number): boolean => {
  let side = 0;
  for (let e = 0; e < 8; e += 2) {
    const f = (e + 2) % 8;
    const c = (r[f] - r[e]) * (z - r[e + 1]) - (r[f + 1] - r[e + 1]) * (x - r[e]);
    if (c * side < 0) return false;
    if (c !== 0) side = c;
  }
  return true;
};

/** Height of the floor for somebody at height `near` (NaN = seen from above), or NaN: not in an underpass */
export function underpassAt(x: number, z: number, near: number): number {
  for (const w of WAYS) if (isNear(w, x, z)) for (const p of w.pieces) {
    if (Math.abs(x - p.ax) > 9 || Math.abs(z - p.az) > 9 || !isIn(p.ring, x, z)) continue;
    const [dx, dz] = [p.bx - p.ax, p.bz - p.az];
    const t = Math.max(0, Math.min(1, ((x - p.ax) * dx + (z - p.az) * dz) / (dx * dx + dz * dz)));
    const y = p.ya + (p.yb - p.ya) * t;
    // From far below (parkedCars.ts) only the ground counts
    if (!p.covered || (near < y + ON_TOP && near > y - 50)) return y;
  }
  return NaN;
}

/** Is the ground open here, or within `pad` metres of it: no place for lamps, benches and trees */
export function isUnderpassRamp(x: number, z: number, pad = 0): boolean {
  return WAYS.some((w) => isNear(w, x, z) && w.pieces.some((p) => {
    if (p.covered) return false;
    const [dx, dz] = [p.bx - p.ax, p.bz - p.az];
    const t = Math.max(0, Math.min(1, ((x - p.ax) * dx + (z - p.az) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - p.ax - dx * t, z - p.az - dz * t) < p.half + pad;
  }));
}

/** The pieces that reach into a tile, in its own coordinates */
export function underpassesOf(ix: number, iz: number): UnderPiece[] {
  const [ox, oz] = [(ix + 0.5) * TILE_SIZE, (iz + 0.5) * TILE_SIZE];
  const reach = TILE_SIZE / 2 + 8;
  return WAYS.flatMap((w) => w.pieces).filter((p) => Math.abs(p.ax - ox) < reach && Math.abs(p.az - oz) < reach).map((p) => ({
    ...p, ax: p.ax - ox, az: p.az - oz, bx: p.bx - ox, bz: p.bz - oz, ring: p.ring.map((v, i) => v - (i % 2 ? oz : ox)) as UnderPiece['ring'],
  }));
}

/** The covered parts as lines for the GPS and the zoomed-out map, whole metres like the roads they join (scripts/city/mend-decks.mjs) */
export const UNDERPASS_ROADS: ReadonlyArray<readonly number[]> = [[-8553, 2649, -8550, 2613, -8544, 2570], [-8564, 2558, -8570, 2606, -8573, 2646]];

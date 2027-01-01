/**
 * Wrocław Airport in numbers, after the map (© OpenStreetMap contributors). Everything is laid out in metres of the
 * runway: `s` along it from the western end, `q` across, towards the forest in the south. The terminal is at q < 0.
 * No dependencies: read by the tile worker, physics, the models and the aircraft, and by Node as is.
 */
export type SQ = readonly [s: number, q: number];
type Ring = number[];

const FROM = { x: -8133, z: 14731 } as const;
const [UX, UZ] = [0.3968, -0.9179];
/** Direction of the runway in the world, and across it (to larger `q`) */
export const ALONG = [UX, UZ] as const;
export const ACROSS = [-UZ, UX] as const;
export const toWorld = (s: number, q: number): [number, number] => [FROM.x + UX * s - UZ * q, FROM.z + UZ * s + UX * q];
export const toField = (x: number, z: number): [number, number] => [(x - FROM.x) * UX + (z - FROM.z) * UZ, (z - FROM.z) * UX - (x - FROM.x) * UZ];
export const world = (pts: readonly SQ[]): Ring => pts.flatMap(([s, q]) => toWorld(s, q));

/** The airfield is made level at this height (m above the yard of the hall); the real one falls by 3 m */
export const FIELD_Y = -8.1;
export const RUNWAY = { from: 0, to: 2560, half: 22.5, paved: 30 } as const;
/** Middle of the airfield, and how far everything of it reaches from there */
export const CENTRE = toWorld(1200, -100);
export const REACH = 1750;

/** The terminal: along its airside front, and from there back to the street */
export const TERMINAL = { s0: 815, s1: 1014.5, front: -468, back: -567 } as const;

/** Once around the airfield; the terminal is a part of the fence */
const WEST: readonly SQ[] = [
  [TERMINAL.s0, -473], [560, -473], [545, -487], [497, -489], [497, -467], [486, -466], [300, -434], [100, -396], [-70, -360], [-190, -285], [-320, -190], [-370, -140], [-425, -85],
  [-440, -68], [-440, 60], [-430, 100], [-385, 129], [-55, 129], [95, 143], [130, 150], [500, 251], [540, 258], [1990, 258], [2500, 258], [2830, 258],
];
const EAST: readonly SQ[] = [
  [2830, 258], [2830, -405], [2330, -405], [2100, -415], [2000, -433], [1900, -422], [1750, -408], [1650, -399], [1228, -394], [1228, -473], [TERMINAL.s1, -473],
];
export const FENCE: readonly SQ[] = [...WEST, ...EAST.slice(1)];
export const FENCE_HEIGHT = 2.6;

/** Gates on the service roads: the two ends of the leaf. They open for those who want to leave, never from outside */
export const GATES: ReadonlyArray<readonly [SQ, SQ]> = [
  [[497, -486], [497, -470]], [[1164, -473], [1179, -473]], [[1228, -410], [1228, -396]], [[1448, -396.6], [1463, -396.8]],
  [[2646, -405], [2661, -405]], [[2830, 42], [2830, 57]], [[1170, 258], [1185, 258]], [[1983, 258], [1998, 258]], [[530, 255.9], [545, 258]], [[-440, -43], [-440, -57]],
];

function inRing(s: number, q: number, r: readonly SQ[]): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (r[i][1] > q !== r[j][1] > q && s < ((r[j][0] - r[i][0]) * (q - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) hit = !hit;
  }
  return hit;
}
/** Behind the fence */
export function isAirside(x: number, z: number): boolean {
  const [s, q] = toField(x, z);
  return s > -445 && s < 2835 && q > -490 && q < 262 && inRing(s, q, FENCE);
}

/** Pieces of the fence between its corners and gates, each `step` long at most */
export function fencePieces(step: number): Array<readonly [SQ, SQ]> {
  const out: Array<readonly [SQ, SQ]> = [];
  for (let i = 1; i < FENCE.length; i++) {
    const [a, b] = [FENCE[i - 1], FENCE[i]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const at = (d: number): SQ => [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len];
    const along = ([s, q]: SQ): [number, number] => [((s - a[0]) * (b[0] - a[0]) + (q - a[1]) * (b[1] - a[1])) / len, Math.abs((s - a[0]) * (b[1] - a[1]) - (q - a[1]) * (b[0] - a[0])) / len];
    const gaps = GATES.map((g) => g.map(along)).filter((g) => g.every(([d, off]) => off < 1.5 && d > -2 && d < len + 2)).map((g) => [Math.min(g[0][0], g[1][0]), Math.max(g[0][0], g[1][0])]).sort((p, q) => p[0] - q[0]);
    let from = 0;
    for (const [g0, g1] of [...gaps, [len, len]]) {
      const n = Math.ceil((g0 - from) / step);
      for (let k = 0; k < n; k++) out.push([at(from + ((g0 - from) * k) / n), at(from + ((g0 - from) * (k + 1)) / n)]);
      from = g1;
    }
  }
  return out;
}

/** Levelled: the airfield, the fence and the run-up to the stunt ramp */
export const LEVEL: readonly SQ[] = [
  [650, -505], [650, -640], [705, -640], [705, -505], [1250, -500], [1250, -422], [1700, -430], [2000, -458], [2110, -440], [2860, -430], [2860, 285], [535, 285], [490, 277], [120, 174], [-55, 153], [-395, 153],
  [-455, 115], [-465, 60], [-465, -75], [-392, -160], [-200, -312], [-80, -386], [95, -422], [480, -500],
];
/** Under the lawns of the map, which leave out just what is paved */
export const PAVED: ReadonlyArray<readonly SQ[]> = [
  [[-20, -400], [2780, -400], [2780, 250], [-20, 250]], [[462, -472.5], [1227, -472.5], [1227, -400], [462, -400]],
];
/** Strips of asphalt on top: the runway, the taxiways */
export const ASPHALT: ReadonlyArray<readonly SQ[]> = [
  [[RUNWAY.from, -30], [RUNWAY.to, -30], [RUNWAY.to, 30], [RUNWAY.from, 30]],
  [[95, -206], [2540, -206], [2540, -158], [95, -158]],
];

/** Where an aircraft stands with its nose to the building: the middle of its fuselage, heading -q */
export const STANDS: readonly SQ[] = [834, 879, 924, 969, 1014, 1059].map((s) => [s, -424] as const);
export const BRIDGED = 4;
/** Lane behind the stands (q), the parallel taxiway (q), the way from one to the other, the western end of the runway and the way off it (s) */
export const TAXI = { lane: -340, main: -181, out: 625, west: 45, off: 2115 } as const;
/** Parked for good: middle and heading (rad, 0 = along the runway, a quarter turn = to larger q) */
export const PARKED: ReadonlyArray<readonly [s: number, q: number, turn: number, livery: number]> = [
  [405, -345, Math.PI / 2, 1], [455, -345, Math.PI / 2, 3], [1180, -290, -Math.PI / 2, 2],
];
/** Half length and half width of a fuselage, for those who drive into it */
export const HULL = { length: 18, width: 1.9 } as const;
export type Vehicle = 'tug' | 'fuel' | 'stairs' | 'carts' | 'bus' | 'fire';
/** What stands between the aircraft: middle and heading, as above */
export const VEHICLES: ReadonlyArray<readonly [kind: Vehicle, s: number, q: number, turn: number]> = [
  ['carts', 856, -447, Math.PI / 2], ['fuel', 857, -428, -Math.PI / 2], ['carts', 901, -445, Math.PI / 2], ['tug', 903, -425, Math.PI / 2], ['fuel', 946, -430, -Math.PI / 2], ['carts', 991, -447, Math.PI / 2],
  ['stairs', 1037, -440, 0], ['bus', 1036, -428, Math.PI / 2], ['stairs', 1082, -440, Math.PI], ['bus', 1098, -430, Math.PI / 2], ['bus', 1104, -430, Math.PI / 2],
  ['fire', 1130, -452, Math.PI / 2], ['fire', 1137, -452, Math.PI / 2], ['tug', 1150, -450, 0], ['stairs', 575, -455, 0], ['tug', 585, -448, Math.PI / 2],
];
export const VEHICLE_SIZE: Record<Vehicle, readonly [length: number, width: number]> = { tug: [5, 2.4], fuel: [9.5, 2.5], stairs: [8, 2.3], carts: [12, 1.6], bus: [13, 3], fire: [10.5, 3] };
/** Where the walkways to the first stands bend: the middle of their round head */
export const BRIDGE_LEGS: readonly SQ[] = STANDS.slice(0, BRIDGED).map(([s]) => [s - 14, -451] as const);
/** Floodlights of the apron */
export const MASTS: readonly SQ[] = [[600, -466], [725, -466], [1030, -466], [1115, -466], [1200, -430], [470, -380]];
/** Control tower, in the place of the one on the map */
export const TOWER: SQ = [1411, -423];
/** Wind sock and the aerials at the far end */
export const WINDSOCK: SQ = [420, 62];

/** Streets and car parks in front of the terminal, with the roundabout and the avenue towards the city: all of them are new */
export const NEW_STREETS: readonly SQ[] = [
  [340, -470], [812, -470], [812, -540], [1165, -540], [1165, -470], [1190, -470], [1190, -560], [1152, -728], [1140, -832], [1440, -935], [1460, -1000],
  [1300, -940], [1180, -890], [960, -880], [945, -985], [915, -985], [905, -880], [893, -850], [893, -830], [690, -830], [655, -800], [655, -600], [340, -600],
];
/** Where service roads stay narrow: aisles of the car parks, driveways off the avenue */
export const AISLES: ReadonlyArray<readonly SQ[]> = [
  [[1036, -803], [1108, -803], [1135, -592], [1036, -592]], [[965, -594], [1036, -594], [1036, -640], [965, -640]], [[340, -600], [660, -600], [660, -560], [812, -560], [812, -470], [340, -470]],
  [[1018, -560], [1168, -560], [1168, -540], [1018, -540]], [[893, -1010], [1470, -1010], [1470, -850], [893, -850]],
];

/** Rectangle around a point: half of its length along the heading, half of its width */
export function boxAt(s: number, q: number, turn: number, l: number, w: number): SQ[] {
  const [c, n] = [Math.cos(turn), Math.sin(turn)];
  return [[-l, -w], [l, -w], [l, w], [-l, w]].map(([a, b]) => [s + a * c - b * n, q + a * n + b * c] as const);
}

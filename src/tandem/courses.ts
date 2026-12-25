import { POZNAN_HALF_WIDTH, POZNAN_LINE, POZNAN_N } from '../utils/poznanTrack';
import { KRZYWA_ORIGIN } from '../city/krzywaSite';
import { RACE_TRACK_LINES } from '../utils/raceTrack';

/** A painted strip along one edge of the asphalt: the leader's car has to slide over it */
export interface Zone {
  from: number;
  to: number;
  /** 1 = right edge, -1 = left edge */
  side: 1 | -1;
}
export interface Slot { x: number; z: number; rotY: number }

/** A stretch of a track where pairs drift. Distances `s` in metres from its beginning, sideways `d` to the right */
export interface Course {
  id: string;
  name: string;
  where: string;
  half: number;
  x: Float64Array;
  z: Float64Array;
  /** Unit driving direction */
  tx: Float64Array;
  tz: Float64Array;
  /** Points count between these two */
  from: number;
  finish: number;
  zones: Zone[];
  /** In a bend, where a drift is expected (per sample) */
  bend: Uint8Array;
  /** Speed (m/s) at which this place asks for braking (per sample) */
  pace: Float64Array;
  /** Where the leader and the chaser start from */
  slots: [Slot, Slot];
  /** Beside the track, for those who watch */
  watch: Slot;
}

export const COURSE_STEP = 2;
/** Depth of the zones (m) */
export const ZONE_DEPTH = 2.4;
/** Radius under which a bend counts as one (m) */
const BEND = 150;
/** Sideways and braking grip the pace is worked out with (m/s²) */
const [CORNER_GRIP, BRAKE_GRIP] = [8, 6];
/** An ordinary car picks up speed this well (m/s²), and nobody has to go faster than that (m/s) */
const [PICK_UP, TOP_PACE] = [3, 28];

interface Plan {
  id: string;
  name: string;
  where: string;
  half: number;
  pts: ReadonlyArray<readonly [number, number]>;
  start: number;
  from: number;
  finish: number;
  zones: Zone[];
  watch: { s: number; d: number };
}

function build({ pts, start, watch, ...plan }: Plan): Course {
  const px: number[] = [];
  const pz: number[] = [];
  let left = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [dx, dz] = [pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]];
    const l = Math.hypot(dx, dz);
    let at = left;
    for (; at < l; at += COURSE_STEP) {
      px.push(pts[i][0] + (dx * at) / l);
      pz.push(pts[i][1] + (dz * at) / l);
    }
    left = at - l;
  }
  // Round off the corners of the drawn line
  for (let pass = 0; pass < 4; pass++) {
    for (const v of [px, pz]) {
      const old = v.slice();
      for (let i = 1; i + 1 < v.length; i++) v[i] = old[i] * 0.5 + (old[i - 1] + old[i + 1]) * 0.25;
    }
  }
  const n = px.length;
  const c: Course = {
    ...plan, x: Float64Array.from(px), z: Float64Array.from(pz), tx: new Float64Array(n), tz: new Float64Array(n),
    bend: new Uint8Array(n), pace: new Float64Array(n), slots: [] as unknown as Course['slots'], watch: { x: 0, z: 0, rotY: 0 },
  };
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
    const l = Math.hypot(px[b] - px[a], pz[b] - pz[a]) || 1;
    c.tx[i] = (px[b] - px[a]) / l;
    c.tz[i] = (pz[b] - pz[a]) / l;
  }
  const curve = Array.from({ length: n }, (_, i) => {
    const [a, b] = [Math.max(0, i - 4), Math.min(n - 1, i + 4)];
    return Math.abs(Math.asin(Math.max(-1, Math.min(1, c.tx[a] * c.tz[b] - c.tz[a] * c.tx[b])))) / ((b - a) * COURSE_STEP);
  });
  for (let i = n - 1; i >= 0; i--) {
    const here = Math.sqrt(CORNER_GRIP / Math.max(curve[i], 1e-3));
    c.pace[i] = i === n - 1 ? here : Math.min(here, Math.sqrt(c.pace[i + 1] ** 2 + 2 * BRAKE_GRIP * COURSE_STEP));
    // The slide starts a little before the bend and ends a little after it
    for (let o = -5; o <= 5; o++) if (curve[i + o] > 1 / BEND) c.bend[i] = 1;
  }
  // Out of a bend it takes a while to be fast again
  for (let i = 1; i < n; i++) c.pace[i] = Math.min(c.pace[i], TOP_PACE, Math.sqrt(c.pace[i - 1] ** 2 + 2 * PICK_UP * COURSE_STEP));
  c.slots = [slotAt(c, start, 1.8), slotAt(c, start - 8, -1.8)];
  c.watch = slotAt(c, watch.s, watch.d);
  return c;
}

/** World point `d` metres to the right of the line */
export function coursePoint(c: Course, s: number, d: number): [number, number] {
  const i = Math.max(0, Math.min(c.x.length - 1, Math.round(s / COURSE_STEP)));
  return [c.x[i] - c.tz[i] * d, c.z[i] + c.tx[i] * d];
}

function slotAt(c: Course, s: number, d: number): Slot {
  const i = Math.max(0, Math.min(c.x.length - 1, Math.round(s / COURSE_STEP)));
  const [x, z] = coursePoint(c, s, d);
  return { x, z, rotY: Math.atan2(c.tx[i], c.tz[i]) };
}

export interface CourseSpot { i: number; s: number; d: number }

/** Nearest place on the course around the last known one, written into `at` (`i` = -1: look everywhere) */
export function follow(c: Course, x: number, z: number, at: CourseSpot): CourseSpot {
  const [a, b] = at.i < 0 ? [0, c.x.length - 1] : [Math.max(0, at.i - 6), Math.min(c.x.length - 1, at.i + 12)];
  let best = Infinity;
  for (let i = a; i <= b; i++) {
    const q = (c.x[i] - x) ** 2 + (c.z[i] - z) ** 2;
    if (q < best) { best = q; at.i = i; }
  }
  const [dx, dz] = [x - c.x[at.i], z - c.z[at.i]];
  at.s = at.i * COURSE_STEP + dx * c.tx[at.i] + dz * c.tz[at.i];
  at.d = dz * c.tx[at.i] - dx * c.tz[at.i];
  return at;
}

const loop = RACE_TRACK_LINES.find((l) => l.name === 'Pętla główna')!;
const { x: KX, z: KZ } = KRZYWA_ORIGIN;
/** From the end of the first bends to the bend before the far straight */
const krzywaPts = loop.pts.slice(loop.pts.findIndex(([x, z]) => x === KX + 141 && z === KZ + 94.2), loop.pts.findIndex(([x, z]) => x === KX + 169 && z === KZ + -190.5) + 1);
const poznanPts = Array.from({ length: 112 }, (_, n) => {
  const i = (292 + n) % POZNAN_N;
  return [POZNAN_LINE.x[i], POZNAN_LINE.z[i]] as const;
});

/** The ids are in saved ghosts and travel in rooms: never change or reuse one */
export const COURSES: readonly Course[] = [
  build({
    id: 'tandem-krzywa', name: 'Tor Krzywa', where: 'łuki za długą prostą', half: loop.width / 2, pts: krzywaPts,
    start: 34, from: 104, finish: 272, watch: { s: 160, d: 13 },
    zones: [{ from: 106, to: 122, side: 1 }, { from: 146, to: 170, side: -1 }, { from: 188, to: 210, side: 1 }, { from: 248, to: 268, side: -1 }],
  }),
  build({
    id: 'tandem-poznan', name: 'Tor Poznań', where: 'zakręty 6–8', half: POZNAN_HALF_WIDTH, pts: poznanPts,
    start: 48, from: 152, finish: 612, watch: { s: 330, d: 16 },
    zones: [{ from: 160, to: 188, side: -1 }, { from: 228, to: 260, side: 1 }, { from: 390, to: 430, side: 1 }, { from: 524, to: 568, side: -1 }],
  }),
];
export const getCourse = (id: string): Course | undefined => COURSES.find((c) => c.id === id);

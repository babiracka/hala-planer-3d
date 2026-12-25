import { OLYMPIC, stations } from '../city/landmarks/plans';

/** The line the riders take around the track of the Olympic Stadium, counterclockwise as in real speedway */
const SMOOTH = 9;
/** From the boards to the middle of the riders */
const INSIDE = 3.9;
/** Between two riders side by side */
const LANE = 1.5;
/** Middle of the straight in front of the covered stand */
const START_AT = { x: -10055, z: -1345 };

type P = [x: number, z: number];
const ring = OLYMPIC.track;
/** A point about every metre, evenly */
const evenly = (p: P[]): P[] => stations([...p, p[0]].flat(), 1).slice(0, -1).map(([x, z]): P => [x, z]);

function middle(): P[] {
  const raw = evenly(Array.from({ length: ring.length / 2 }, (_, i): P => [ring[i * 2], ring[i * 2 + 1]]));
  const n = raw.length;
  const soft = raw.map((_, i): P => {
    let [x, z] = [0, 0];
    for (let k = -SMOOTH; k <= SMOOTH; k++) { const p = raw[(i + k + n) % n]; x += p[0]; z += p[1]; }
    return [x / (2 * SMOOTH + 1), z / (2 * SMOOTH + 1)];
  });
  const line = evenly(soft.map(([x, z], i): P => {
    const [a, b] = [soft[(i + n - 2) % n], soft[(i + 2) % n]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [x + ((b[1] - a[1]) / l) * INSIDE, z - ((b[0] - a[0]) / l) * INSIDE];
  }));
  const far = (p: P) => Math.hypot(p[0] - START_AT.x, p[1] - START_AT.z);
  const first = line.reduce((best, p, i) => (far(p) < far(line[best]) ? i : best), 0);
  return [...line.slice(first), ...line.slice(0, first)];
}
const LINE = middle();
const N = LINE.length;
const STEP = LINE.reduce((sum, p, i) => sum + Math.hypot(p[0] - LINE[(i + 1) % N][0], p[1] - LINE[(i + 1) % N][1]), 0) / N;
export const TRACK_LENGTH = N * STEP;

export interface Spot { x: number; z: number; yaw: number; /** How hard it turns left: 0 on the straight, about 1 in a bend */ bend: number }
function heading(i: number): number {
  const [a, b] = [LINE[(i + N - 3) % N], LINE[(i + 3) % N]];
  return Math.atan2(b[0] - a[0], b[1] - a[1]);
}
const turn = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** `metres` from the start line, `lane` 0..3 from the inside */
export function onTrack(metres: number, lane: number, out: Spot): Spot {
  const at = (((metres / STEP) % N) + N) % N;
  const i = Math.floor(at) % N;
  const f = at - Math.floor(at);
  const [a, b] = [LINE[i], LINE[(i + 1) % N]];
  const yaw = heading(i);
  out.yaw = yaw + turn(yaw, heading((i + 1) % N)) * f;
  out.bend = Math.max(0, Math.min(1.2, turn(heading((i + N - 8) % N), heading((i + 8) % N)) * 3));
  // To the right of the way they go is outside
  const side = (lane - 1.5) * LANE;
  out.x = a[0] + (b[0] - a[0]) * f - Math.cos(out.yaw) * side;
  out.z = a[1] + (b[1] - a[1]) * f + Math.sin(out.yaw) * side;
  return out;
}

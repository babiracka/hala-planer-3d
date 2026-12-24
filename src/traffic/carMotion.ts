import type { TrafficCar } from './trafficSim';
import { pointAt, type RoutePoint } from './routes';

/**
 * What a car of the traffic does besides changing its place: wheels that roll and steer, a body that leans and dives,
 * indicators before a turn. Worked out from how it moved since the last frame, for the picture only: nothing of this
 * is sent, saved or felt by the physics.
 */
export interface Motion {
  x: number; z: number; yaw: number;
  /** Metres rolled */
  roll: number;
  /** Front wheels (rad), above 0 = left */
  steer: number;
  /** Along its heading (m/s), smoothed */
  v: number;
  /** Nose down and right side down (rad) */
  dive: number;
  lean: number;
  /** 1 = left, -1 = right, 0 = off */
  signal: number;
  nextSignal: number;
}

type Moving = Pick<TrafficCar, 'x' | 'z' | 'yaw' | 'length'>;
const motions = new WeakMap<object, Motion>();
/** Longer steps are a car put somewhere else (m) */
const JUMP = 4;
/** Keeps the numbers small enough for the GPU; the one frame it shows in goes unnoticed (m) */
const WRAP = 2000;

const clamp = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Once per frame and car. `locked`: it slides, its wheels stand still */
export function moveCar(c: Moving, dt: number, locked: boolean): Motion {
  let m = motions.get(c);
  if (!m) {
    m = { x: c.x, z: c.z, yaw: c.yaw, roll: 0, steer: 0, v: 0, dive: 0, lean: 0, signal: 0, nextSignal: 0 };
    motions.set(c, m);
    return m;
  }
  const [dx, dz, turn] = [c.x - m.x, c.z - m.z, wrap(c.yaw - m.yaw)];
  m.x = c.x;
  m.z = c.z;
  m.yaw = c.yaw;
  if (dt <= 0 || Math.hypot(dx, dz) > JUMP) return m;
  const step = locked ? 0 : dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
  m.roll = (m.roll + step) % WRAP;
  const before = m.v;
  m.v += (step / dt - m.v) * Math.min(1, dt * 8);
  // Standing, the wheels stay as they were turned
  if (Math.abs(step) > 0.004) m.steer += (clamp(Math.atan((c.length * 0.6 * turn) / step), 0.55) - m.steer) * Math.min(1, dt * 8);
  const k = Math.min(1, dt * 5);
  m.dive += (clamp(((before - m.v) / dt) * 0.006, 0.028) - m.dive) * k;
  m.lean += (clamp((locked ? 0 : m.v * turn / dt) * 0.009, 0.035) - m.lean) * k;
  return m;
}

const at: RoutePoint = { x: 0, z: 0, y: 0, v: 0, i: 0 };
/** Metres between two looks at the lane, and how many of them: a corner takes no more than three */
const STRIDE = 5;
const LOOKS = 9;
const CORNER = 0.8;
const xs = new Float32Array(LOOKS + 1);
const zs = new Float32Array(LOOKS + 1);

/** Is there a corner in the next metres of its lane? `now` in ms */
export function signalFor(c: TrafficCar, m: Motion, now: number): number {
  if (now < m.nextSignal) return m.signal;
  m.nextSignal = now + 250;
  m.signal = 0;
  let tau = c.tau - c.lag;
  at.i = c.at.i;
  for (let i = 0; i <= LOOKS; i++) {
    pointAt(c.route, tau, c.lane, at);
    xs[i] = at.x;
    zs[i] = at.z;
    tau += STRIDE / Math.max(2, at.v);
  }
  const heading = (i: number): number => Math.atan2(xs[i + 1] - xs[i], zs[i + 1] - zs[i]);
  for (let i = 0; i + 3 < LOOKS; i++) {
    const turn = wrap(heading(i + 3) - heading(i));
    if (Math.abs(turn) > CORNER) { m.signal = Math.sign(turn); break; }
  }
  return m.signal;
}

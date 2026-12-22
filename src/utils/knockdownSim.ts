import { HALL } from '../types';
import { clampWalkthroughPosition, getGroundY } from './geometry';
import { PAINT_CONTAINER, PAINT_PAD_RECT } from './paintContainer';

/**
 * Comic "hit by a car" flight of a walking figure. No physics engine: the whole flight is baked
 * once, at the moment of the hit, with a fixed step and a seeded RNG. The same event therefore
 * gives the same flight on every client, whatever their frame rate; playback only interpolates.
 *
 *   flight (parabola, tumbling, 1-2 bounces, slide) -> lying still -> getting up
 */

export interface KnockdownParams {
  seed: number;
  /** Where the figure stood (m) */
  x: number;
  z: number;
  /** Launch velocity (m/s) */
  vx: number;
  vy: number;
  vz: number;
  /** Facing at the hit (rad, avatar convention: 0 = +Z) */
  yaw: number;
  /** Gate state seen by the victim: it is per player, so it has to travel with the event */
  gate: boolean;
}

export interface BakedFlight {
  frames: Float32Array;
  frameCount: number;
  /** End of the motion (s); then LIE_S on the ground and GET_UP_S getting up */
  settleT: number;
  duration: number;
  /** First ground contact (s) */
  landT: number;
  restX: number;
  restZ: number;
}

export interface FlightPose {
  /** Body centre (pelvis height when upright) */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Tumble about the body's own X axis (0 = upright, +-90 deg = lying) */
  tumble: number;
  armLx: number;
  armRx: number;
  armLz: number;
  armRz: number;
  legLx: number;
  legRx: number;
  legSplay: number;
  headX: number;
}

/** Height of the point the body tumbles about when standing (m) */
export const BODY_CENTER = 0.95;
export const LIE_S = 0.5;
export const GET_UP_S = 0.85;

const LYING_CENTER = 0.2;
const DT = 1 / 60;
const MAX_FLIGHT_S = 2.7;
const MAX_FRAMES = Math.ceil(MAX_FLIGHT_S / DT) + 1;
const CH = 13;
/** Heavier than real gravity: high pops that still land quickly */
const GRAVITY = 13;
const BODY_R = 0.35;
const MAX_LAUNCH = 11;
const MAX_POP = 9.5;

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

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Lowest allowed height of the body centre above the ground at a given tumble angle */
function restHeight(tumble: number): number {
  return BODY_CENTER * Math.abs(Math.cos(tumble)) + LYING_CENTER * Math.abs(Math.sin(tumble));
}

/** Highest allowed body centre: the hall ceiling, lower in the gate opening and the paint container, sky elsewhere */
function ceilingFor(x: number, z: number): number {
  const pad = PAINT_PAD_RECT;
  if (x > pad.xMin && x < PAINT_CONTAINER.mouthX && z > pad.zMin && z < pad.zMax) return PAINT_CONTAINER.height - 0.65;
  if (x < -0.35 || x > HALL.LENGTH || z < 0 || z > HALL.WIDTH) return Infinity;
  return (x < 0.4 ? HALL.GATE_HEIGHT : HALL.HEIGHT) - 0.65;
}

/** Launch velocity for a car speed: grows with speed, always with an exaggerated pop, capped */
export function launchSpeeds(carSpeed: number): { horizontal: number; up: number } {
  return {
    horizontal: Math.min(1.5 + carSpeed * 0.7, MAX_LAUNCH),
    up: Math.min(3.6 + carSpeed * 0.32, MAX_POP),
  };
}

const wall: [number, number] = [0, 0];

export function bakeFlight(p: KnockdownParams): BakedFlight {
  const rnd = mulberry32(p.seed);
  const frames = new Float32Array(MAX_FRAMES * CH);
  const hSpeed = Math.hypot(p.vx, p.vz);
  const power = Math.min(1, hSpeed / MAX_LAUNCH);

  let x = p.x;
  let z = p.z;
  let y = getGroundY(x, z) + BODY_CENTER;
  let { vx, vy, vz } = p;

  // Feet get swept along with the car, so the head falls back towards it
  const travelYaw = Math.atan2(vx, vz);
  const facingAlong = Math.cos(p.yaw - travelYaw) >= 0;
  let yaw = p.yaw;
  const yawTarget = p.yaw + wrapAngle((facingAlong ? travelYaw : travelYaw + Math.PI) - p.yaw);
  let tumble = 0;
  let spin = (facingAlong ? -1 : 1) * (4.5 + power * 4.5 + rnd() * 2.5);

  // Limbs: loose springs. In the air the arms windmill and the legs kick, on the ground
  // everything flops into a random sprawl.
  const ang = [0, 0, 0, 0]; // armL, armR, legL, legR (about X)
  const vel = [0, 0, 0, 0];
  const phase = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
  const airRest = [2.3, 2.3, -0.25, -0.25];
  const airDrive = [95, 95, 60, 60];
  const airRate = 11 + rnd() * 4;
  const lieRest = [
    rnd() < 0.5 ? Math.PI : 0,
    rnd() < 0.5 ? Math.PI : 0,
    (rnd() - 0.5) * 0.3,
    (rnd() - 0.5) * 0.3,
  ];
  const lieArmL = 0.5 + rnd() * 0.7;
  const lieArmR = 0.5 + rnd() * 0.7;
  const lieLegs = 0.18 + rnd() * 0.3;
  let armLz = 0.09;
  let armRz = 0.09;
  let legSplay = 0;
  let head = 0;
  let headVel = 0;

  let bounces = 0;
  let landT = -1;
  let lieTumble = 0;
  let n = 0;
  let t = 0;

  for (; n < MAX_FRAMES; n++, t += DT) {
    const o = n * CH;
    frames[o] = x;
    frames[o + 1] = y;
    frames[o + 2] = z;
    frames[o + 3] = yaw;
    frames[o + 4] = tumble;
    frames[o + 5] = ang[0];
    frames[o + 6] = ang[1];
    frames[o + 7] = armLz;
    frames[o + 8] = armRz;
    frames[o + 9] = ang[2];
    frames[o + 10] = ang[3];
    frames[o + 11] = legSplay;
    frames[o + 12] = head;

    const landed = landT >= 0;
    if (landed && Math.hypot(vx, vz) < 0.12 && Math.abs(spin) < 0.25 && Math.abs(vy) < 0.3 && t > landT + 0.45) {
      n++;
      break;
    }

    // Body
    vy -= GRAVITY * DT;
    const wantX = x + vx * DT;
    const wantZ = z + vz * DT;
    y += vy * DT;
    // Too high for the gate opening: the wall above it is solid
    const throughGate = p.gate && y < HALL.GATE_HEIGHT - 0.5;
    clampWalkthroughPosition(wantX, wantZ, BODY_R, throughGate, wall);
    // Same for the edge of a roof reached from outside: bounce off it instead of snapping under it
    // (both openings, the gate and the paint container's mouth, face along X)
    if (ceilingFor(x, z) === Infinity && y > ceilingFor(wall[0], wall[1]) + 0.1) wall[0] = x;
    x = wall[0];
    z = wall[1];
    const px = x - wantX;
    const pz = z - wantZ;
    const push = Math.hypot(px, pz);
    if (push > 1e-5) {
      const nx = px / push;
      const nz = pz / push;
      const into = vx * nx + vz * nz;
      if (into < 0) {
        vx -= 1.35 * into * nx;
        vz -= 1.35 * into * nz;
        if (into < -2) {
          for (let i = 0; i < 4; i++) vel[i] += (rnd() - 0.5) * 16;
          headVel += 5;
        }
      }
    }
    const ceil = ceilingFor(x, z);
    if (y > ceil) {
      y = ceil;
      if (vy > 0) vy *= -0.25;
    }

    tumble += spin * DT;
    if (!landed) {
      yaw += (yawTarget - yaw) * (1 - Math.exp(-12 * DT));
    } else {
      spin += (70 * (lieTumble - tumble) - 11 * spin) * DT;
    }

    const floor = getGroundY(x, z) + restHeight(tumble);
    if (y <= floor) {
      y = floor;
      if (!landed) {
        landT = t;
        // Nearest "lying flat" angle in the direction it is already falling
        lieTumble = Math.PI * (Math.round((tumble + spin * 0.12) / Math.PI - 0.5) + 0.5);
        spin *= 0.5;
      }
      if (vy < -1.8 && bounces < 2) {
        vy *= -0.4;
        vx *= 0.74;
        vz *= 0.74;
        bounces++;
        for (let i = 0; i < 4; i++) vel[i] += (rnd() - 0.5) * 18;
        headVel += (rnd() - 0.5) * 12;
      } else {
        if (vy < 0) vy = 0;
        const v = Math.hypot(vx, vz);
        const k = v > 1e-4 ? Math.max(0, 1 - ((t > 2.1 ? 22 : 8) * DT) / v) : 0;
        vx *= k;
        vz *= k;
      }
    }

    // Limbs
    const lying = landT >= 0;
    for (let i = 0; i < 4; i++) {
      const rest = lying ? lieRest[i] : airRest[i];
      const drive = lying ? 0 : airDrive[i] * Math.sin(airRate * t + phase[i]);
      vel[i] += (42 * (rest - ang[i]) - 6 * vel[i] + drive) * DT;
      ang[i] += vel[i] * DT;
    }
    const ease = 1 - Math.exp(-9 * DT);
    armLz += ((lying ? lieArmL : 0.75) - armLz) * ease;
    armRz += ((lying ? lieArmR : 0.75) - armRz) * ease;
    legSplay += ((lying ? lieLegs : 0.3) - legSplay) * ease;
    headVel += (-90 * head - 7 * headVel + (lying ? 0 : 25 * Math.sin(airRate * 0.8 * t))) * DT;
    head = Math.max(-0.6, Math.min(0.6, head + headVel * DT));
  }

  const settleT = (n - 1) * DT;
  const last = (n - 1) * CH;
  return {
    frames,
    frameCount: n,
    settleT,
    duration: settleT + LIE_S + GET_UP_S,
    landT: landT >= 0 ? landT : settleT,
    restX: frames[last],
    restZ: frames[last + 2],
  };
}

export function createFlightPose(): FlightPose {
  return {
    x: 0, y: 0, z: 0, yaw: 0, tumble: 0,
    armLx: 0, armRx: 0, armLz: 0, armRz: 0,
    legLx: 0, legRx: 0, legSplay: 0, headX: 0,
  };
}

/**
 * Pose at `t` seconds into the knockdown, written into `out` (no allocation).
 * `standX/standZ/standYaw`: where the figure ends up on its feet; getting up eases into it.
 */
export function sampleFlight(
  b: BakedFlight,
  t: number,
  standX: number,
  standZ: number,
  standYaw: number,
  out: FlightPose
): void {
  const f = Math.max(0, Math.min(t / DT, b.frameCount - 1));
  const i0 = Math.floor(f);
  const i1 = Math.min(i0 + 1, b.frameCount - 1);
  const k = f - i0;
  const a = i0 * CH;
  const c = i1 * CH;
  const d = b.frames;
  out.x = d[a] + (d[c] - d[a]) * k;
  out.y = d[a + 1] + (d[c + 1] - d[a + 1]) * k;
  out.z = d[a + 2] + (d[c + 2] - d[a + 2]) * k;
  out.yaw = d[a + 3] + (d[c + 3] - d[a + 3]) * k;
  out.tumble = d[a + 4] + (d[c + 4] - d[a + 4]) * k;
  out.armLx = d[a + 5] + (d[c + 5] - d[a + 5]) * k;
  out.armRx = d[a + 6] + (d[c + 6] - d[a + 6]) * k;
  out.armLz = d[a + 7] + (d[c + 7] - d[a + 7]) * k;
  out.armRz = d[a + 8] + (d[c + 8] - d[a + 8]) * k;
  out.legLx = d[a + 9] + (d[c + 9] - d[a + 9]) * k;
  out.legRx = d[a + 10] + (d[c + 10] - d[a + 10]) * k;
  out.legSplay = d[a + 11] + (d[c + 11] - d[a + 11]) * k;
  out.headX = d[a + 12] + (d[c + 12] - d[a + 12]) * k;

  const up = (t - b.settleT - LIE_S) / GET_UP_S;
  if (up <= 0) return;
  const u = Math.min(1, up);
  const e = u * u * (3 - 2 * u);
  const keep = 1 - e;
  out.x += (standX - out.x) * e;
  out.z += (standZ - out.z) * e;
  out.yaw += wrapAngle(standYaw - out.yaw) * e;
  // Back upright the short way round
  out.tumble = wrapAngle(out.tumble) * keep;
  out.y = getGroundY(out.x, out.z) + restHeight(out.tumble);
  // Arms push off the ground on the way up
  out.armLx = wrapAngle(out.armLx) * keep - Math.sin(u * Math.PI) * 0.8;
  out.armRx = wrapAngle(out.armRx) * keep - Math.sin(u * Math.PI) * 0.8;
  out.armLz = 0.09 + (out.armLz - 0.09) * keep;
  out.armRz = 0.09 + (out.armRz - 0.09) * keep;
  out.legLx *= keep;
  out.legRx *= keep;
  out.legSplay *= keep;
  out.headX *= keep;
}

import type { CarDriftSpec, DriftCarState } from './driftPhysics';

/**
 * Load transfer, tyre grip budget and differential. The engine side only hands over its pull
 * (m/s^2); this file decides how much of it reaches the ground, which wheels spin and how much
 * cornering grip is left. Closed form, no wheel-speed integration, no allocation.
 */

/** Open: the lighter wheel limits both. Limited slip: the other wheel gets a multiple. Welded: both turn together. */
export const Differential = { Open: 0, Limited: 1, Welded: 2 } as const;
export type DifferentialKind = 0 | 1 | 2;

/** How rigidly the two driven wheels are tied together (drives the keyboard drift aids too) */
export const DIFF_LOCK: readonly number[] = [0, 0.75, 1];

/** The same for one car: the plates of a limited slip can be set up */
export function diffLock(spec: CarDriftSpec): number {
  const kind = spec.differential ?? 0;
  return kind === Differential.Limited ? spec.diffAccel ?? DIFF_LOCK[kind] : DIFF_LOCK[kind];
}

/** Limited slip as set up: 1 = the factory plates (75% on the gas, 50% off it) */
const accelLock = (spec: CarDriftSpec) => (spec.diffAccel ?? 0.75) / 0.75;
const coastLock = (spec: CarDriftSpec) => (spec.diffDecel ?? 0.5) / 0.5;

/** Torque the gripping wheel gets as a multiple of the slipping one, plus a fixed preload (m/s^2) */
const DIFF_BIAS: readonly number[] = [1, 4, Infinity];
const DIFF_PRELOAD: readonly number[] = [0.35, 1.5, 0];
/** Surplus pull (m/s^2) that spins both wheels of a limited-slip axle */
const LSD_GRAB = 3.5;
/** ...and they let go more gently than a welded axle */
const LSD_SIDE_LOSS = 0.85;
/** Resistance to turning because the driven wheels cannot differ in speed */
const DIFF_SCRUB: readonly number[] = [0, 0.22, 1];
/** Same on the gas: the tyres are busy pulling */
const DIFF_SCRUB_POWER: readonly number[] = [0, 0.15, 0.2];

const G = 9.81;
/** Longitudinal grip of one axle at its static load (m/s^2 of car acceleration) */
const AXLE_TRACTION = 8.6;
/** Centre of gravity height as a share of the body height */
const CG_SHARE = 0.36;
/** Share of the weight on the front axle of a front-engined car */
export const FRONT_WEIGHT = 0.52;
/** Weight of the engine and gearbox sits right on the driven axle of a front-wheel-drive car */
const FWD_TRACTION = 1.2;
/** A tyre spinning sideways grips this much less, so a slide under power keeps going until you lift */
const SPIN_GRIP_LOSS = 0.5;
/** Share of that loss when the tyre spins going straight ahead (launch) */
const STRAIGHT_SPIN_SHARE = 0.42;
/** Spin of a tyre that has only just let go (0..1) */
const SPIN_START = 0.4;
/** Cornering grip a spinning tyre loses: base + share of the car's `throttleOversteer` */
const SIDE_LOSS_BASE = 0.4;
const SIDE_LOSS_SPEC = 0.7;
/** AWD with a locked rear axle: pull left for the front wheels */
const LOCKED_FRONT_SHARE = 0.055;
/** How fast a wheel flares up / bites again (1/s) */
const SPIN_RATE = 14;
/** How fast the body leans onto the loaded wheels (1/s) */
const LOAD_RATE = 9;
/** Cornering (m/s^2) at which the suspension setup shows its full effect on grip (`loadGripFront` / `loadGripRear`) */
const FULL_LOAD_LAT = 10;

/** Slip of the front tyres under full braking, for the sound */
const BRAKE_SLIP = 0.4;

/** Result of the last `stepTires` call (module scratch, valid until the next one) */
export const TIRES = {
  /** Engine pull that reaches the ground (m/s^2) */
  thrust: 0,
  /** Cornering grip multipliers of the axles */
  frontLat: 1,
  rearLat: 1,
  /** Yaw torque of the tied driven wheels, as lateral-force-like units times metres */
  scrubYaw: 0,
  /** 0..1, both rear wheels slipping under power */
  rearSpin: 0,
};

/** Grip limits of the wheels this step: FL, FR, RL, RR */
const load = [1, 1, 1, 1];
const cap = [0, 0, 0, 0];
const lat = [1, 1, 1, 1];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** The most an axle can put down through its differential */
function axleLimit(left: number, diff: number, spec: CarDriftSpec): number {
  const weak = Math.min(cap[left], cap[left + 1]);
  const strong = Math.max(cap[left], cap[left + 1]);
  if (diff !== Differential.Limited) return weak + Math.min(strong, weak * DIFF_BIAS[diff] + DIFF_PRELOAD[diff]);
  const lock = accelLock(spec);
  return weak + Math.min(strong, weak * (1 + (DIFF_BIAS[diff] - 1) * lock * lock) + DIFF_PRELOAD[diff] * (spec.diffPreload ?? 1));
}

/** Split `pull` between the two wheels of an axle; updates their spin and leftover side grip */
function driveAxle(ds: DriftCarState, spec: CarDriftSpec, left: number, pull: number, diff: number, sideLoss: number, blend: number, kick: number): number {
  const right = left + 1;
  const weakI = cap[left] <= cap[right] ? left : right;
  const strongI = weakI === left ? right : left;
  const limit = axleLimit(left, diff, spec);
  const half = pull * 0.5;
  // Below the weak wheel's limit torque splits evenly, above it the rest goes where the diff allows
  const fWeak = Math.min(half, cap[weakI]);
  const fStrong = Math.min(pull - fWeak, limit - cap[weakI]);
  const over = pull - fWeak - fStrong;
  const weakSpins = half > cap[weakI] ? 1 : 0;
  const strongFull = fStrong >= cap[strongI] * 0.98;
  // Surplus torque only revs up a wheel that is already past its grip
  const flare = clamp(SPIN_START + over / Math.max(cap[weakI] + cap[strongI], 0.5), 0, 1);
  let spinWeak = weakSpins && over > 0.02 ? flare : 0;
  let spinStrong = over > 0.02 && strongFull ? flare : 0;
  // Welded wheels always break loose together; the plates of a limited slip drag both along once the surplus is big
  if (diff === Differential.Welded || (diff === Differential.Limited && over > LSD_GRAB * (2 - accelLock(spec)))) {
    spinWeak = spinStrong = over > 0.02 ? flare : 0;
  }
  // A clutch kick dumps the flywheel into the axle: both tied wheels light up, an open one just spins the light side
  if (kick > spinWeak) spinWeak = kick;
  if (kick > spinStrong && diff !== Differential.Open) spinStrong = kick;
  const spin = ds.wheelSpin;
  spin[weakI] += (spinWeak - spin[weakI]) * blend;
  spin[strongI] += (spinStrong - spin[strongI]) * blend;
  spendSideGrip(weakI, fWeak, spin[weakI], sideLoss);
  spendSideGrip(strongI, fStrong, spin[strongI], sideLoss);
  return fWeak + fStrong;
}

/** Friction ellipse: what pulling leaves for cornering; a spinning tyre keeps only a floor */
function spendSideGrip(i: number, force: number, spin: number, sideLoss: number): void {
  const used = clamp(force / Math.max(cap[i], 0.01), 0, 1);
  const rolling = Math.sqrt(1 - 0.5 * used * used);
  lat[i] = rolling + (1 - sideLoss - rolling) * clamp(spin * 2, 0, 1);
}

export function stepTires(
  ds: DriftCarState,
  spec: CarDriftSpec,
  /** Longitudinal surface grip under each wheel */
  wheelLong: readonly number[],
  /** Engine pull before any traction limit (m/s^2, 0 when off the gas) */
  pull: number,
  handbrake: boolean,
  /** Clutch kick strength 0..1 */
  kick: number,
  vFwd: number,
  omega: number,
  slipFront: number,
  slipRear: number,
  wheelbase: number,
  halfTrack: number,
  carHeight: number,
  dt: number
): typeof TIRES {
  // A bare rim takes away its own grip, not the other wheel's: with an open diff the car would not move at all
  const rimDriven = ds.bareRim >= 0 && ds.bareRim >> 1 === (spec.drivetrain === 'FWD' ? 0 : 1);
  const diff = rimDriven ? (Math.max(spec.differential ?? 0, Differential.Limited) as DifferentialKind) : spec.differential ?? Differential.Open;
  const cg = carHeight * CG_SHARE * (spec.cgScale ?? 1);
  const pitch = clamp((ds.loadLong * 2 * cg) / (G * wheelbase), -0.4, 0.4);
  const lean = (ds.loadLat * cg) / (G * halfTrack);
  const rollF = clamp(lean * (spec.rollFront ?? 1), -0.92, 0.92);
  const rollR = clamp(lean * (spec.rollRear ?? 1), -0.92, 0.92);
  // Turning left (+) leans the car onto its right wheels
  const weight = spec.frontWeight ?? FRONT_WEIGHT;
  const front = (1 - pitch) * (weight / FRONT_WEIGHT);
  const rear = (1 + pitch) * ((1 - weight) / (1 - FRONT_WEIGHT));
  load[0] = front * (1 - rollF);
  load[1] = front * (1 + rollF);
  load[2] = rear * (1 - rollR);
  load[3] = rear * (1 + rollR);

  const useF = Math.tanh(spec.frontStiffness * slipFront);
  const useR = Math.tanh(spec.rearStiffness * slipRear);
  const leftF = Math.sqrt(1 - 0.45 * useF * useF);
  const leftR = Math.sqrt(1 - 0.45 * useR * useR);
  const base = AXLE_TRACTION * 0.5 * (spec.traction ?? 1) * (spec.drivetrain === 'FWD' ? FWD_TRACTION : 1);
  for (let i = 0; i < 4; i++) {
    cap[i] = base * load[i] * wheelLong[i] * (i < 2 ? leftF : leftR) * (1 - SPIN_GRIP_LOSS * ds.wheelSpin[i] * (STRAIGHT_SPIN_SHARE + (1 - STRAIGHT_SPIN_SHARE) * Math.abs(i < 2 ? useF : useR)));
    lat[i] = 1;
  }

  const sideLoss = clamp(SIDE_LOSS_BASE + SIDE_LOSS_SPEC * spec.throttleOversteer, 0, 0.85) * (diff === Differential.Limited ? LSD_SIDE_LOSS : 1);
  const blend = 1 - Math.exp(-SPIN_RATE * dt);
  let toFront = spec.drivetrain === 'FWD' ? pull : 0;
  let toRear = spec.drivetrain === 'FWD' ? 0 : pull;
  if (spec.drivetrain === 'AWD') {
    // Viscous centre: rear-biased when the rear axle is locked up, and it feeds the axle that still grips
    toFront = pull * clamp((diff === Differential.Open ? 0.45 : LOCKED_FRONT_SHARE) - (spec.rearShift ?? 0), 0, 0.8);
    toRear = pull - toFront;
    const spareF = Math.max(0, axleLimit(0, Differential.Open, spec) - toFront);
    const spareR = Math.max(0, axleLimit(2, diff, spec) - toRear);
    const moveF = Math.min(spareF, Math.max(0, toRear - axleLimit(2, diff, spec)) * (diff === Differential.Open ? 0.8 : 0.1));
    const moveR = Math.min(spareR, Math.max(0, toFront - axleLimit(0, Differential.Open, spec)) * 0.8);
    toFront += moveF - moveR;
    toRear += moveR - moveF;
  }
  if (handbrake) toRear *= 0.3; // the rears are locked, only a slipping clutch pushes
  // AWD keeps an open front diff: the workshop part goes into the rear axle
  const frontDiff = spec.drivetrain === 'FWD' ? diff : Differential.Open;
  TIRES.thrust =
    driveAxle(ds, spec, 0, toFront, frontDiff, sideLoss * 0.6, blend, spec.drivetrain === 'FWD' ? kick : 0) + driveAxle(ds, spec, 2, toRear, diff, sideLoss, blend, spec.drivetrain === 'FWD' ? 0 : kick);

  // The outer wheel does most of the cornering, so losing the inner one costs little
  TIRES.frontLat = ((load[0] * lat[0] + load[1] * lat[1]) / (load[0] + load[1])) * (1 - pitch * 0.35);
  TIRES.rearLat = ((load[2] * lat[2] + load[3] * lat[3]) / (load[2] + load[3])) * (1 + pitch * 0.35);
  // An overloaded outer tyre gives back less than the inner one loses: moving less load than the factory car
  // pays off in hard cornering, moving more costs grip on that axle
  const hard = Math.min(1, (ds.loadLat / FULL_LOAD_LAT) ** 2);
  TIRES.frontLat *= 1 + (spec.loadGripFront ?? 0) * hard;
  TIRES.rearLat *= 1 + (spec.loadGripRear ?? 0) * hard;
  // While the body is still falling onto its side the dampers decide which axle takes the weight
  const rush = (spec.dampBalance ?? 0) * Math.abs(ds.loadRush);
  TIRES.frontLat *= 1 - rush;
  TIRES.rearLat *= 1 + rush;
  // Inner wheel turned in more: bites in slow tight corners, drags in fast ones
  TIRES.frontLat *= 1 + 0.06 * (spec.ackermann ?? 0) * Math.min(1, Math.abs(ds.steer) / 0.5) * (1 - 2 * hard);
  TIRES.rearSpin = Math.min(ds.wheelSpin[2], ds.wheelSpin[3]);

  // Tied wheels want to roll straight; once they spin or slide sideways there is nothing left to resist with
  const d = spec.drivetrain === 'FWD' ? 0 : 2;
  const speedGap = Math.tanh((omega * halfTrack) / Math.max(Math.abs(vFwd), 1) / 0.06);
  const grip = (cap[d] + cap[d + 1]) * (1 - Math.min(ds.wheelSpin[d], ds.wheelSpin[d + 1]));
  TIRES.scrubYaw = handbrake ? 0 : -speedGap * grip * halfTrack * (pull > 0 ? DIFF_SCRUB_POWER[diff] * (diff === Differential.Limited ? accelLock(spec) : 1) : coastScrub(spec, diff));
  return TIRES;
}

function coastScrub(spec: CarDriftSpec, diff: number): number {
  // Squared: plates locked all the way off the gas come close to a welded axle
  return DIFF_SCRUB[diff] * (diff === Differential.Limited ? coastLock(spec) ** 2 : 1);
}

/** Low speed: how much of the steering a tied axle lets through (parking a welded car needs more room) */
export function lowSpeedSteerShare(spec: CarDriftSpec, steer: number): number {
  return 1 - 0.24 * coastScrub(spec, spec.differential ?? 0) * Math.min(1, Math.abs(steer) / 0.3);
}

/** Lean the car on its wheels from the accelerations its tyres have just made (never from impacts) */
export function settleLoads(ds: DriftCarState, spec: CarDriftSpec, aLong: number, aLat: number, dt: number): void {
  const rate = LOAD_RATE * (spec.loadRate ?? 1) * dt;
  const dLong = clamp(aLong, -14, 14) - ds.loadLong;
  const dLat = clamp(aLat, -16, 16) - ds.loadLat;
  ds.loadLong += dLong * (1 - Math.exp(-rate * ((dLong < 0 ? spec.diveRate : spec.squatRate) ?? 1)));
  ds.loadLat += dLat * (1 - Math.exp(-rate * (spec.leanRate ?? 1)));
  ds.loadRush = clamp(dLat / 10, -1, 1);
}

/** Slip of every wheel 0..1 for smoke, marks, sound and wheel spin: only wheels that really slide */
export function updateWheelSlip(
  ds: DriftCarState,
  spec: CarDriftSpec,
  handbrake: boolean,
  /** Brake pedal 0..1 of a car rolling forward */
  brake: number,
  speed: number,
  wheelbase: number,
  halfTrack: number
): void {
  const out = ds.wheelSlip;
  const weight = spec.frontWeight ?? FRONT_WEIGHT;
  const lf = wheelbase * (1 - weight);
  const lr = wheelbase * weight;
  // Sideways speed of each axle beyond what a rolling tyre covers with its normal slip angle
  const cs = Math.cos(ds.steer);
  const sn = Math.sin(ds.steer);
  const vf = ds.vLat + ds.yawRate * lf;
  const slideF = Math.abs(vf * cs - ds.vFwd * sn) - 0.2 * speed;
  const slideR = Math.abs(ds.vLat - ds.yawRate * lr) - 0.17 * speed;
  const moving = speed > 1.2 && ds.vFwd > -0.2;
  // Front tyres pushing wide at full lock only squeal a little: no marks, no smoke
  const latF = moving ? clamp((slideF - 0.2) / 3, 0, 1) * 0.4 : 0;
  const latR = moving ? clamp((slideR - 0.2) / 3, 0, 1) : 0;
  const locked = handbrake && speed > 1.6 ? 0.88 : 0;
  // A welded axle scuffs its tyres in every tight, slow corner
  const scrub =
    speed > 0.8
      ? 0.3 * coastScrub(spec, spec.differential ?? 0) * Math.min(1, (Math.abs(ds.yawRate) * halfTrack) / Math.max(speed, 1) / 0.12)
      : 0;
  // Hard braking: the front tyres squeal at the edge of locking up, too little for smoke or marks
  const brakeF = clamp((brake - 0.6) / 0.4, 0, 1) * clamp((speed - 3) / 6, 0, 1) * BRAKE_SLIP;
  const tiedFront = spec.drivetrain === 'FWD';
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    let s = Math.max(front ? latF : Math.max(latR, locked), ds.wheelSpin[i] * 0.95);
    if (front === tiedFront) s = Math.max(s, scrub);
    if (front) s = Math.max(s, brakeF);
    out[i] = clamp(s, 0, 1);
  }
  ds.frontWheelSlip = Math.max(out[0], out[1]);
  ds.rearWheelSlip = Math.max(out[2], out[3]);
}

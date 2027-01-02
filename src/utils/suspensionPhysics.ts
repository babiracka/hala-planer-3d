import { getGroundY } from './geometry';
import { sinkAt } from './softGround';
import { trackKerbLift } from './surfaces';
import { isOverDeck, trailerSurfaceY } from './trailer';

/**
 * Sprung-body state of one car: heave / pitch / roll deviations from the road pose,
 * each a damped spring (mass-spring-damper) excited by chassis acceleration and road shape.
 * All fields are plain scalars so stepping never allocates.
 */
export interface SuspensionState {
  /** Body heave relative to the road (m, positive = extended / body up) */
  heave: number;
  heaveVel: number;
  /** Suspension pitch relative to the road (rad, positive = nose down) */
  bodyPitch: number;
  pitchVel: number;
  /** Suspension roll relative to the road (rad, positive = left side up / leaning right) */
  bodyRoll: number;
  rollVel: number;
  /** Road pose under the 4 contact patches */
  roadY: number;
  /** Part of roadY that is kerbs of a race track (m) */
  roadKerb: number;
  roadPitch: number;
  roadRoll: number;
  roadYVel: number;
  roadPitchVel: number;
  roadRollVel: number;
  /** False until the first road sample (avoids a huge kick on spawn / teleport) */
  roadReady: boolean;
  /** Final world pose of the body: road + suspension deviation */
  chassisY: number;
  chassisPitch: number;
  chassisRoll: number;
  /** Wheels off the road: over a crest or an edge */
  airborne: boolean;
  /** Height of the wheels above the road (m) */
  airHeight: number;
  /** World vertical velocity of the car (m/s), on the ground that of the road under it */
  airVy: number;
  /** What the pose in the air adds to that of the road (rad); fades out after landing */
  airPitch: number;
  airRoll: number;
  /** How hard the road presses the car up compared with a flat one: less over a crest, more in a dip (1 = flat) */
  gLoad: number;
  /** One-shot: how hard the wheels hit the road this frame (m/s) */
  landingSpeed: number;
  /** Height the car would have if it flew freely, minus the road (m); the springs reach down the first part of it */
  airGap: number;
  /** Tied to a trailer: hills do not lift it */
  tied: boolean;
  /** How far every wheel has sunk into mud, ruts or water (m): FL, FR, RL, RR */
  sink: number[];
  flightX: number;
  flightZ: number;
  flightRoadY: number;
  flightRoadVy: number;
  flightPitch: number;
  flightRoll: number;
}

export interface SuspensionSpec {
  /** Natural frequency of heave & pitch (Hz). Higher = stiffer springs. */
  suspFreqHz: number;
  /** Damping ratio (<1 overshoots; ~0.25 wallowy, ~0.5 taut) */
  suspZeta: number;
  /** The same for what the eye sees of a tuned car (missing = `suspZeta`) */
  bodyZeta?: number;
  /** Bump-stop compression travel (m); also scales pitch / roll stops */
  suspTravel: number;
  /** Static lean gain (rad per m/s^2 lateral accel) */
  rollFactor: number;
  /** Static squat/dive gain (rad per m/s^2 longitudinal accel) */
  pitchFactor: number;
}

const GRAVITY = 9.81;
/** How far the springs push the wheels down before they leave the road (m) */
const WHEEL_DROOP = 0.05;
/** The road's vertical velocity is averaged over this time (s): a kerb or a seam of the terrain is no ramp */
const ROAD_VY_TIME = 0.06;
/** ...and its change over this one (s), so that seams of the terrain do not rob the tyres of grip */
const LOAD_TIME = 0.15;
const MIN_LOAD = 0.35;
const MAX_LOAD = 1.5;
/** A bigger step up (m, and per metre driven), a deeper drop than off any roof (m) or a longer way in one frame (m) is a teleport */
const FLIGHT_STEP_UP = 0.35;
const FLIGHT_SLOPE = 0.4;
const FLIGHT_DROP = 60;
const FLIGHT_JUMP = 6;

export function createSuspensionState(): SuspensionState {
  return {
    heave: 0,
    heaveVel: 0,
    bodyPitch: 0,
    pitchVel: 0,
    bodyRoll: 0,
    rollVel: 0,
    roadY: 0,
    roadKerb: 0,
    roadPitch: 0,
    roadRoll: 0,
    roadYVel: 0,
    roadPitchVel: 0,
    roadRollVel: 0,
    roadReady: false,
    chassisY: 0,
    chassisPitch: 0,
    chassisRoll: 0,
    airborne: false,
    airHeight: 0,
    airVy: 0,
    airPitch: 0,
    airRoll: 0,
    gLoad: 1,
    landingSpeed: 0,
    airGap: 0,
    tied: false,
    sink: [0, 0, 0, 0],
    flightX: NaN,
    flightZ: NaN,
    flightRoadY: 0,
    flightRoadVy: 0,
    flightPitch: 0,
    flightRoll: 0,
  };
}

export function resetSuspension(s: SuspensionState): void {
  s.heave = 0;
  s.heaveVel = 0;
  s.bodyPitch = 0;
  s.pitchVel = 0;
  s.bodyRoll = 0;
  s.rollVel = 0;
  s.roadYVel = 0;
  s.roadPitchVel = 0;
  s.roadRollVel = 0;
  s.roadReady = false;
  groundCar(s);
}

function groundCar(s: SuspensionState): void {
  s.airborne = false;
  s.airHeight = s.airVy = s.airPitch = s.airRoll = s.airGap = s.flightRoadVy = 0;
  s.gLoad = 1;
  s.flightX = NaN;
}

/**
 * The car keeps its vertical velocity; the road can only push it up. Where the road falls away faster
 * than gravity pulls (a crest taken quickly), the wheels leave it.
 */
function stepFlight(s: SuspensionState, x: number, z: number, dt: number): void {
  s.landingSpeed = 0;
  if (dt <= 0) return;
  const moved = Math.hypot(x - s.flightX, z - s.flightZ);
  const rise = s.roadY - s.flightRoadY;
  // In the air the ground may come up as far as the car is above it: a roof or a bridge passes below
  const lost = !(moved < FLIGHT_JUMP) || rise > FLIGHT_STEP_UP + moved * FLIGHT_SLOPE + s.airHeight || rise < -FLIGHT_DROP;
  if (lost) groundCar(s);
  s.flightX = x;
  s.flightZ = z;
  s.flightRoadY = s.roadY;
  if (lost) return;

  const dVy = (rise / dt - s.flightRoadVy) * (1 - Math.exp(-dt / ROAD_VY_TIME));
  s.flightRoadVy += dVy;
  s.gLoad += (clamp(1 + dVy / dt / GRAVITY, MIN_LOAD, MAX_LOAD) - s.gLoad) * (1 - Math.exp(-dt / LOAD_TIME));
  s.airVy -= GRAVITY * dt;
  s.airGap += s.airVy * dt - rise;
  if (s.airGap <= 0 || s.tied) {
    if (s.airborne) s.landingSpeed = Math.max(0, s.flightRoadVy - s.airVy);
    s.airborne = false;
    s.airGap = 0;
    s.airVy = s.flightRoadVy;
  } else if (s.airGap > WHEEL_DROOP) {
    s.airborne = true;
  }

  s.airHeight = s.airborne ? Math.max(0, s.airGap - WHEEL_DROOP) : 0;

  if (s.airborne) {
    // It leaves the road as it stood on it, then the nose slowly drops into the direction of flight
    const flightPitch = -Math.atan2(s.airVy, Math.max(moved / dt, 5));
    const pitch = s.flightPitch + (flightPitch - s.flightPitch) * (1 - Math.exp(-1.2 * dt));
    s.airPitch = pitch - s.roadPitch;
    s.airRoll = s.flightRoll - s.roadRoll;
  } else {
    const fade = Math.exp(-14 * dt);
    s.airPitch *= fade;
    s.airRoll *= fade;
  }
  s.flightPitch = s.roadPitch + s.airPitch;
  s.flightRoll = s.roadRoll + s.airRoll;
}

/** Height of the wheels: the road's, or more while the car flies */
export function wheelsY(s: SuspensionState): number {
  return s.roadY + s.airHeight;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * A spring squeezed faster than this (m/s at the wheel) makes its damper give way, so a bump does not shove the
 * body up. Only then: the way back is always damped in full, or the car would bob as if the dampers had leaked.
 */
const DAMPER_KNEE = 0.35;
const DAMPER_FAST = 0.3;
/** ...a track damper gives way less: added to DAMPER_FAST per damping ratio above that of a taut road car */
const DAMPER_FAST_TRACK = 1;
const ROAD_ZETA = 0.5;
/** The hardest a rubber bump stop pushes the body (m/s^2) */
const STOP_ACCEL = 45;
/** Velocity reflected when hitting a bump stop (rubber stop bounce) */
const BUMP_RESTITUTION = 0.3;
/** Clamp for chassis acceleration fed into the springs (m/s^2) */
const MAX_ACCEL = 15;
/** Ceiling for non-impact accelerations fed into the springs (m/s^2), above any tyre grip */
const MAX_SUSTAINED_ACCEL = 24;
const SUBSTEPS = 4;
/** Max body angular-velocity kick from a single impact (rad/s) */
const MAX_IMPACT_KICK = 1.2;

export interface CarRoadPose {
  /** Part of `y` that is kerbs of a race track: to be left out of the next `nearY`, or the car would climb where no tile is loaded */
  kerb?: number;
  y: number;
  pitch: number;
  roll: number;
}

/** Wheels go down and come up this fast (m/s): slower than they would fall, or they would count as being in the air */
const SINK_RATE = 0.45;
export const NO_SINK: ArrayLike<number> = [0, 0, 0, 0];
const resting = [0, 0, 0, 0];

/** Where the soft ground under each wheel lets it down to */
function wheelSinks(x: number, z: number, rotY: number, carLength: number, carWidth: number, out: number[]): void {
  const [s, c] = [Math.sin(rotY), Math.cos(rotY)];
  const deck = isOverDeck(x, z, rotY);
  for (let i = 0; i < 4; i++) {
    const side = (i & 1 ? -0.4 : 0.4) * carWidth;
    const along = (i < 2 ? 0.31 : -0.31) * carLength;
    out[i] = deck ? 0 : sinkAt(x + side * c + along * s, z - side * s + along * c);
  }
}

let kerbSum = 0;
/** The ground as a wheel feels it: with the kerbs of the race tracks */
function wheelGroundY(x: number, z: number, nearY?: number): number {
  const kerb = trackKerbLift(x, z);
  kerbSum += kerb;
  return getGroundY(x, z, nearY) + kerb;
}

function roadOrDeckY(x: number, z: number, nearY?: number): number {
  return Math.max(getGroundY(x, z, nearY), trailerSurfaceY(x, z));
}

/** Effective wheelbase / track used for contact-patch sampling */
export function carWheelbase(carLength: number): number {
  return carLength * 0.62;
}
export function carTrack(carWidth: number): number {
  return carWidth * 0.84;
}

/**
 * Static pose of a car resting on the road, from the ground height under its 4 wheels.
 * The single source of truth for driven, parked and released cars, so a car never
 * jumps when it changes hands. Writes into `out` (no allocation). `nearY`: height it had a moment ago, which
 * tells a bridge from the street below it. `sink`: how far the wheels are in soft ground, default: as deep as they go.
 */
export function computeCarRoadPose(
  x: number,
  z: number,
  rotY: number,
  carLength: number,
  carWidth: number,
  out: CarRoadPose,
  nearY?: number,
  sink?: ArrayLike<number>
): CarRoadPose {
  const fx = Math.sin(rotY);
  const fz = Math.cos(rotY);
  const lx = Math.cos(rotY);
  const lz = -Math.sin(rotY);
  const wheelbase = carWheelbase(carLength);
  const track = carTrack(carWidth);
  const hw = wheelbase * 0.5;
  const ht = track * 0.5;

  // On Bogdan's trailer the wheels roll on its ramps and deck
  const surfaceY = isOverDeck(x, z, rotY) ? roadOrDeckY : wheelGroundY;
  if (!sink) wheelSinks(x, z, rotY, carLength, carWidth, resting);
  const down = sink ?? resting;
  kerbSum = 0;
  const yFL = surfaceY(x + fx * hw + lx * ht, z + fz * hw + lz * ht, nearY) - down[0];
  const yFR = surfaceY(x + fx * hw - lx * ht, z + fz * hw - lz * ht, nearY) - down[1];
  const yRL = surfaceY(x - fx * hw + lx * ht, z - fz * hw + lz * ht, nearY) - down[2];
  const yRR = surfaceY(x - fx * hw - lx * ht, z - fz * hw - lz * ht, nearY) - down[3];

  out.y = (yFL + yFR + yRL + yRR) * 0.25;
  out.kerb = kerbSum * 0.25;
  // Positive pitch = nose down (front lower than rear)
  out.pitch = Math.atan2((yRL + yRR - yFL - yFR) * 0.5, wheelbase);
  // Positive roll = left side up
  out.roll = Math.atan2((yFL + yRL - yFR - yRR) * 0.5, track);
  return out;
}

const scratchPose: CarRoadPose = { y: 0, pitch: 0, roll: 0 };

/**
 * Sample the road under the 4 contact patches and update road pose + rates.
 * The wheels follow the road at once and the body keeps its own momentum: whatever the road does
 * goes into the springs first, and only they (and the stops) move the body.
 */
function sampleRoad(
  s: SuspensionState,
  x: number,
  z: number,
  rotY: number,
  carLength: number,
  carWidth: number,
  dt: number
): void {
  wheelSinks(x, z, rotY, carLength, carWidth, resting);
  // The ground itself, above the sunken wheels and below a kerb: a road height fed back would creep down or up with them
  const ground = s.roadY - s.roadKerb + (s.sink[0] + s.sink[1] + s.sink[2] + s.sink[3]) * 0.25;
  const step = s.roadReady ? SINK_RATE * dt : Infinity;
  for (let i = 0; i < 4; i++) s.sink[i] += clamp((s.airborne ? 0 : resting[i]) - s.sink[i], -step, step);
  const pose = computeCarRoadPose(x, z, rotY, carLength, carWidth, scratchPose, s.roadReady ? ground + s.airHeight : undefined, s.sink);
  const roadY = pose.y;
  s.roadKerb = pose.kerb ?? 0;
  const roadPitch = pose.pitch;
  const roadRoll = pose.roll;

  if (!s.roadReady || Math.abs(roadY - s.roadY) > 0.35 || dt <= 0) {
    // First sample or teleport: settle on the road without a kick
    s.roadY = roadY;
    s.roadPitch = roadPitch;
    s.roadRoll = roadRoll;
    s.roadYVel = 0;
    s.roadPitchVel = 0;
    s.roadRollVel = 0;
    s.roadReady = true;
    return;
  }

  const invDt = 1 / dt;
  const yVel = (roadY - s.roadY) * invDt;
  const pVel = (roadPitch - s.roadPitch) * invDt;
  const rVel = (roadRoll - s.roadRoll) * invDt;

  // The body keeps its absolute momentum while the road under it changes rate,
  // so the deviation (body - road) receives the whole opposite velocity change. Any part left out
  // here, or a limit, would lift the body together with the wheels.
  if (!s.airborne) {
    s.heaveVel -= yVel - s.roadYVel;
    s.pitchVel -= pVel - s.roadPitchVel;
    s.rollVel -= rVel - s.roadRollVel;
  }

  s.roadY = roadY;
  s.roadPitch = roadPitch;
  s.roadRoll = roadRoll;
  s.roadYVel = yVel;
  s.roadPitchVel = pVel;
  s.roadRollVel = rVel;
}

/** Dampers of the 4 wheels over `h` seconds: `c` for heave and pitch, `cr` for roll (1/s), `fast`: what is left of them in a quick squeeze */
function stepDampers(s: SuspensionState, hw: number, ht: number, c: number, cr: number, fast: number, h: number): void {
  let heave = 0;
  let pitch = 0;
  let roll = 0;
  for (let i = 0; i < 4; i++) {
    const a = i < 2 ? -hw : hw;
    const b = (i & 1) === 0 ? ht : -ht;
    const v = s.heaveVel + a * s.pitchVel + b * s.rollVel;
    const f = v < -DAMPER_KNEE ? -DAMPER_KNEE + (v + DAMPER_KNEE) * fast : v;
    heave += f;
    pitch += f * a;
    roll += f * b;
  }
  s.heaveVel -= (c * heave * h) / 4;
  s.pitchVel -= (c * pitch * h) / (4 * hw * hw);
  s.rollVel -= (cr * roll * h) / (4 * ht * ht);
}

/**
 * Keep every wheel's spring deflection within its bump / rebound stops.
 * Corner deflection (m, + = extended) = heave + a * pitch + b * roll, where
 * a = -half-wheelbase for front / + for rear (pitch + = nose down) and
 * b = +half-track for left / - for right (roll + = left side up).
 * Symmetric Jacobi solve: all violated corners are evaluated against the same pose and
 * their minimum-change corrections averaged, so symmetric loads (pure braking, a straight
 * ramp) never create roll. A few passes converge; closing velocity bounces off the rubber,
 * which gives at most `maxKick` (m/s) per call: a kerb met in one frame must not fire the body upwards.
 */
function solveCornerStops(s: SuspensionState, hw: number, ht: number, compMax: number, extMax: number, maxKick: number): void {
  let left = maxKick;
  for (let pass = 0; pass < 4; pass++) {
    let dH = 0;
    let dP = 0;
    let dR = 0;
    let dVH = 0;
    let dVP = 0;
    let dVR = 0;
    let active = 0;
    let used = 0;
    for (let ci = 0; ci < 4; ci++) {
      const a = ci < 2 ? -hw : hw;
      const b = (ci & 1) === 0 ? ht : -ht;
      const d = s.heave + a * s.bodyPitch + b * s.bodyRoll;
      let excess = 0;
      if (d < -compMax) excess = d + compMax;
      else if (d > extMax) excess = d - extMax;
      else continue;
      active++;
      const g2 = 1 + a * a + b * b;
      const k = excess / g2;
      dH -= k;
      dP -= k * a;
      dR -= k * b;
      const vn = s.heaveVel + a * s.pitchVel + b * s.rollVel;
      // Only reflect motion that drives further into the stop
      if (vn * excess > 0) {
        const kv = clamp((1 + BUMP_RESTITUTION) * vn, -left, left) / g2;
        dVH -= kv;
        dVP -= kv * a;
        dVR -= kv * b;
        used = Math.max(used, Math.abs(kv) * g2);
      }
    }
    if (active === 0) return;
    const inv = 1 / active;
    s.heave += dH * inv;
    s.bodyPitch += dP * inv;
    s.bodyRoll += dR * inv;
    s.heaveVel += dVH * inv;
    s.pitchVel += dVP * inv;
    s.rollVel += dVR * inv;
    left -= used;
  }
}

/**
 * Advance the sprung body by dt.
 * @param aLong chassis longitudinal acceleration (m/s^2, + = speeding up forward)
 * @param aLat chassis lateral acceleration (m/s^2, + = toward the car's left)
 */
export function stepSuspension(
  s: SuspensionState,
  spec: SuspensionSpec,
  x: number,
  z: number,
  rotY: number,
  carLength: number,
  carWidth: number,
  aLong: number,
  aLat: number,
  dt: number,
  impact = false
): void {
  sampleRoad(s, x, z, rotY, carLength, carWidth, dt);
  stepFlight(s, x, z, dt);
  if (s.landingSpeed > 0.4) {
    // Springs bottom out and the nose dives
    s.heaveVel -= clamp(0.3 + s.landingSpeed * 0.62, 0.55, 2.6);
    s.pitchVel += clamp(0.2 + s.landingSpeed * 0.36, 0.4, 1.35);
  }

  if (dt > 0) {
    // An acceleration beyond what tyres can sustain is an impact: its whole velocity change
    // becomes one bounded impulse (and no sustained spring input that frame), so the body
    // response does not depend on how many frames the velocity change was spread over.
    // Sustained accelerations (braking, cornering, handbrake) always go through the springs,
    // clamped to what tyres can deliver. Only a collision frame becomes an impulse.
    const longImpact = impact && Math.abs(aLong) > MAX_ACCEL;
    const latImpact = impact && Math.abs(aLat) > MAX_ACCEL;
    const al = longImpact ? 0 : clamp(aLong, -MAX_SUSTAINED_ACCEL, MAX_SUSTAINED_ACCEL);
    const at = latImpact ? 0 : clamp(aLat, -MAX_SUSTAINED_ACCEL, MAX_SUSTAINED_ACCEL);
    const impulseLong = longImpact ? aLong * dt : 0;
    const impulseLat = latImpact ? aLat * dt : 0;

    // Accel squats rear (nose up => negative pitch); braking dives the nose.
    const targetPitch = -al * spec.pitchFactor;
    // Left turn (+aLat) leans the roof outward to the right => positive roll.
    const targetRoll = at * spec.rollFactor;
    // Hard braking / cornering loads the springs a touch (slight overall sink)
    // Off the ground nothing presses on them: they stretch
    const targetHeave = s.airborne ? spec.suspTravel * 0.6 : -Math.min(0.012, (Math.abs(al) + Math.abs(at)) * 0.0008);

    const w = 2 * Math.PI * spec.suspFreqHz;
    const w2 = w * w;
    const zeta = spec.bodyZeta ?? spec.suspZeta;
    const c = 2 * zeta * w;
    // Anti-roll bars make roll a bit stiffer than heave/pitch
    const wr = w * 1.15;
    const wr2 = wr * wr;
    const cr = 2 * zeta * wr;
    const fast = DAMPER_FAST + DAMPER_FAST_TRACK * Math.max(0, zeta - ROAD_ZETA);

    if (impulseLong !== 0) {
      s.pitchVel += clamp(-w2 * spec.pitchFactor * impulseLong, -MAX_IMPACT_KICK, MAX_IMPACT_KICK);
    }
    if (impulseLat !== 0) {
      s.rollVel += clamp(wr2 * spec.rollFactor * impulseLat, -MAX_IMPACT_KICK, MAX_IMPACT_KICK);
    }

    // Bump / rebound stops apply per wheel: heave, pitch and roll add up at each corner
    const travel = spec.suspTravel;
    const compMax = travel;
    const extMax = travel * 0.8;
    const hw = carWheelbase(carLength) * 0.5;
    const ht = carTrack(carWidth) * 0.5;

    const h = dt / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) {
      // Semi-implicit Euler: stable for w*h well below 2 even at the 50 ms frame clamp
      s.heaveVel += w2 * (targetHeave - s.heave) * h;
      s.pitchVel += w2 * (targetPitch - s.bodyPitch) * h;
      s.rollVel += wr2 * (targetRoll - s.bodyRoll) * h;
      stepDampers(s, hw, ht, c, cr, fast, h);
      s.heave += s.heaveVel * h;
      s.bodyPitch += s.pitchVel * h;
      s.bodyRoll += s.rollVel * h;

      // Bump stops (dobicie) and rebound stops at each of the 4 wheels
      solveCornerStops(s, hw, ht, compMax, extMax, STOP_ACCEL * h);
    }
  }

  s.chassisY = wheelsY(s) + s.heave;
  s.chassisPitch = s.roadPitch + s.airPitch + s.bodyPitch;
  s.chassisRoll = s.roadRoll + s.airRoll + s.bodyRoll;
}

/** Remote-car estimator state: smooths network-interpolated motion into chassis accelerations */
export interface RemoteSuspensionTracker {
  susp: SuspensionState;
  smoothSpeed: number;
  smoothYawRate: number;
  smoothLongAccel: number;
  prevRotY: number;
  ready: boolean;
}

export function createRemoteSuspensionTracker(): RemoteSuspensionTracker {
  return {
    susp: createSuspensionState(),
    smoothSpeed: 0,
    smoothYawRate: 0,
    smoothLongAccel: 0,
    prevRotY: 0,
    ready: false,
  };
}

/**
 * Approximate the body motion of a remote car (no pitch/roll on the wire) from its
 * interpolated heading and signed speed, then step the same spring-damper model.
 */
export function stepRemoteSuspension(
  t: RemoteSuspensionTracker,
  spec: SuspensionSpec,
  x: number,
  z: number,
  rotY: number,
  signedSpeed: number,
  carLength: number,
  carWidth: number,
  dt: number
): void {
  if (dt <= 0) return;
  if (!t.ready) {
    t.smoothSpeed = signedSpeed;
    t.prevRotY = rotY;
    t.smoothYawRate = 0;
    t.smoothLongAccel = 0;
    t.ready = true;
  }
  // Packets arrive at ~20 Hz, so low-pass before differentiating
  const k = 1 - Math.exp(-7 * dt);
  const prevSpeed = t.smoothSpeed;
  t.smoothSpeed += (signedSpeed - t.smoothSpeed) * k;
  const rawLong = (t.smoothSpeed - prevSpeed) / dt;
  t.smoothLongAccel += (rawLong - t.smoothLongAccel) * k;

  const dRot = Math.atan2(Math.sin(rotY - t.prevRotY), Math.cos(rotY - t.prevRotY));
  t.prevRotY = rotY;
  t.smoothYawRate += (dRot / dt - t.smoothYawRate) * k;

  stepSuspension(
    t.susp,
    spec,
    x,
    z,
    rotY,
    carLength,
    carWidth,
    t.smoothLongAccel,
    t.smoothSpeed * t.smoothYawRate,
    dt
  );
}

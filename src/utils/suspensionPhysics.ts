import { getGroundY } from './geometry';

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
}

export interface SuspensionSpec {
  /** Natural frequency of heave & pitch (Hz). Higher = stiffer springs. */
  suspFreqHz: number;
  /** Damping ratio (<1 overshoots; ~0.25 wallowy, ~0.5 taut) */
  suspZeta: number;
  /** Bump-stop compression travel (m); also scales pitch / roll stops */
  suspTravel: number;
  /** Static lean gain (rad per m/s^2 lateral accel) */
  rollFactor: number;
  /** Static squat/dive gain (rad per m/s^2 longitudinal accel) */
  pitchFactor: number;
}

export function createSuspensionState(): SuspensionState {
  return {
    heave: 0,
    heaveVel: 0,
    bodyPitch: 0,
    pitchVel: 0,
    bodyRoll: 0,
    rollVel: 0,
    roadY: 0,
    roadPitch: 0,
    roadRoll: 0,
    roadYVel: 0,
    roadPitchVel: 0,
    roadRollVel: 0,
    roadReady: false,
    chassisY: 0,
    chassisPitch: 0,
    chassisRoll: 0,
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
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Max road-borne velocity kick per frame (tyre compliance absorbs the rest) */
const MAX_HEAVE_KICK = 1.4; // m/s
const MAX_ANGLE_KICK = 1.6; // rad/s
/** Fraction of an abrupt road velocity change transmitted to the body (tyre flex) */
const ROAD_KICK_GAIN = 0.75;
/** Velocity reflected when hitting a bump stop (rubber stop bounce) */
const BUMP_RESTITUTION = 0.3;
/** Clamp for chassis acceleration fed into the springs (m/s^2) */
const MAX_ACCEL = 15;
const SUBSTEPS = 4;
/** Max body angular-velocity kick from a single impact (rad/s) */
const MAX_IMPACT_KICK = 1.2;

export interface CarRoadPose {
  y: number;
  pitch: number;
  roll: number;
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
 * jumps when it changes hands. Writes into `out` (no allocation).
 */
export function computeCarRoadPose(
  x: number,
  z: number,
  rotY: number,
  carLength: number,
  carWidth: number,
  out: CarRoadPose
): CarRoadPose {
  const fx = Math.sin(rotY);
  const fz = Math.cos(rotY);
  const lx = Math.cos(rotY);
  const lz = -Math.sin(rotY);
  const wheelbase = carWheelbase(carLength);
  const track = carTrack(carWidth);
  const hw = wheelbase * 0.5;
  const ht = track * 0.5;

  const yFL = getGroundY(x + fx * hw + lx * ht, z + fz * hw + lz * ht);
  const yFR = getGroundY(x + fx * hw - lx * ht, z + fz * hw - lz * ht);
  const yRL = getGroundY(x - fx * hw + lx * ht, z - fz * hw + lz * ht);
  const yRR = getGroundY(x - fx * hw - lx * ht, z - fz * hw - lz * ht);

  out.y = (yFL + yFR + yRL + yRR) * 0.25;
  // Positive pitch = nose down (front lower than rear)
  out.pitch = Math.atan2((yRL + yRR - yFL - yFR) * 0.5, wheelbase);
  // Positive roll = left side up
  out.roll = Math.atan2((yFL + yRL - yFR - yRR) * 0.5, track);
  return out;
}

const scratchPose: CarRoadPose = { y: 0, pitch: 0, roll: 0 };

/**
 * Sample the road under the 4 contact patches and update road pose + rates.
 * Abrupt changes in road vertical / angular velocity (ramp foot, ramp crest, hall lip)
 * become velocity kicks into the sprung body, producing compression and rebound.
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
  const pose = computeCarRoadPose(x, z, rotY, carLength, carWidth, scratchPose);
  const roadY = pose.y;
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
  // so the deviation (body - road) receives the opposite velocity change.
  s.heaveVel -= clamp((yVel - s.roadYVel) * ROAD_KICK_GAIN, -MAX_HEAVE_KICK, MAX_HEAVE_KICK);
  s.pitchVel -= clamp((pVel - s.roadPitchVel) * ROAD_KICK_GAIN, -MAX_ANGLE_KICK, MAX_ANGLE_KICK);
  s.rollVel -= clamp((rVel - s.roadRollVel) * ROAD_KICK_GAIN, -MAX_ANGLE_KICK, MAX_ANGLE_KICK);

  s.roadY = roadY;
  s.roadPitch = roadPitch;
  s.roadRoll = roadRoll;
  s.roadYVel = yVel;
  s.roadPitchVel = pVel;
  s.roadRollVel = rVel;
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
  dt: number
): void {
  sampleRoad(s, x, z, rotY, carLength, carWidth, dt);

  if (dt > 0) {
    const al = clamp(aLong, -MAX_ACCEL, MAX_ACCEL);
    const at = clamp(aLat, -MAX_ACCEL, MAX_ACCEL);
    // Velocity change beyond the sustained-accel clamp (impacts) is an impulse:
    // the same delta-v gives the same body kick at any frame rate.
    const impulseLong = (aLong - al) * dt;
    const impulseLat = (aLat - at) * dt;

    // Accel squats rear (nose up => negative pitch); braking dives the nose.
    const targetPitch = -al * spec.pitchFactor;
    // Left turn (+aLat) leans the roof outward to the right => positive roll.
    const targetRoll = at * spec.rollFactor;
    // Hard braking / cornering loads the springs a touch (slight overall sink)
    const targetHeave = -Math.min(0.012, (Math.abs(al) + Math.abs(at)) * 0.0008);

    const w = 2 * Math.PI * spec.suspFreqHz;
    const w2 = w * w;
    const c = 2 * spec.suspZeta * w;
    // Anti-roll bars make roll a bit stiffer than heave/pitch
    const wr = w * 1.15;
    const wr2 = wr * wr;
    const cr = 2 * spec.suspZeta * wr;

    if (impulseLong !== 0) {
      s.pitchVel += clamp(-w2 * spec.pitchFactor * impulseLong, -MAX_IMPACT_KICK, MAX_IMPACT_KICK);
    }
    if (impulseLat !== 0) {
      s.rollVel += clamp(wr2 * spec.rollFactor * impulseLat, -MAX_IMPACT_KICK, MAX_IMPACT_KICK);
    }

    // Stops sized so a wheel arch never travels more than ~1.25x the spring travel
    const travel = spec.suspTravel;
    const heaveMin = -travel;
    const heaveMax = travel * 0.8;
    const pitchLim = (travel * 1.25) / (carWheelbase(carLength) * 0.5);
    const rollLim = (travel * 1.25) / (carTrack(carWidth) * 0.5);

    const h = dt / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) {
      // Semi-implicit Euler: stable for w*h well below 2 even at the 50 ms frame clamp
      s.heaveVel += (w2 * (targetHeave - s.heave) - c * s.heaveVel) * h;
      s.heave += s.heaveVel * h;
      s.pitchVel += (w2 * (targetPitch - s.bodyPitch) - c * s.pitchVel) * h;
      s.bodyPitch += s.pitchVel * h;
      s.rollVel += (wr2 * (targetRoll - s.bodyRoll) - cr * s.rollVel) * h;
      s.bodyRoll += s.rollVel * h;

      // Bump stops (dobicie) and rebound stops: clamp and bounce off the rubber
      if (s.heave < heaveMin) {
        s.heave = heaveMin;
        if (s.heaveVel < 0) s.heaveVel = -s.heaveVel * BUMP_RESTITUTION;
      } else if (s.heave > heaveMax) {
        s.heave = heaveMax;
        if (s.heaveVel > 0) s.heaveVel = -s.heaveVel * BUMP_RESTITUTION;
      }
      if (s.bodyPitch < -pitchLim || s.bodyPitch > pitchLim) {
        s.bodyPitch = clamp(s.bodyPitch, -pitchLim, pitchLim);
        if (s.bodyPitch * s.pitchVel > 0) s.pitchVel = -s.pitchVel * BUMP_RESTITUTION;
      }
      if (s.bodyRoll < -rollLim || s.bodyRoll > rollLim) {
        s.bodyRoll = clamp(s.bodyRoll, -rollLim, rollLim);
        if (s.bodyRoll * s.rollVel > 0) s.rollVel = -s.rollVel * BUMP_RESTITUTION;
      }
    }
  }

  s.chassisY = s.roadY + s.heave;
  s.chassisPitch = s.roadPitch + s.bodyPitch;
  s.chassisRoll = s.roadRoll + s.bodyRoll;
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

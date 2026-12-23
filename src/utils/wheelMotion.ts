import type * as THREE from 'three';
import type { DriftCarState, DrivetrainType } from './driftPhysics';
import type { RemoteCarLiveState } from './multiplayer';
import { RigWheel, WheelRig, getWheelRig, wheelRollingRadius } from './wheelRig';

/**
 * Per-frame wheel motion: rolling from the car's velocity, wheelspin / lock-ups, and Ackermann steering.
 * Allocation-free; call once per frame only for cars that move (driven locally or by a remote player).
 * Parked cars are never updated, so they keep the steering angle they were left with.
 */

export interface WheelMotionInput {
  /** Signed forward speed along car +Z (m/s) */
  vFwd: number;
  /** Lateral speed along car +X / left (m/s) */
  vLat: number;
  /** Yaw rate (rad/s, positive = left turn) */
  yawRate: number;
  /** Bicycle-model front steering angle (rad, positive = left) */
  steer: number;
  drivetrain: DrivetrainType;
  /** 0..1 */
  throttle: number;
  /** Rear wheels locked */
  handbrake: boolean;
  /** Clutch kick: drive wheels flare up even at low speed */
  clutchKick: boolean;
  /** Throttle held but the car is pinned (wall, another car): pure burnout */
  blocked: boolean;
  /** 0..1 wheelspin per wheel from the drift model: FL, FR, RL, RR */
  wheelSpin: ArrayLike<number>;
}

const NO_SPIN: ArrayLike<number> = [0, 0, 0, 0];

export function createWheelMotionInput(): WheelMotionInput {
  return {
    vFwd: 0,
    vLat: 0,
    yawRate: 0,
    steer: 0,
    drivetrain: 'RWD',
    throttle: 0,
    handbrake: false,
    clutchKick: false,
    blocked: false,
    wheelSpin: NO_SPIN,
  };
}

const TWO_PI = Math.PI * 2;
/** Max road-wheel angle after Ackermann (rad, ~63 deg) */
const MAX_WHEEL_STEER = 1.1;
/** Surface speed a fully slipping drive wheel adds on top of the road speed (m/s) */
const WHEELSPIN_SURFACE_SPEED = 16;
/** Burnout surface speed when the throttle is held against a wall / at a clutch-kick launch (m/s) */
const BURNOUT_SURFACE_SPEED = 13;
/** How fast spin follows its target (1/s): wheels flare up and grip back quickly, not instantly */
const SPIN_FOLLOW_RATE = 10;

/**
 * Ackermann road-wheel angle for one front wheel from the bicycle-model angle.
 * The inner wheel (on the side the car turns to) steers more than the outer one.
 * `sideSign` +1 = left (+X), so with steer > 0 (left turn) the left wheel is the inner one.
 */
export function ackermannAngle(steer: number, sideSign: number, wheelbase: number, track: number): number {
  if (Math.abs(steer) < 1e-4) return steer;
  const t = Math.tan(steer);
  // tan(d) = L*t / (L - s*(T/2)*t); keep the denominator safely positive near full lock
  const denom = Math.max(wheelbase - sideSign * track * 0.5 * t, wheelbase * 0.25);
  const angle = Math.atan((wheelbase * t) / denom);
  return Math.max(-MAX_WHEEL_STEER, Math.min(MAX_WHEEL_STEER, angle));
}

function isDriven(drivetrain: DrivetrainType, front: boolean): boolean {
  return drivetrain === 'AWD' || (drivetrain === 'FWD') === front;
}

/** Rolling speed of a wheel along its own heading (m/s), from the car's planar motion */
function wheelRollSpeed(w: RigWheel, steerAngle: number, input: WheelMotionInput): number {
  const x = w.pivot.position.x;
  const z = w.pivot.position.z;
  // Contact-point velocity in car space: v + omega (Y) x r -> (vLat + w*z, vFwd - w*x)
  const vx = input.vLat + input.yawRate * z;
  const vz = input.vFwd - input.yawRate * x;
  return vx * Math.sin(steerAngle) + vz * Math.cos(steerAngle);
}

/** Advance all 4 wheels by dt (s). Writes pivot.rotation.y and spin.rotation.x. */
export function updateWheelRig(rig: WheelRig, input: WheelMotionInput, dt: number): void {
  const follow = 1 - Math.exp(-SPIN_FOLLOW_RATE * dt);
  for (let i = 0; i < rig.wheels.length; i++) {
    const w = rig.wheels[i];
    if (w.detached) continue;
    const front = w.axle === 'front';
    const steer = front ? ackermannAngle(input.steer, w.sideSign, rig.wheelbase, rig.frontTrack) : 0;
    w.steer = steer;
    w.pivot.rotation.y = steer * rig.steerScale;

    const radius = wheelRollingRadius(w);
    const roll = wheelRollSpeed(w, steer, input);
    let target = roll / radius;
    let locked = false;

    if (!front && input.handbrake) {
      locked = true;
      target = 0;
    } else if (input.throttle > 0 && input.vFwd > -0.5 && isDriven(input.drivetrain, front)) {
      const slip = input.wheelSpin[(front ? 0 : 2) + (w.sideSign > 0 ? 0 : 1)] || 0;
      const lowSpeed = 1 - Math.min(1, Math.abs(input.vFwd) / 12);
      let extra = WHEELSPIN_SURFACE_SPEED * slip;
      if (input.blocked) extra = Math.max(extra, BURNOUT_SURFACE_SPEED);
      // An open diff sends the kick to one wheel only
      if (input.clutchKick && slip > 0.1) extra = Math.max(extra, BURNOUT_SURFACE_SPEED * lowSpeed);
      // FWD + handbrake = front-wheel burnout with the rear held
      if (front && input.handbrake) extra = Math.max(extra, BURNOUT_SURFACE_SPEED * lowSpeed);
      target = (Math.max(roll, 0) + extra * input.throttle) / radius;
    }

    w.spinRate = locked ? 0 : w.spinRate + (target - w.spinRate) * follow;
    let a = w.spinAngle + w.spinRate * dt;
    if (a > TWO_PI || a < -TWO_PI) a %= TWO_PI;
    w.spinAngle = a;
    w.spin.rotation.x = a;
  }
}

/** Shared scratch input: wheel updates run one after another on the render thread */
const scratch = createWheelMotionInput();

/** Wheels of the locally driven car, straight from the drift model and the pressed controls */
export function updateDrivenCarWheels(
  carGroup: THREE.Object3D | null | undefined,
  ds: DriftCarState,
  controls: { throttle: number; handbrake: number; clutchKick: number },
  drivetrain: DrivetrainType,
  dt: number
): void {
  const rig = carGroup ? getWheelRig(carGroup) : null;
  if (!rig) return;
  scratch.vFwd = ds.vFwd;
  scratch.vLat = ds.vLat;
  scratch.yawRate = ds.yawRate;
  scratch.steer = ds.steer;
  scratch.drivetrain = drivetrain;
  scratch.throttle = controls.throttle;
  scratch.handbrake = controls.handbrake > 0;
  scratch.clutchKick = controls.clutchKick > 0 && controls.throttle > 0;
  scratch.blocked = controls.throttle > 0 && ds.colliding && Math.abs(ds.vFwd) < 0.6;
  scratch.wheelSpin = ds.wheelSpin;
  updateWheelRig(rig, scratch, dt);
}

/**
 * Wheels of a remote player's car from its interpolated pose. Steering comes from the `steer`
 * field of `car_state`; no pedals on the wire, so wheelspin is guessed from the slip of each wheel.
 */
export function updateRemoteCarWheels(
  carGroup: THREE.Object3D | null | undefined,
  rc: RemoteCarLiveState,
  signedSpeed: number,
  yawRate: number,
  drivetrain: DrivetrainType,
  dt: number
): void {
  const rig = carGroup ? getWheelRig(carGroup) : null;
  if (!rig) return;
  const c = Math.cos(rc.interpRotY);
  const s = Math.sin(rc.interpRotY);
  scratch.vFwd = signedSpeed;
  scratch.vLat = rc.vx * c - rc.vz * s;
  scratch.yawRate = yawRate;
  scratch.steer = rc.interpSteer;
  scratch.drivetrain = drivetrain;
  // A sideways slide is the same for both wheels of an axle, so a difference means one of them spins
  const slip = rc.wheelSlip ?? NO_SPIN;
  const oneSpins = Math.abs(slip[2] - slip[3]) > 0.3 || Math.abs(slip[0] - slip[1]) > 0.3;
  scratch.throttle = (rc.isDrifting || oneSpins) && signedSpeed > 0.5 ? 1 : 0;
  scratch.handbrake = false;
  scratch.clutchKick = false;
  scratch.blocked = false;
  scratch.wheelSpin = slip;
  updateWheelRig(rig, scratch, dt);
}

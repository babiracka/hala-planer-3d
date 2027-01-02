import type { CatalogItem, ObjectKind } from '../types';
import { downforceGrip } from './bodyKit';
import {
  applyFlatTires, applyRoughGround, applySoftGround, applySurfaceBodyShake, CAR_DRIFT_SPECS, clamp, DRAFT_DOWNFORCE, DRAFT_DRAG, drivenAxleAccel,
  EASE_DECEL, isPositionInsideHall, MAX_STEP_DIST, moveAndCollide, REVERSE_ACCEL, scoreDrift, settleTelemetry, SIDE_DRAG, smoothstep,
  updateSurfaceContact, type CarDriftSpec, type DriftCarState, type DriftInput, type DriveHooks,
} from './driftPhysics';
import { stepTyre, TYRE_OUT, type TyreGround, type TyreParams, type TyreState } from './realTyre';
import { SURFACE_PARAMS } from './surfaces';
import { Differential } from './tireModel';

/**
 * Realistic driving (a trial): every wheel has its own load, revs, slip and tyre temperature, the body leans on
 * springs, and slides come out of the forces instead of being steered by rules. Runs at 1 kHz.
 *
 * Forward = x, left = y, up = z; turning left, leaning left side up and nose down are positive.
 * Wheels: FL, FR, RL, RR. Engine, gearbox, hills, flight and collisions stay the game's own.
 */

interface AxleData {
  /** Distance from the centre of gravity, + = ahead (m) */
  x: number;
  /** Per wheel: spring (N/m), damper (N·s/m), anti-roll bar (N/m) */
  spring: number;
  damper: number;
  bar: number;
  /** Height of the roll centre (m), share of the pull or braking the links carry instead of the springs */
  rollCentre: number;
  anti: number;
  /** Share of the braking */
  brake: number;
}

interface RealCar {
  mass: number;
  /** Mass that does not ride on the springs, per wheel (kg) */
  unsprung: number;
  inertiaRoll: number;
  inertiaPitch: number;
  inertiaYaw: number;
  cgHeight: number;
  halfTrack: number;
  front: AxleData;
  rear: AxleData;
  /** Hardest pull of first gear at the wheels (N) */
  maxThrust: number;
  /** Total braking force the brakes can make (N) */
  brakeForce: number;
  tyre: TyreParams;
}

/** Estimates for a stock car on good road tyres, not measurements */
const E46: RealCar = {
  mass: 1430, unsprung: 38,
  inertiaRoll: 520, inertiaPitch: 2000, inertiaYaw: 2200,
  cgHeight: 0.5, halfTrack: 0.745,
  front: { x: 1.336, spring: 27e3, damper: 2600, bar: 17e3, rollCentre: 0.06, anti: 0.06, brake: 0.66 },
  rear: { x: -1.389, spring: 29e3, damper: 2600, bar: 6e3, rollCentre: 0.1, anti: 0.1, brake: 0.34 },
  maxThrust: 9200, brakeForce: 17500,
  tyre: { radius: 0.316, fz0: 3500, cLong: 24, cLat: 18, muPeak: 1.08, slideRatio: 0.8, vFall: 7, loadSens: 0.12, relax: 0.25, halfPatch: 0.06, tempOpt: 80 },
};
/** The same platform under both; the cars listed here are the ones in hasRealDriving() */
const REAL_CARS: Partial<Record<ObjectKind, RealCar>> = {
  bmw_e46_coupe: E46,
  bmw_e46_compact: { ...E46, mass: 1390, inertiaPitch: 1850, inertiaYaw: 2050 },
};

const G = 9.81;
const STEP = 0.001;
const WHEEL_INERTIA = 1.2;
/** Flywheel as the driven wheels feel it (kg·m²): kg·m² of the engine times gearing squared, up to a limit */
const ENGINE_INERTIA = 0.12;
const ENGINE_INERTIA_MAX = 10;
/** Wheel surface speed over road speed that shows as full wheelspin (wheelMotion.ts) */
const SPIN_SHOWN = 16;
/** Slip at which ABS lets go and traction control steps in; sliding or kicking the clutch asks for wheelspin */
const ABS_SLIP = 0.12;
const TC_SLIP = 0.1;
const TC_SLIP_SLIDE = 0.45;
/** Loose ground: friction while sliding does not fall, the tyre digs in */
const LOOSE_FALL = 0.15;
const LOOSE_PLOUGH = 0.12;
/** Engine braking and the handbrake compared with the arcade numbers */
const COAST_SHARE = 0.45;
const HANDBRAKE_TORQUE = 2600;
/** Best angle of the front tyres (rad), and the most the assist asks of them in a slide */
const BEST_SLIP = 0.13;
const CATCH_SLIP = 0.2;
/** Angle of a slide with the steering key held (rad) */
const SLIDE_ANGLE = 0.62;

interface RealState {
  /** Wheel revs (rad/s) */
  spin: number[];
  tyre: TyreState[];
  fz: number[];
  abs: number[];
  /** Forces of the last step, wheel by wheel: along the car, to the left (N) */
  fx: number[];
  fy: number[];
  heave: number; heaveV: number;
  roll: number; rollV: number;
  pitch: number; pitchV: number;
  /** Traction control 0..1, 1 = all the power */
  tc: number;
  /** Torque through the differential last step (N·m) */
  drive: number;
  /** Sideways acceleration (m/s², smoothed) */
  ay: number;
}

const states = new WeakMap<DriftCarState, RealState>();
function stateOf(ds: DriftCarState, radius: number): RealState {
  let st = states.get(ds);
  if (!st) {
    const four = (v: number) => [v, v, v, v];
    st = {
      spin: four((ds.vx * Math.sin(ds.rotY) + ds.vz * Math.cos(ds.rotY)) / radius), tyre: four(0).map(() => ({ ux: 0, uy: 0, temp: 60 })),
      fz: four(0), abs: four(1), fx: four(0), fy: four(0),
      heave: 0, heaveV: 0, roll: 0, rollV: 0, pitch: 0, pitchV: 0, tc: 1, drive: 0, ay: 0,
    };
    states.set(ds, st);
  }
  return st;
}
/** The other physics has driven meanwhile: start afresh */
export function forgetRealState(ds: DriftCarState): void {
  states.delete(ds);
}
/** Speed of the driven wheels' tread (m/s): what the engine and the gearbox turn with */
export function realWheelSpeed(ds: DriftCarState, kind: ObjectKind): number | undefined {
  const st = states.get(ds);
  const car = REAL_CARS[kind];
  return st && car ? (st.spin[2] + st.spin[3]) * 0.5 * car.tyre.radius : undefined;
}

const ground: TyreGround[] = [0, 1, 2, 3].map(() => ({ mu: 1, fall: 1, stiffness: 1, plough: 0 }));
const squeeze = [0, 0, 0, 0];
const cap = [0, 0, 0, 0];
const slide = [0, 0, 0, 0];

/** Where the front wheels go: keys and the stick ask for a tyre angle, and in a slide the wheels follow it like hands would let them */
function steerCar(ds: DriftCarState, st: RealState, input: DriftInput, spec: CarDriftSpec, car: RealCar, vx: number, vy: number, dt: number): void {
  if (input.steerDirect != null) {
    // A real steering wheel gets no help at all
    ds.steer += clamp(clamp(input.steerDirect, -1, 1) * spec.maxSteerDrift - ds.steer, -12 * dt, 12 * dt);
    return;
  }
  const u = clamp(input.steerLeft - input.steerRight, -1, 1);
  const speed = Math.hypot(vx, vy);
  const moving = vx > 0 ? smoothstep(3, 7, speed) : 0;
  const heading = Math.atan2(vy + ds.yawRate * car.front.x, Math.max(vx, 2));
  const rearSlip = Math.abs(Math.atan2(vy + ds.yawRate * car.rear.x, Math.max(vx, 2)));
  const sliding = smoothstep(0.1, 0.22, rearSlip) * moving;

  const parked = u * spec.maxSteerNormal;
  // Gripping: up to the best angle of the front tyres, measured from where they are heading
  const grip = u === 0 ? 0 : clamp(heading * Math.min(1, Math.abs(u) * 2) + u * BEST_SLIP, u > 0 ? 0 : -spec.maxSteerNormal, u > 0 ? spec.maxSteerNormal : 0);
  // Sliding: a key into the turn asks for a wide angle, against it for the way out; let go, it closes slowly
  const beta = Math.atan2(vy, Math.max(vx, 1));
  const betaRate = u === 0 ? -0.6 * beta : clamp(1.6 * (-u * SLIDE_ANGLE - beta), -1.4, 1.4);
  const wanted = st.ay / Math.max(speed, 3) - betaRate;
  const drift = heading + clamp(0.24 * (wanted - ds.yawRate), -CATCH_SLIP, CATCH_SLIP);

  const max = spec.maxSteerNormal + (spec.maxSteerDrift - spec.maxSteerNormal) * sliding;
  const target = clamp(parked + (grip + (drift - grip) * sliding - parked) * moving, -max, max);
  const rate = (3 + 5 * sliding) * (spec.steerRate ?? 1) * dt;
  ds.steer += clamp((target - ds.steer) * (1 - Math.exp(-22 * dt)), -rate, rate);
}

/** Pulling away on loose ground the wheels may spin this much more: that is how a car digs itself in */
const LOOSE_START_SLIP = 1.5;

export function stepRealDriving(ds: DriftCarState, input: DriftInput, carSpec: CatalogItem, spec: CarDriftSpec, dt: number, hooks: DriveHooks): void {
  const car = REAL_CARS[carSpec.kind];
  const stock = CAR_DRIFT_SPECS[carSpec.kind];
  const drive = input.drive;
  if (!car || !drive) return;
  if (drive.dead) input = { ...input, throttle: 0, clutchKick: 0 };
  const st = stateOf(ds, car.tyre.radius);
  const { tyre, front, rear, mass, halfTrack } = car;
  const inside = isPositionInsideHall(ds.x, ds.z);

  // === Ground, tuning and air: once a frame ===
  const speed0 = Math.hypot(ds.vx, ds.vz);
  const sc = updateSurfaceContact(ds, carSpec, spec);
  if (spec.roughLoss) applyRoughGround(sc, spec.roughLoss);
  applySoftGround(sc, ds, carSpec, spec, dt);
  applyFlatTires(sc, ds.flatTires, speed0);
  const downShare = 1 - DRAFT_DOWNFORCE * ds.draft;
  for (let i = 0; i < 4; i++) {
    const f = i < 2;
    const lat = f ? sc.frontLat / Math.max(sc.frontLong, 0.01) : sc.rearLat / Math.max(sc.rearLong, 0.01);
    const loose = SURFACE_PARAMS[ds.wheelSurfaces[i]].fx !== 'rubber';
    const g = ground[i];
    // Tuned tyres count by how much better they are than the factory ones
    const tuned = f ? spec.frontGrip / stock.frontGrip : spec.rearGrip / stock.rearGrip;
    g.mu = sc.wheelLong[i] * (1 + lat) * 0.5 * tuned * downforceGrip(((f ? spec.downforceFront : spec.downforceRear) ?? 0) * downShare, ds.vFwd);
    g.stiffness = (f ? (sc.frontStiff * spec.frontStiffness) / stock.frontStiffness : (sc.rearStiff * spec.rearStiffness) / stock.rearStiffness) * (loose ? 0.6 : 1);
    g.fall = loose ? LOOSE_FALL : 1;
    g.plough = loose ? LOOSE_PLOUGH : 0;
  }
  const drag = spec.aeroDrag * (1 - DRAFT_DRAG * ds.draft);
  const refFwd = inside ? spec.maxSpeedInside : spec.maxSpeedOutside * sc.topSpeed;
  const maxRev = inside ? Math.min(3, spec.maxReverseSpeed) : spec.maxReverseSpeed;
  const thrustLimit = car.maxThrust * (stock.engineAccel > 0 ? spec.engineAccel / stock.engineAccel : 1);
  const springs = (spec.suspFreqHz / stock.suspFreqHz) ** 2;
  const damping = (spec.suspFreqHz / stock.suspFreqHz) * (spec.suspZeta / stock.suspZeta);
  const cg = car.cgHeight * (spec.cgScale ?? 1);

  // === Pedals ===
  const manual = drive.manual;
  const reverse = manual ? drive.gear === -1 : !input.throttle && input.brakeRev > 0 && ds.vFwd < 0.25 && !drive.dead;
  const forwardGas = manual && drive.gear < 1 ? 0 : input.throttle;
  const backing = reverse && ds.vFwd < 0.25 ? (manual ? input.throttle : input.brakeRev) : 0;
  let brake = reverse && !manual ? 0 : input.brakeRev;
  // The pedal for one direction brakes a car that still rolls the other way
  if (forwardGas && ds.vFwd < -0.25) brake = Math.max(brake, forwardGas);
  if (manual && reverse && ds.vFwd > 0.25) brake = Math.max(brake, input.throttle);
  const gas = forwardGas && ds.vFwd >= -0.25 ? forwardGas : 0;
  // Nothing pressed and hardly rolling: the car stays where it is
  const hold = !gas && !backing && !brake && speed0 < 0.4 ? 0.15 : 0;

  // Flywheel and gears: the taller the gear, the less of it the wheels feel
  const gearing = drive.gearTop ? (680 * tyre.radius) / drive.gearTop : 8;
  const engineI = drive.gear === 0 ? 0 : Math.min(ENGINE_INERTIA_MAX, ENGINE_INERTIA * gearing * gearing) * 0.5;
  const rearI = WHEEL_INERTIA + engineI;
  // The pull was measured on the whole car, so what the flywheel eats comes on top
  const massFactor = 1 + (2 * engineI) / (mass * tyre.radius * tyre.radius);

  const diff = spec.differential ?? Differential.Open;
  const preload = diff === Differential.Welded ? Infinity : diff === Differential.Limited ? 60 * (spec.diffPreload ?? 1) : 15;
  const ramp = diff === Differential.Limited ? 0.45 * ((spec.diffAccel ?? 0.75) / 0.75) : 0.04;
  const coastRamp = diff === Differential.Limited ? 0.2 * ((spec.diffDecel ?? 0.5) / 0.5) : 0.04;

  const substeps = Math.max(4, Math.ceil(dt / 0.005), Math.ceil((speed0 * dt) / MAX_STEP_DIST));
  const subDt = dt / substeps;
  const micro = Math.max(1, Math.ceil(subDt / STEP - 1e-6));
  const h = subDt / micro;
  const sprung = mass - 4 * car.unsprung;
  const base = front.x - rear.x;
  const staticF = (sprung * -rear.x) / base / 2;
  const staticR = (sprung * front.x) / base / 2;

  ds.colliding = false;
  ds.impactSpeed = 0;
  ds.impactOtherId = null;
  let struck: string | null = null;

  for (let step = 0; step < substeps; step++) {
    let { vx: wx, vz: wz, yawRate: omega } = ds;
    let rot = ds.rotY;
    {
      const [s, c] = [Math.sin(rot), Math.cos(rot)];
      steerCar(ds, st, input, spec, car, wx * s + wz * c, wx * c - wz * s, subDt);
    }
    const steer = ds.steer + sc.flatSteer;
    const [ss, cs] = [Math.sin(steer), Math.cos(steer)];

    for (let m = 0; m < micro; m++) {
      const s = Math.sin(rot);
      const c = Math.cos(rot);
      const vx = wx * s + wz * c;
      const vy = wx * c - wz * s;
      const speed = Math.hypot(vx, vy);

      // --- Springs: how hard every wheel presses the ground ---
      for (let i = 0; i < 4; i++) {
        const ax = i < 2 ? front : rear;
        squeeze[i] = -(st.heave + (i & 1 ? -halfTrack : halfTrack) * st.roll - ax.x * st.pitch);
      }
      let up = 0;
      let mRoll = 0;
      let mPitch = 0;
      let fxSum = 0;
      let fySum = 0;
      let mYaw = 0;
      for (let i = 0; i < 4; i++) {
        const f = i < 2;
        const ax = f ? front : rear;
        const side = i & 1 ? -1 : 1;
        const squeezeV = -(st.heaveV + side * halfTrack * st.rollV - ax.x * st.pitchV);
        const stiffer = (f ? spec.rollFront : spec.rollRear) ?? 1;
        const over = squeeze[i] - spec.suspTravel;
        // Links take their part of the cornering, driving and braking forces at once, the springs follow
        const axleFy = st.fy[f ? 0 : 2] + st.fy[f ? 1 : 3];
        const links = (-side * 0.5 * axleFy * ax.rollCentre) / halfTrack + (f ? -1 : 1) * st.fx[i] * ax.anti;
        const force = ds.airborne ? 0 : Math.max(0,
          (f ? staticF : staticR) * G * ds.gLoad + ax.spring * springs * squeeze[i] + ax.bar * stiffer * (squeeze[i] - squeeze[i ^ 1]) +
          ax.damper * damping * squeezeV + (over > 0 ? 2e5 * over : 0) + links);
        up += force;
        mRoll += side * halfTrack * force;
        mPitch -= ax.x * force;
        // Rough ground shakes the wheels: the load, and the grip with it, comes and goes
        const shake = sc.roughness > 0.03 ? 1 + (Math.random() - 0.5) * 1.2 * sc.roughness * Math.min(1, speed / 8) : 1;
        const fz = ds.airborne ? 0 : (force + car.unsprung * G * ds.gLoad) * shake;
        st.fz[i] = fz;

        // --- Tyre ---
        const px = vx - omega * side * halfTrack;
        const py = vy + omega * ax.x;
        const along = f ? px * cs + py * ss : px;
        const across = f ? py * cs - px * ss : py;
        const vr = st.spin[i] * tyre.radius;
        stepTyre(tyre, ground[i], st.tyre[i], vr, along - vr, across, fz, h);
        const { fx: ta, fy: tl } = TYRE_OUT;
        const fx = f ? ta * cs - tl * ss : ta;
        const fy = f ? ta * ss + tl * cs : tl;
        st.fx[i] = fx;
        st.fy[i] = fy;
        fxSum += fx;
        fySum += fy;
        mYaw += ax.x * fy - side * halfTrack * fx + TYRE_OUT.mz;
        slide[i] = TYRE_OUT.use > 0.9 ? Math.hypot(along - vr, across) : 0;

        // Rolling resistance turns with the wheel, so grass on one side pulls the car that way by itself
        const roll = side > 0 ? sc.leftRoll + sc.leftRollDrag * Math.abs(vx) : sc.rightRoll + sc.rightRollDrag * Math.abs(vx);
        const inertia = f ? WHEEL_INERTIA : rearI;
        st.spin[i] += ((-ta * tyre.radius - roll * (fz / G) * tyre.radius * Math.tanh(st.spin[i] * 2)) / inertia) * h;

        // --- Brakes with ABS; the handbrake locks the rear ---
        const slip = (vr - along) / Math.max(Math.abs(along), 1);
        const braking = Math.max(brake, hold);
        st.abs[i] = braking > 0 && speed > 2 ? clamp(st.abs[i] + (ABS_SLIP + slip * Math.sign(along)) * 60 * h, 0, 1) : 1;
        cap[i] = (car.brakeForce * (spec.brakeDecel / stock.brakeDecel) * ax.brake * 0.5 * braking * st.abs[i] * tyre.radius +
          (!f && input.handbrake ? HANDBRAKE_TORQUE * (1 + (spec.handbrake ?? 0)) : 0)) * h;
      }

      // --- Engine and differential on the rear axle ---
      const wheelV = (st.spin[2] + st.spin[3]) * 0.5 * tyre.radius;
      let pull = 0;
      if (gas > 0) {
        const wanted = Math.min(thrustLimit, mass * drivenAxleAccel(spec, drive, refFwd, Math.max(wheelV, 0), inside)) * gas * sc.flatPull;
        const limiter = drive.gearTop ? clamp((drive.gearTop - wheelV) / (0.04 * drive.gearTop), 0, 1) : 1;
        const kick = input.clutchKick ? 1.5 : 1;
        pull = wanted * limiter * kick * st.tc;
        const angle = Math.abs(Math.atan2(vy + omega * rear.x, Math.max(vx, 2)));
        const allowed = input.clutchKick || input.handbrake ? 5
          : TC_SLIP + (TC_SLIP_SLIDE - TC_SLIP) * smoothstep(0.12, 0.3, angle) + LOOSE_START_SLIP * sc.loose * (1 - smoothstep(1, 5, Math.abs(vx)));
        const slip = (wheelV - vx) / Math.max(Math.abs(vx), 3);
        // A steering wheel comes with real pedals: no help there either
        st.tc = input.steerDirect != null ? 1 : clamp(st.tc + (allowed - slip) * 25 * h, 0.05, 1);
      } else {
        st.tc = 1;
        if (backing > 0) pull = -mass * REVERSE_ACCEL * backing * drive.force * clamp(1 + wheelV / Math.max(maxRev, 0.1), 0, 1);
      }
      if (input.handbrake) pull *= 0.3; // the clutch slips
      const torque = pull * tyre.radius * massFactor;
      const coast = gas || backing ? 0 : mass * (2 + 0.05 * Math.abs(wheelV)) * COAST_SHARE * drive.engineBrake * tyre.radius;
      const axleSpin = (st.spin[2] + st.spin[3]) * 0.5;
      const total = torque - Math.sign(axleSpin) * Math.min(coast, (Math.abs(axleSpin) * 2 * rearI) / h);
      st.spin[2] += (total * 0.5 * h) / rearI;
      st.spin[3] += (total * 0.5 * h) / rearI;
      const lock = Math.min(1e6, (preload + (total >= 0 ? ramp : coastRamp) * Math.abs(total)) * 0.5) * h;
      const twist = clamp((st.spin[2] - st.spin[3]) * WHEEL_INERTIA * 0.5, -lock, lock);
      st.spin[2] -= twist / WHEEL_INERTIA;
      st.spin[3] += twist / WHEEL_INERTIA;
      // Brakes only ever stop a wheel
      for (let i = 0; i < 4; i++) {
        const inertia = i < 2 ? WHEEL_INERTIA : rearI;
        st.spin[i] -= clamp(st.spin[i] * inertia, -cap[i], cap[i]) / inertia;
      }

      // --- The car ---
      mRoll += cg * fySum;
      mPitch -= cg * fxSum;
      if (ds.airborne) {
        st.heaveV *= 1 - 8 * h;
        st.rollV *= 1 - 8 * h;
        st.pitchV *= 1 - 8 * h;
      } else {
        st.heaveV += (up / sprung - G * ds.gLoad) * h;
        st.rollV += (mRoll / car.inertiaRoll) * h;
        st.pitchV += (mPitch / car.inertiaPitch) * h;
      }
      st.heave = clamp(st.heave + st.heaveV * h, -0.2, 0.2);
      st.roll = clamp(st.roll + st.rollV * h, -0.3, 0.3);
      st.pitch = clamp(st.pitch + st.pitchV * h, -0.2, 0.2);
      const ax = fxSum / mass;
      const ay = fySum / mass;
      st.ay += (ay - st.ay) * Math.min(1, 25 * h);
      const sideways = speed > 1 ? (vy / speed) ** 2 : 0;
      const air = drag * (1 + SIDE_DRAG * sideways) * speed * h;
      wx += (ax * s + ay * c) * h - wx * air;
      wz += (ax * c - ay * s) * h - wz * air;
      omega += (mYaw / car.inertiaYaw) * h;
      rot += omega * h;
    }

    const speed = Math.hypot(wx, wz);
    if (inside) {
      const limit = Math.max(spec.maxSpeedInside, speed0 - EASE_DECEL * subDt * (step + 1));
      if (speed > limit) {
        wx *= limit / speed;
        wz *= limit / speed;
      }
    }
    if (hold && speed < 0.03 && Math.abs(omega) < 0.03) wx = wz = omega = 0;
    const power = input.handbrake || brake ? 0 : gas > 0 ? 1 : backing > 0 ? -1 : 0;
    struck = moveAndCollide(ds, wx, wz, omega, power, speed, carSpec, subDt, hooks, struck);
  }

  // === What the rest of the game reads ===
  const speed = settleTelemetry(ds);
  for (let i = 0; i < 4; i++) {
    const over = i < 2 || !gas ? 0 : clamp((st.spin[i] * tyre.radius - ds.vFwd) / SPIN_SHOWN, 0, 1);
    ds.wheelSpin[i] = over;
    ds.wheelSlip[i] = clamp((slide[i] - 1) / 5, 0, 1);
  }
  ds.frontWheelSlip = Math.max(ds.wheelSlip[0], ds.wheelSlip[1]);
  ds.rearWheelSlip = Math.max(ds.wheelSlip[2], ds.wheelSlip[3]);
  scoreDrift(ds, speed, -rear.x, dt);
  applySurfaceBodyShake(ds, sc.roughness, speed, dt, spec.scrapeClearance);
}

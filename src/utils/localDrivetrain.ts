import { drivenApart } from '../assembly/store';
import { isDeadTrabant } from '../barn/trabant';
import { carEngineSpec } from './noCat';
import { CATALOG, type SceneObject } from '../types';
import { CarDriftSpec, DriftCarState, DriveInput, isPositionInsideHall } from './driftPhysics';
import {
  createEngineState,
  EngineInput,
  EngineState,
  prepareEngine,
  startEngine,
  stepEngine,
  stopEngine,
} from './engineModel';
import { bindFuel, burnFuel, isSputtering, isTankEmpty, releaseFuel } from '../fuel/fuelState';
import { axleBroken, bindBreakdown, engineDisabled, releaseBreakdown, stepBreakdown } from '../breakdown/breakdown';
import { releaseRope } from '../breakdown/rope';
import { getPaintBayCarId } from './paintContainer';
import { countLocalPops, flushPops } from './exhaustPops';
import { realWheelSpeed } from './realDrive';
import { isRealDriving } from './realDriveSettings';
import { rig } from './trailer';
import { clearShiftRequests, isManualGearbox, takeShiftRequest } from './gearboxSettings';

/**
 * Engine and gearbox of the car driven on this device. Scene steps it once per frame before the
 * physics (also with the sound off); physics, needles, HUD, sound and network read the same state.
 */
export const localEngine: EngineState = createEngineState();
/** Gearbox output in the shape the physics takes */
export const localDrive: DriveInput = { manual: false, gear: 0, force: 1, traction: 1, engineBrake: 1 };

const input: EngineInput = {
  vFwd: 0,
  throttle: 0,
  brake: 0,
  driveSlip: 0,
  wheelspin: 0,
  clutchKick: 0,
  crankHeld: false,
  broken: false,
  drifting: false,
  slideAngle: 0,
  governor: 1,
  manual: false,
  shift: 0,
};

/**
 * Paint shop: Z picks the colour there, and the container only opens at one end. So the manual gearbox
 * shifts by itself (S backs out) until the car drives forward outside, or the player shifts on their own.
 */
let bayAssist: 'off' | 'on' | 'declined' = 'off';

function assistInPaintBay(carId: string, gear: number, shift: number): boolean {
  if (getPaintBayCarId() === carId) {
    if (shift !== 0) bayAssist = 'declined';
    else if (bayAssist === 'off') bayAssist = 'on';
  } else if (bayAssist === 'declined' || gear > 0 || shift !== 0) {
    bayAssist = 'off';
  }
  return bayAssist === 'on';
}

/** Roughly (kg), with the trailer and the car on it */
function massOf(car: SceneObject): number {
  const { width, length } = CATALOG[car.kind];
  return width * length * 180 + (rig.exists && rig.hitch === car.id ? (rig.load ? 2000 : 700) : 0);
}

let boundCarId: string | null = null;
let boundTuning: SceneObject['tuning'];

/** Driver got out: the next car (or the same one) is started again */
export function resetLocalDrivetrain(): void {
  boundCarId = null;
  clutchWasDown = false;
  kickLeft = 0;
  kickOutput = 0;
  releaseFuel();
  releaseBreakdown();
  releaseRope();
}

/**
 * Clutch pedal held: the drive is cut and the engine revs free. Let go with the foot on the gas and the
 * flywheel kicks the wheels for a moment - that is the launch and the way into a drift.
 */
const KICK_S = 0.35;
let clutchWasDown = false;
let kickLeft = 0;
let kickOutput = 0;
/** 1 while the clutch kick is still doing its work (after the pedal came up) */
export const clutchKickNow = (): number => kickOutput;

export function stepLocalDrivetrain(
  car: SceneObject,
  ds: DriftCarState,
  driftSpec: CarDriftSpec,
  throttle: number,
  brake: number,
  handbrake: number,
  clutch: number,
  dt: number
): void {
  const clutchDown = clutch > 0;
  if (clutchDown) kickLeft = 0;
  else if (clutchWasDown && throttle > 0) kickLeft = KICK_S;
  clutchWasDown = clutchDown;
  kickLeft = Math.max(0, kickLeft - dt);
  const clutchKick = kickLeft > 0 && throttle > 0 ? 1 : 0;
  kickOutput = clutchKick;
  const st = localEngine;
  const spec = carEngineSpec(car);
  const manualChosen = isManualGearbox();
  const broken = isDeadTrabant(car);
  if (boundCarId !== car.id) {
    boundCarId = car.id;
    boundTuning = car.tuning;
    Object.assign(st, createEngineState());
    prepareEngine(st, car.kind, spec, car.tuning);
    clearShiftRequests();
    bindFuel(car);
    bindBreakdown(car);
    if (!broken && !isTankEmpty() && !engineDisabled() && !drivenApart.engine) startEngine(st);
    // Ready to go: just press the gas
    if (manualChosen) st.gear = 1;
  } else if (boundTuning !== car.tuning) {
    boundTuning = car.tuning;
    prepareEngine(st, car.kind, spec, car.tuning);
    st.gear = Math.min(st.gear, st.gearSpeeds.length);
  }

  const shift = takeShiftRequest();
  const manual = manualChosen && !assistInPaintBay(car.id, st.gear, shift);

  const rear = ds.rearWheelSlip;
  // Front tyres also slide when the car pushes wide: only power wheelspin raises the revs
  const front = Math.max(ds.wheelSpin[0], ds.wheelSpin[1]);
  input.vFwd = ds.vFwd;
  input.wheelV = isRealDriving(car.kind) ? realWheelSpeed(ds, car.kind) : undefined;
  input.throttle = throttle;
  input.brake = brake;
  input.driveSlip =
    (driftSpec.drivetrain === 'RWD' ? rear : driftSpec.drivetrain === 'FWD' ? front : Math.max(rear, front)) *
    // Handbrake slides aren't wheelspin
    (handbrake ? 0.3 : 1);
  const spin = ds.wheelSpin;
  const spinFront = (spin[0] + spin[1]) / 2;
  const spinRear = (spin[2] + spin[3]) / 2;
  input.wheelspin =
    driftSpec.drivetrain === 'RWD' ? spinRear : driftSpec.drivetrain === 'FWD' ? spinFront : Math.max(spinFront, spinRear);
  input.clutchKick = clutchKick;
  input.broken = broken;
  input.crankHeld = broken && (throttle > 0 || brake > 0);
  input.drifting = ds.isDrifting;
  input.slideAngle = ds.slipAngleDeg;
  // Held back by the hall speed limit: only a little gas is needed, so the engine settles down
  input.governor = ds.vFwd > driftSpec.maxSpeedInside * 0.95 && isPositionInsideHall(ds.x, ds.z) ? 0.3 : 1;
  input.manual = manual;
  input.shift = shift;
  input.disconnected = axleBroken() || clutchDown;
  // CarAudio empties these every frame; with the sound off nobody does
  st.pendingCoughs = 0;
  st.pendingBlowOff = 0;
  const missing = !broken && isSputtering(performance.now());
  if (missing) {
    input.throttle = 0;
    if (!localDrive.dead) st.pendingCoughs = 1;
  }
  stepEngine(st, spec, input, dt);
  if (!broken) {
    burnFuel(car, st, spec, massOf(car), ds.vFwd, ds.isDrifting || input.driveSlip > 0.35, dt);
    // Count only driven wheelspin under power, never a handbrake slide or a burnout.
    const loaded = ds.isDrifting && !ds.colliding && !handbrake && !drivenApart.wheel &&
      st.gear > 0 && st.shiftTimer <= 0 && throttle > 0.7 && input.wheelspin > 0.2;
    const driftLoad = loaded ? st.load * (1 + clutchKick) : 0;
    stepBreakdown(st, spec, ds.vFwd, dt, driftLoad);
    if (isTankEmpty() || engineDisabled() || drivenApart.engine) stopEngine(st);
    // Refuelled, repaired, put together, or the host has switched the consumption off
    else if (st.mode === 'off') startEngine(st);
  }
  countLocalPops(flushPops(car.id, st, spec, performance.now()));

  localDrive.manual = manual;
  localDrive.gear = st.gear;
  localDrive.force = st.driveForce;
  localDrive.gearTop = st.gear > 0 ? (st.gearSpeeds[st.gear - 1] * spec.limiterRpm) / spec.redlineRpm : undefined;
  localDrive.traction = st.traction;
  localDrive.engineBrake = st.engineBrake;
  // Clutch held: the wheels get nothing, the car rolls on as if out of gear
  localDrive.dead = axleBroken() || clutchDown || missing || drivenApart.wheel || (!broken && st.mode === 'off');
  if (localDrive.dead) {
    localDrive.force = localDrive.traction = 0;
    // Rolls on as if out of gear
    localDrive.engineBrake = drivenApart.wheel ? 3 : 0.15; // or slides to a stop on the bare hub
  }
}

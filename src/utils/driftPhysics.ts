import { packTable, type PackCar } from '../data/packCar';
import { downforceGrip, STOCK_DOWNFORCE } from './bodyKit';
import { CatalogItem, HALL, ObjectKind } from '../types';
import { isPositionInsideHalina } from './halina';
import { resolveContact, type CarContact, type ImpactMaterial } from './carContact';
import { Surface, SURFACE_PARAMS, SurfaceParams, sampleWheelSurfaces, WHEEL_AXLE_FACTOR, WHEEL_TRACK_FACTOR } from './surfaces';
import { rutAt, softnessOf, workGround } from './softGround';
import { cityWaterDepth } from '../city/cityWorld';
import { oilGrip, stains } from './oil';
import { WEATHER_GRIP_LAT, WEATHER_GRIP_LONG, WEATHER_GRIP_STIFF } from './weather';
import { createSuspensionState, stepSuspension, SuspensionState } from './suspensionPhysics';
import { diffLock as lockOf, Differential, DifferentialKind, FRONT_WEIGHT, lowSpeedSteerShare, settleLoads, stepTires, updateWheelSlip } from './tireModel';

export type DrivetrainType = 'RWD' | 'AWD' | 'FWD';
export type DrivingCameraView = 'cockpit' | 'chase';

export interface CarDriftSpec {
  drivetrain: DrivetrainType;
  /**
   * Outdoor reference speed (m/s): end of the torque curve. NOT a limit: beyond it the engine keeps
   * pulling with constant power until air and rolling drag balance it (see `topSpeedOutside`)
   */
  maxSpeedOutside: number;
  /** Share of the weight on the front axle (missing = FRONT_WEIGHT, a front-engined car) */
  frontWeight?: number;
  /** Air drag: deceleration = aeroDrag * v^2 (1/m) */
  aeroDrag: number;
  /** Downforce of the body and of fitted aero parts: grip gained per (m/s)^2 on each axle (see downforceGrip in bodyKit.ts) */
  downforceFront?: number;
  downforceRear?: number;
  /** Top forward speed inside the hall (m/s) */
  maxSpeedInside: number;
  /** Max reverse speed (m/s, positive magnitude) */
  maxReverseSpeed: number;
  /** Forward engine acceleration (m/s^2) */
  engineAccel: number;
  /** Service brake deceleration (m/s^2) */
  brakeDecel: number;
  /** Max steering angle in normal driving (rad) */
  maxSteerNormal: number;
  /** Max steering angle when drifting / counter-steering (rad) */
  maxSteerDrift: number;
  /** Front tire cornering stiffness */
  frontStiffness: number;
  /** Rear tire cornering stiffness */
  rearStiffness: number;
  /** Peak front lateral grip multiplier */
  frontGrip: number;
  /** Peak rear lateral grip multiplier of a rolling tyre (a bit above the front = the car never steps out by itself) */
  rearGrip: number;
  /** Differential of the driven (AWD: rear) axle, see tireModel.ts. Missing = open, like every factory car here */
  differential?: DifferentialKind;
  /** Drift compound fitted */
  driftTyres?: boolean;
  /** Tuning multipliers (missing = 1): driven-axle traction, centre of gravity height */
  traction?: number;
  cgScale?: number;
  /** Suspension setup (missing = 1): load each axle moves to its outer wheel, how fast the car leans onto it, steering speed */
  rollFront?: number;
  rollRear?: number;
  loadRate?: number;
  steerRate?: number;
  /** Cornering grip each axle gains (+) or loses (-) in hard cornering because of its load transfer (missing = 0) */
  loadGripFront?: number;
  loadGripRear?: number;
  /** Share of grip lost on ruts, grass and gravel; negative = better than the factory car (missing = 0) */
  roughLoss?: number;
  /** Room under a slammed car (m); unset for every other one */
  scrapeClearance?: number;
  /** Rolling resistance of wheels that do not point straight ahead (m/s^2, missing = 0) */
  toeDrag?: number;
  /** Fine setup (carSetup.ts), missing = factory. Limited slip: lock on the gas and off it 0..1, preload multiplier */
  diffAccel?: number;
  diffDecel?: number;
  diffPreload?: number;
  /** AWD: share of the torque moved from the front to the rear */
  rearShift?: number;
  /** Caster: how eagerly the front wheels follow the slide by themselves (multiplier) */
  selfSteer?: number;
  /** -1..1, + = the inner front wheel turns more than the factory one */
  ackermann?: number;
  /** Dampers: how fast the car dives, squats and leans (multipliers), and which axle takes the weight meanwhile */
  diveRate?: number;
  squatRate?: number;
  leanRate?: number;
  dampBalance?: number;
  /** Cornering grip each axle loses at full braking (0..1) */
  brakeLossFront?: number;
  brakeLossRear?: number;
  /** Handbrake force compared with the factory (-0.5..0.5) */
  handbrake?: number;
  /** How much cornering grip a rear tyre loses while it spins under power (0..1) */
  throttleOversteer: number;
  /** Rotational inertia factor (lower = snappier yaw initiation) */
  inertiaFactor: number;
  /** Body roll multiplier (rad per m/s^2 lateral accel) */
  rollFactor: number;
  /** Body pitch multiplier (rad per m/s^2 longitudinal accel) */
  pitchFactor: number;
  /** Suspension natural frequency for heave & pitch (Hz, higher = stiffer springs) */
  suspFreqHz: number;
  /** Suspension damping ratio (<1 overshoots; ~0.25 wallowy, ~0.5 taut) */
  suspZeta: number;
  /** Damping of the body on its springs after tuning, does not change the handling (missing = `suspZeta`) */
  bodyZeta?: number;
  /** Bump-stop compression travel (m) */
  suspTravel: number;
  /** 0..1: how much of the grip loss and drag of gravel and grass this car shrugs off (missing = none) */
  offroad?: number;
  /** Share of the grip lost to rain and snow that the tyres give back (missing = 0) */
  weatherGrip?: number;
}

/**
 * The converter gives every car the same tyres and brakes. Here they follow the car: power per tonne tells who came
 * on sports tyres, the height who is a van or an off-roader. `beacon`: the measured height includes a light bar.
 */
function tyreClass(car: PackCar, beacon: boolean, offroad?: number): CarDriftSpec {
  const d = car.drift;
  // The converter's own line from mass to inertia, read backwards
  const tonnes = 1 + (d.inertiaFactor - 0.78) / 0.4;
  const sport = smoothstep(90, 330, car.hp / tonnes);
  const tall = smoothstep(1.48, 2.15, car.height - (beacon ? 0.2 : 0));
  const grip = 1 + 0.07 * sport - 0.18 * tall;
  const stiff = 1 + 0.08 * sport - 0.08 * tall;
  const scaled = (v: number, by: number) => Math.round(v * by * 1000) / 1000;
  return {
    ...d,
    offroad,
    frontGrip: scaled(d.frontGrip, grip),
    rearGrip: scaled(d.rearGrip, grip),
    frontStiffness: scaled(d.frontStiffness, stiff),
    rearStiffness: scaled(d.rearStiffness, stiff),
    brakeDecel: scaled(d.brakeDecel, 1 + 0.08 * sport - 0.22 * tall),
  };
}

/** See `offroad` in CarDriftSpec */
const PACK_OFFROAD: Record<string, number | undefined> = {
  mercedes_g63: 0.6, toyota_land_cruiser_200: 0.6, fiat_toro: 0.35, audi_q5: 0.25, subaru_impreza_gg: 0.2,
};

export const CAR_DRIFT_SPECS: Record<ObjectKind, CarDriftSpec> = {
  // RWD Drift Kings
  bmw_e46_coupe: {
    drivetrain: 'RWD',
    maxSpeedOutside: 18.5,
    aeroDrag: 0.000387, // -> ~200 km/h
    maxSpeedInside: 7.4,
    maxReverseSpeed: 4.2,
    engineAccel: 8.4,
    brakeDecel: 13.0,
    maxSteerNormal: 0.58,
    maxSteerDrift: 0.84, // ~48 deg angle kit feel
    frontStiffness: 5.4,
    rearStiffness: 4.5,
    frontGrip: 1.18,
    rearGrip: 1.22,
    throttleOversteer: 0.54,
    inertiaFactor: 0.92,
    rollFactor: 0.0062,
    pitchFactor: 0.0046,
    suspFreqHz: 2.0,
    suspZeta: 0.42,
    suspTravel: 0.06,
  },
  bmw_e46_compact: {
    drivetrain: 'RWD',
    maxSpeedOutside: 17.8,
    aeroDrag: 0.000405, // -> ~192 km/h
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 8.1,
    brakeDecel: 13.0,
    maxSteerNormal: 0.6,
    maxSteerDrift: 0.85,
    frontStiffness: 5.5,
    rearStiffness: 4.3,
    frontGrip: 1.16,
    rearGrip: 1.18,
    throttleOversteer: 0.58,
    inertiaFactor: 0.84, // Short overhang -> eager tail!
    rollFactor: 0.0066,
    pitchFactor: 0.0048,
    suspFreqHz: 1.95,
    suspZeta: 0.4,
    suspTravel: 0.06,
  },
  mazda_mx5_nb: {
    drivetrain: 'RWD',
    maxSpeedOutside: 17.5,
    aeroDrag: 0.000421, // -> ~190 km/h
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 8.3,
    brakeDecel: 13.5,
    maxSteerNormal: 0.62,
    maxSteerDrift: 0.86,
    frontStiffness: 5.8,
    rearStiffness: 4.6,
    frontGrip: 1.22,
    rearGrip: 1.2,
    throttleOversteer: 0.55,
    inertiaFactor: 0.78, // Lightweight roadster -> ultra-snappy transitions!
    rollFactor: 0.0054,
    pitchFactor: 0.0042,
    suspFreqHz: 2.35,
    suspZeta: 0.5,
    suspTravel: 0.045,
  },
  mazda_mx5_na: {
    drivetrain: 'RWD',
    maxSpeedOutside: 17.6,
    aeroDrag: 0.000418, // -> ~188 km/h
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 7.9,
    brakeDecel: 13.6,
    maxSteerNormal: 0.63,
    maxSteerDrift: 0.87,
    frontStiffness: 5.9,
    rearStiffness: 4.5,
    frontGrip: 1.21,
    rearGrip: 1.2,
    throttleOversteer: 0.56,
    inertiaFactor: 0.76,
    rollFactor: 0.0052,
    pitchFactor: 0.0041,
    suspFreqHz: 2.4,
    suspZeta: 0.5,
    suspTravel: 0.042,
  },
  // Factory springs: rolls and dives more than the lowered one
  mazda_mx5_na_stock: {
    drivetrain: 'RWD',
    maxSpeedOutside: 17.6,
    aeroDrag: 0.000383, // -> ~197 km/h
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 8.1,
    brakeDecel: 13,
    maxSteerNormal: 0.62,
    maxSteerDrift: 0.86,
    frontStiffness: 5.7,
    rearStiffness: 4.6,
    frontGrip: 1.19,
    rearGrip: 1.2,
    throttleOversteer: 0.55,
    inertiaFactor: 0.77,
    rollFactor: 0.0072,
    pitchFactor: 0.0056,
    suspFreqHz: 1.9,
    suspZeta: 0.45,
    suspTravel: 0.065,
  },
  // AWD Rally Powerslider
  subaru_forester_mk2: {
    drivetrain: 'AWD',
    maxSpeedOutside: 18.0,
    aeroDrag: 0.000542, // -> ~182 km/h
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 9.0, // Strong AWD launch & pull out of drifts
    brakeDecel: 12.5,
    maxSteerNormal: 0.58,
    maxSteerDrift: 0.8,
    frontStiffness: 5.2,
    rearStiffness: 4.7,
    frontGrip: 1.15,
    rearGrip: 1.2,
    throttleOversteer: 0.62,
    cgScale: 0.8, // tall body, but the boxer engine sits low
    inertiaFactor: 0.98,
    rollFactor: 0.0082, // Taller SUV body roll
    pitchFactor: 0.0058,
    suspFreqHz: 1.5,
    suspZeta: 0.32,
    suspTravel: 0.085,
    offroad: 0.3,
  },
  // Go-karts: glued to the road, no body roll, and the rear wheels share one axle without a differential
  gokart_rental: {
    drivetrain: 'RWD',
    frontWeight: 0.42,
    maxSpeedOutside: 11,
    aeroDrag: 0.0029, // -> ~70 km/h
    maxSpeedInside: 6,
    maxReverseSpeed: 2.5,
    engineAccel: 4.6,
    brakeDecel: 10.5,
    maxSteerNormal: 0.52,
    maxSteerDrift: 0.6,
    frontStiffness: 6.6,
    rearStiffness: 6.1,
    frontGrip: 1.36,
    rearGrip: 1.42,
    throttleOversteer: 0.2,
    inertiaFactor: 0.62,
    rollFactor: 0.0012,
    pitchFactor: 0.0012,
    suspFreqHz: 3.6,
    suspZeta: 0.55,
    suspTravel: 0.012,
    differential: 1,
  },
  gokart_racing: {
    drivetrain: 'RWD',
    frontWeight: 0.43,
    maxSpeedOutside: 19,
    aeroDrag: 0.0025, // -> ~120 km/h
    maxSpeedInside: 7,
    maxReverseSpeed: 2.5,
    engineAccel: 11,
    brakeDecel: 15.5,
    maxSteerNormal: 0.5,
    maxSteerDrift: 0.6,
    frontStiffness: 7.4,
    rearStiffness: 6.8,
    frontGrip: 1.74,
    rearGrip: 1.82,
    throttleOversteer: 0.28,
    inertiaFactor: 0.56,
    rollFactor: 0.001,
    pitchFactor: 0.001,
    suspFreqHz: 4,
    suspZeta: 0.55,
    suspTravel: 0.01,
    differential: 1,
  },
  // FWD Handbrake Sliders
  mini_cooper_2000: {
    drivetrain: 'FWD',
    maxSpeedOutside: 16.5,
    aeroDrag: 0.000454, // -> ~176 km/h
    maxSpeedInside: 6.8,
    maxReverseSpeed: 3.8,
    engineAccel: 7.6,
    brakeDecel: 13.5,
    maxSteerNormal: 0.64,
    maxSteerDrift: 0.76,
    frontStiffness: 5.9,
    rearStiffness: 4.9,
    frontGrip: 1.22,
    rearGrip: 1.3,
    throttleOversteer: 0.16, // FWD needs handbrake / flick to kick rear out
    inertiaFactor: 0.82,
    rollFactor: 0.0052,
    pitchFactor: 0.0044,
    suspFreqHz: 2.15,
    suspZeta: 0.45,
    suspTravel: 0.05,
  },
  nissan_cube: {
    drivetrain: 'FWD',
    maxSpeedOutside: 14.8,
    aeroDrag: 0.000454, // -> ~160 km/h
    maxSpeedInside: 6.4,
    maxReverseSpeed: 3.6,
    engineAccel: 6.5,
    brakeDecel: 11.8,
    maxSteerNormal: 0.6,
    maxSteerDrift: 0.74,
    frontStiffness: 4.8,
    rearStiffness: 4.4,
    frontGrip: 1.1,
    rearGrip: 1.2,
    throttleOversteer: 0.18,
    inertiaFactor: 0.95,
    rollFactor: 0.0105, // Tall boxy body lean!
    pitchFactor: 0.0068,
    suspFreqHz: 1.15,
    suspZeta: 0.24,
    suspTravel: 0.08,
  },
  bmw_f11_laweta: {
    drivetrain: 'AWD', // M550d xDrive
    maxSpeedOutside: 20,
    aeroDrag: 0.000244, // -> ~241 km/h
    maxSpeedInside: 6.2,
    maxReverseSpeed: 3.4,
    engineAccel: 8.6, // 381 KM
    brakeDecel: 10.5,
    maxSteerNormal: 0.52,
    maxSteerDrift: 0.7,
    frontStiffness: 5.2,
    rearStiffness: 5.8,
    frontGrip: 1.08,
    rearGrip: 1.2,
    throttleOversteer: 0.62,
    inertiaFactor: 1.45,
    rollFactor: 0.0065,
    pitchFactor: 0.0045,
    suspFreqHz: 1.55,
    suspZeta: 0.42,
    suspTravel: 0.055,
  },
  // Two tonnes on soft air springs, permanent 4x4: slow, leans a lot, doesn't care about grass
  range_rover_p38: {
    drivetrain: 'AWD',
    maxSpeedOutside: 14.0,
    aeroDrag: 0.00035, // -> ~163 km/h
    maxSpeedInside: 6.2,
    maxReverseSpeed: 3.4,
    engineAccel: 5.6,
    brakeDecel: 10.4,
    maxSteerNormal: 0.55,
    maxSteerDrift: 0.7,
    frontStiffness: 4.3,
    rearStiffness: 4.3,
    frontGrip: 1.02,
    rearGrip: 1.2,
    throttleOversteer: 0.3,
    inertiaFactor: 1.3,
    rollFactor: 0.0135,
    pitchFactor: 0.0085,
    suspFreqHz: 1.05,
    suspZeta: 0.24,
    suspTravel: 0.11,
    offroad: 0.6,
  },
  // Light rotary far behind the front axle: near 50:50, eager and flat, holds on well while stock
  mazda_rx7_fc: {
    drivetrain: 'RWD',
    maxSpeedOutside: 19.0,
    aeroDrag: 0.00025,
    maxSpeedInside: 7.4,
    maxReverseSpeed: 4.0,
    engineAccel: 8.9,
    brakeDecel: 13.4,
    maxSteerNormal: 0.6,
    maxSteerDrift: 0.85,
    frontStiffness: 5.6,
    rearStiffness: 4.6,
    frontGrip: 1.2,
    rearGrip: 1.24,
    throttleOversteer: 0.54,
    inertiaFactor: 0.84,
    rollFactor: 0.0055,
    pitchFactor: 0.0043,
    suspFreqHz: 2.15,
    suspZeta: 0.46,
    suspTravel: 0.052,
  },
  // Heavy, wide grand tourer on fat tyres: strong pull, planted, needs more provoking than the light coupes
  nissan_300zx: {
    drivetrain: 'RWD',
    maxSpeedOutside: 20.2,
    aeroDrag: 0.00028,
    maxSpeedInside: 7.5,
    maxReverseSpeed: 4.0,
    engineAccel: 10.0,
    brakeDecel: 13.8,
    maxSteerNormal: 0.57,
    maxSteerDrift: 0.82,
    frontStiffness: 5.4,
    rearStiffness: 4.7,
    frontGrip: 1.22,
    rearGrip: 1.28,
    throttleOversteer: 0.52,
    inertiaFactor: 0.94,
    rollFactor: 0.0056,
    pitchFactor: 0.0046,
    suspFreqHz: 2.0,
    suspZeta: 0.46,
    suspTravel: 0.055,
  },
  // Long, soft cruiser: modest power, slow and calm answers, leans over in corners
  mazda_929_hb: {
    drivetrain: 'RWD',
    maxSpeedOutside: 15.6,
    aeroDrag: 0.0004,
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 6.6,
    brakeDecel: 11.5,
    maxSteerNormal: 0.56,
    maxSteerDrift: 0.8,
    frontStiffness: 4.4,
    rearStiffness: 3.9,
    frontGrip: 1.06,
    rearGrip: 1.1,
    throttleOversteer: 0.42,
    inertiaFactor: 0.88,
    rollFactor: 0.0092,
    pitchFactor: 0.0076,
    suspFreqHz: 1.45,
    suspZeta: 0.36,
    suspTravel: 0.085,
  },
  // Nimble rear-drive saloon: neutral and grippy as sold, slides willingly once the diff is locked
  lexus_is200: {
    drivetrain: 'RWD',
    maxSpeedOutside: 18.0,
    aeroDrag: 0.000335, // -> ~215 km/h
    maxSpeedInside: 7.2,
    maxReverseSpeed: 4.0,
    engineAccel: 8.0,
    brakeDecel: 13.2,
    maxSteerNormal: 0.6,
    maxSteerDrift: 0.85,
    frontStiffness: 5.6,
    rearStiffness: 4.7,
    frontGrip: 1.19,
    rearGrip: 1.24,
    throttleOversteer: 0.52,
    inertiaFactor: 0.9,
    rollFactor: 0.006,
    pitchFactor: 0.0046,
    suspFreqHz: 2.05,
    suspZeta: 0.44,
    suspTravel: 0.055,
  },
  // Engine behind the seats: digs in and goes, hardly spins its wheels, turns in at once. Lets go late, but quickly
  honda_nsx: {
    drivetrain: 'RWD',
    frontWeight: 0.42,
    maxSpeedOutside: 22.2,
    aeroDrag: 0.00026,
    maxSpeedInside: 7.4,
    maxReverseSpeed: 4.0,
    engineAccel: 10.6,
    brakeDecel: 14.0,
    maxSteerNormal: 0.58,
    maxSteerDrift: 0.82,
    frontStiffness: 5.8,
    rearStiffness: 4.9,
    frontGrip: 1.23,
    rearGrip: 1.28,
    throttleOversteer: 0.54,
    inertiaFactor: 0.8,
    rollFactor: 0.0048,
    pitchFactor: 0.004,
    suspFreqHz: 2.2,
    suspZeta: 0.48,
    suspTravel: 0.05,
  },
  ...packTable((c, kind) => tyreClass(c, kind.endsWith('_policja'), PACK_OFFROAD[kind])),
  // 26 KM. Only one rebuilt after a find in a barn ever moves (barn/trabant.ts)
  trabant: {
    drivetrain: 'FWD',
    maxSpeedOutside: 11.5,
    aeroDrag: 0.00072, // -> ~115 km/h
    maxSpeedInside: 6,
    maxReverseSpeed: 3.2,
    engineAccel: 4.4,
    brakeDecel: 10,
    maxSteerNormal: 0.6,
    maxSteerDrift: 0.72,
    frontStiffness: 4.7,
    rearStiffness: 4.4,
    frontGrip: 1.02,
    rearGrip: 1.1,
    throttleOversteer: 0.12,
    inertiaFactor: 0.8,
    rollFactor: 0.009,
    pitchFactor: 0.0068,
    suspFreqHz: 1.3,
    suspZeta: 0.26,
    suspTravel: 0.07,
  },
  // Fallback entries for non-car kinds
  ravaglioli_kps32: getDefaultDriftSpec(),
  workbench: getDefaultDriftSpec(),
  tool_cabinet: getDefaultDriftSpec(),
  tire_rack: getDefaultDriftSpec(),
  tire_rack_tv: getDefaultDriftSpec(),
  parts_rack_bay: getDefaultDriftSpec(),
  pallet_rack: getDefaultDriftSpec(),
  compressor: getDefaultDriftSpec(),
  rubber_mat: getDefaultDriftSpec(),
  office_desk: getDefaultDriftSpec(),
  sofa: getDefaultDriftSpec(),
  bhp_lockers: getDefaultDriftSpec(),
  milling_machine: getDefaultDriftSpec(),
  jdm_poster: getDefaultDriftSpec(),
  potted_plant: getDefaultDriftSpec(),
  installation: getDefaultDriftSpec(),
  rent: getDefaultDriftSpec(),
  corner_led_lamp: getDefaultDriftSpec(),
  armchair: getDefaultDriftSpec(),
  wheel_coffee_table: getDefaultDriftSpec(),
  engine_crane: getDefaultDriftSpec(),
  engine_stand: getDefaultDriftSpec(),
  workshop_heater: getDefaultDriftSpec(),
  halina_tv_station: getDefaultDriftSpec(),
  wheel_wall_display: getDefaultDriftSpec(),
  wall_tv: getDefaultDriftSpec(),
  halina_banner: getDefaultDriftSpec(),
};

for (const [kind, [front, rear]] of Object.entries(STOCK_DOWNFORCE)) {
  const spec = CAR_DRIFT_SPECS[kind as ObjectKind];
  spec.downforceFront = front;
  spec.downforceRear = rear;
}

function getDefaultDriftSpec(): CarDriftSpec {
  return {
    drivetrain: 'RWD',
    maxSpeedOutside: 16.0,
    aeroDrag: 0.0004,
    maxSpeedInside: 6.8,
    maxReverseSpeed: 3.8,
    engineAccel: 7.5,
    brakeDecel: 12.0,
    maxSteerNormal: 0.58,
    maxSteerDrift: 0.8,
    frontStiffness: 5.2,
    rearStiffness: 4.5,
    frontGrip: 1.15,
    rearGrip: 1.2,
    throttleOversteer: 0.45,
    inertiaFactor: 0.92,
    rollFactor: 0.0065,
    pitchFactor: 0.005,
    suspFreqHz: 1.75,
    suspZeta: 0.36,
    suspTravel: 0.065,
  };
}

export interface DriftInput {
  // 0..1: keys give 0 or 1, a pad anything between
  throttle: number; // W / ArrowUp
  brakeRev: number; // S / ArrowDown
  steerLeft: number; // A / ArrowLeft
  steerRight: number; // D / ArrowRight
  /** steerLeft / steerRight come from a stick, not from keys: they ask for an angle, also at full deflection.
   *  Aids meant for the keyboard belong where neither this nor `steerDirect` is set */
  steerAnalog?: boolean;
  /** Steering wheel: its position is the position of the front wheels, +1 full left .. -1 full right.
   *  Replaces steerLeft / steerRight together with their smoothing, speed limit and self-aligning */
  steerDirect?: number | null;
  handbrake: number; // 0 or 1 (Space)
  clutchKick: number; // 0 or 1 (Shift)
  /** Gearbox output for this frame; without it the car always pulls as if in the right gear */
  drive?: DriveInput;
}

/** What the gearbox (engineModel.ts) hands to the physics */
export interface DriveInput {
  /** Manual gearbox: the gear picks the direction, S only brakes */
  manual: boolean;
  /** -1 reverse, 0 neutral, 1..n forward */
  gear: number;
  /** Share of the engine's pull that reaches the wheels, 0..1 */
  force: number;
  /** How hard the wheels can be spun in this gear, 0..1 */
  traction: number;
  /** Engine braking multiplier */
  engineBrake: number;
  /** Speed of the driven wheels at the limiter in this gear (m/s), for the realistic driving */
  gearTop?: number;
  /** The engine gives nothing (out of fuel): no gas, no reverse */
  dead?: boolean;
}

const DIRECT_DRIVE: DriveInput = { manual: false, gear: 1, force: 1, traction: 1, engineBrake: 1 };

export type { ImpactMaterial };

export interface DriftCarState extends SuspensionState {
  /** 0..1: how deep in the wake of another car (slipstream.ts) */
  draft: number;
  carId: string | null;
  x: number;
  z: number;
  rotY: number;
  /** World-space velocity (m/s) */
  vx: number;
  vz: number;
  /** Signed forward speed along car's local +Z axis (m/s) */
  vFwd: number;
  /** Signed lateral velocity along car's local +X (left) axis (m/s) */
  vLat: number;
  /** Angular velocity around Y axis (rad/s, positive = left turn) */
  yawRate: number;
  /** Front wheel steering angle (rad, positive = left) */
  steer: number;
  /** World velocity at the previous suspension step (for measured chassis accel) */
  suspPrevVx: number;
  suspPrevVz: number;
  /** Current slip angle magnitude (degrees) */
  slipAngleDeg: number;
  /** Signed slip angle (radians, velocity direction minus heading) */
  slipAngleRad: number;
  /** Rear wheel slip intensity [0..1] for skid marks & smoke */
  rearWheelSlip: number;
  /** Front wheel slip intensity [0..1] (AWD smoke / lockup) */
  frontWheelSlip: number;
  /** Slip of each wheel 0..1 (FL, FR, RL, RR; written in place): the two values above are the axle maxima */
  wheelSlip: number[];
  /** Wheelspin under power of each wheel 0..1 (tireModel.ts) */
  wheelSpin: number[];
  /** Smoothed tyre accelerations that lean the car onto its wheels (m/s^2, forward / left) */
  loadLong: number;
  loadLat: number;
  /** How fast the weight is moving sideways right now (-1..1) */
  loadRush: number;
  /** True when actively sustaining a drift */
  isDrifting: boolean;
  /** Active drift combo points */
  driftScore: number;
  /** Best single-drift score in current driving session */
  bestDriftScore: number;
  /** Grace timer (s) allowing smooth drift transitions (manji / S-bends) without resetting combo */
  driftGraceTimer: number;
  /** True when touching a wall/obstacle */
  colliding: boolean;
  /** Surface under each wheel, FL, FR, RL, RR (written in place every frame) */
  wheelSurfaces: Surface[];
  /** Wheel on a bare rim, in the same order (its tyre has come off, tireOff.ts); -1 = none */
  bareRim: number;
  /** 0..1: how deep the driven wheels have dug themselves in */
  dugIn: number;
  /** Surface under most wheels (HUD) */
  surface: Surface;
  /** Punctured tyres, bit i = wheel i (FL, FR, RL, RR); set by the driving loop (tirePuncture.ts) */
  flatTires: number;
  /**
   * Strongest impact of the last step (car damage & audio input): closing speed along the contact
   * normal (m/s, 0 = none), world-space unit direction from the car towards the contact,
   * the id of the car that was hit (null for walls/barriers), and the hit surface material
   */
  impactSpeed: number;
  impactDirX: number;
  impactDirZ: number;
  /** Where it was hit, car-local (+X left, +Z front) */
  impactPointX: number;
  impactPointZ: number;
  /** What the car leans on or did a moment ago (carContact.ts), and how long ago (s) */
  pressAge: number;
  pressX: number;
  pressZ: number;
  pressSide: number;
  impactOtherId: string | null;
  impactKind: ImpactMaterial;
  /** Cooldown before next speed-bump hit (s) */
  bumpCooldown: number;
  /** Underbody scrape intensity on speed bumps for lowered cars (0..1) */
  bumpScrape: number;
  /** One-shot landing impact loudness (0..1, consumed by CarAudio) */
  bumpLandingImpact: number;
}

export function createInitialDriftState(
  carId: string | null = null,
  x = 0,
  z = 0,
  rotY = 0
): DriftCarState {
  return {
    ...createSuspensionState(),
    draft: 0,
    suspPrevVx: 0,
    suspPrevVz: 0,
    carId,
    x,
    z,
    rotY,
    vx: 0,
    vz: 0,
    vFwd: 0,
    vLat: 0,
    yawRate: 0,
    steer: 0,
    slipAngleDeg: 0,
    slipAngleRad: 0,
    rearWheelSlip: 0,
    frontWheelSlip: 0,
    wheelSlip: [0, 0, 0, 0],
    wheelSpin: [0, 0, 0, 0],
    loadLong: 0,
    loadLat: 0,
    loadRush: 0,
    isDrifting: false,
    driftScore: 0,
    bestDriftScore: 0,
    driftGraceTimer: 0,
    colliding: false,
    wheelSurfaces: [Surface.Concrete, Surface.Concrete, Surface.Concrete, Surface.Concrete],
    bareRim: -1,
    dugIn: 0,
    surface: Surface.Concrete,
    flatTires: 0,
    impactSpeed: 0,
    impactDirX: 0,
    impactDirZ: 0,
    impactPointX: 0,
    impactPointZ: 0,
    pressAge: 1,
    pressX: 0,
    pressZ: 0,
    pressSide: 0,
    impactOtherId: null,
    impactKind: 'concrete',
    bumpCooldown: 0,
    bumpScrape: 0,
    bumpLandingImpact: 0,
  };
}

/** Deepest contact first; walls have the last word, so another car cannot push ours through one */
const CONTACT_PASSES = 5;
const WALL_PASSES = 2;

/** How fast a car held up by something turns to get past it, under power (rad/s) */
const SLIP_OFF_RATE = 1.2;
const SLIP_OFF_SPEED = 4;
/** ...and how fast it shuffles sideways along it (m/s) */
const SLIP_OFF_SHIFT = 1;
/** A pushing car touches the obstacle only now and then: the contact counts for this long (s) */
const PRESS_HOLD = 0.12;

/**
 * Which way (1 left, -1 right, less when moving) to turn a car whose engine pushes it against an obstacle: the way the driver steers, else away from
 * the side that caught on a wall, post, gate or bumper. Only dead square into a wall it stays.
 */
function slipOff(ds: DriftCarState, drive: number, steer: number, fx: number, fz: number, speed: number): number {
  const len = Math.hypot(ds.pressX, ds.pressZ);
  if (ds.pressAge > PRESS_HOLD || len < 0.1 || speed > SLIP_OFF_SPEED) return 0;
  const nx = ds.pressX / len;
  const nz = ds.pressZ / len;
  const into = -(fx * nx + fz * nz) * drive;
  if (into < 0.2) return 0;
  // Sine of the angle between the car and the obstacle's normal; > 0: turning left makes it grow
  const lean = (fz * nx - fx * nz) * drive;
  let turn = 0;
  if (Math.abs(steer) > 0.05) turn = Math.sign(steer) * drive;
  else if (Math.abs(ds.pressSide) > 0.003) turn = -Math.sign(ds.pressSide) * drive;
  else if (Math.abs(lean) > 0.01) turn = Math.sign(lean);
  return turn * (1 - speed / SLIP_OFF_SPEED);
}

/** The car has run off the map or into a building without a wall: back to where it was, bouncing off */
function turnBack(ds: DriftCarState, x: number, z: number, isOutOfBounds: (x: number, z: number) => boolean): void {
  let nx = 0;
  let nz = 0;
  for (let i = 0; i < 8; i++) {
    const [ux, uz] = [Math.sin((i * Math.PI) / 4), Math.cos((i * Math.PI) / 4)];
    if (isOutOfBounds(x + ux, z + uz)) { nx -= ux; nz -= uz; }
  }
  const len = Math.hypot(nx, nz);
  const speed = Math.hypot(ds.vx, ds.vz);
  ds.x = x;
  ds.z = z;
  ds.colliding = true;
  // Already inside (a tile loaded on top of us): wait there for roadRescue.ts
  if (isOutOfBounds(x, z)) { ds.vx = ds.vz = ds.yawRate = 0; return; }
  if (len > 0.1) { nx /= len; nz /= len; }
  else if (speed > 0) { nx = -ds.vx / speed; nz = -ds.vz / speed; }
  ds.pressX += nx;
  ds.pressZ += nz;
  const vn = ds.vx * nx + ds.vz * nz;
  if (vn >= 0) return;
  ds.vx -= nx * vn * 1.3;
  ds.vz -= nz * vn * 1.3;
  if (-vn <= ds.impactSpeed) return;
  ds.impactSpeed = -vn;
  ds.impactDirX = -nx;
  ds.impactDirZ = -nz;
  // Far out: the damage model brings it back to the edge of the bodywork
  ds.impactPointX = (-nx * Math.cos(ds.rotY) + nz * Math.sin(ds.rotY)) * 9;
  ds.impactPointZ = (-nx * Math.sin(ds.rotY) - nz * Math.cos(ds.rotY)) * 9;
  ds.impactOtherId = null;
  ds.impactKind = 'concrete';
}

/** Shared live data channel from 60 FPS physics loop to 3D DriftEffects (zero React re-renders) */
export interface DriftFxFrameData {
  /** Somebody is at the wheel, also in the air: races and measured stretches go by it */
  active: boolean;
  /** Off the ground: no tyre marks, smoke or dust */
  airborne: boolean;
  carX: number;
  carZ: number;
  rotY: number;
  vx: number;
  vz: number;
  speed: number;
  rearWheelSlip: number;
  frontWheelSlip: number;
  /** FL, FR, RL, RR (the driven car's live array) */
  wheelSlip: ArrayLike<number>;
  carWidth: number;
  carLength: number;
  drivetrain: DrivetrainType;
}

export function isPositionInsideHall(x: number, z: number): boolean {
  return (
    (x >= -0.35 && x <= HALL.LENGTH + 0.35 && z >= -0.35 && z <= HALL.WIDTH + 0.35) ||
    isPositionInsideHalina(x, z)
  );
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Share of `engineAccel` left at the end of the torque curve (speed ratio 1) */
const TORQUE_AT_REF = 0.47;

/** Engine acceleration (m/s^2) outside: torque curve up to `ref`, constant power (~1/v) beyond it */
function outdoorEngineAccel(engineAccel: number, ref: number, speed: number): number {
  const ratio = speed / Math.max(ref, 0.1);
  return engineAccel * (ratio <= 1 ? 1.22 - 0.75 * ratio * ratio : TORQUE_AT_REF / ratio);
}

/**
 * Forward pull of the engine on the driven axle (m/s^2), all wheels together: tuned engine and swap
 * (`engineAccel`) times gear, shift gap and limiter (`drive.force`). Before clutch kick and grip limits,
 * so this is the one place a differential model takes its input torque from.
 */
export function drivenAxleAccel(
  driftSpec: CarDriftSpec,
  drive: DriveInput,
  curveEnd: number,
  speed: number,
  insideHall: boolean
): number {
  if (!insideHall) return outdoorEngineAccel(driftSpec.engineAccel, curveEnd, speed) * drive.force;
  const ratio = clamp(speed / Math.max(curveEnd, 0.1), 0, 1.15);
  return driftSpec.engineAccel * clamp(1.22 - 0.75 * ratio * ratio, 0.1, 1.22) * drive.force;
}

/** Natural top speed (m/s) on the concrete yard: where full throttle balances air + rolling drag */
export function topSpeedOutside(spec: CarDriftSpec): number {
  return driveBalance(spec, 1);
}

/** The same with the pull multiplied by the gearing */
export function driveBalance(spec: CarDriftSpec, gearing: number): number {
  if (!(spec.engineAccel > 0 && spec.maxSpeedOutside > 0)) return 0;
  const roll = SURFACE_PARAMS[Surface.Concrete].rollRes + (spec.toeDrag ?? 0);
  let lo = 0;
  let hi = 200;
  for (let i = 0; i < 30; i++) {
    const v = (lo + hi) * 0.5;
    if (outdoorEngineAccel(spec.engineAccel, spec.maxSpeedOutside, v) * gearing > spec.aeroDrag * v * v + roll) lo = v;
    else hi = v;
  }
  return lo;
}

/** rad/s of the front wheels under a steering wheel: faster than any hands */
const DIRECT_STEER_RATE = 12;

/** Below this speed (m/s, ~61 km/h) handling is untouched; above it steering and yaw get calmer */
const HIGH_SPEED_FROM = 17;
/** Nose-into-the-wind stability gained towards very high speed (yaw rad/s^2 per rad of slip) */
const HIGH_SPEED_ALIGN = 32;
/** How fast a car that is over a speed limit (hall, reverse gear) is eased down to it (m/s^2) */
export const EASE_DECEL = 25;
/** Extra pull along the nose while a tied rear axle slides, so a drift does not bog down (share) */
const SLIDE_PULL = 0.15;
/** Beyond this angle (rad) a power slide leans back instead of spinning round: keys have no half throttle */
const SLIDE_CATCH_FROM = 0.65;
const SLIDE_CATCH = 20;
/**
 * Power slide: sideways tyres eat the speed much faster than the engine can give it back, so a drift would die out.
 * On the gas the car gets back up to SLIDE_BUDGET x the engine's pull, until it gains SLIDE_GAIN x that pull.
 * Tied to the pull, so a weak car still slides slower than a strong one.
 */
const SLIDE_BUDGET = 1.4;
const SLIDE_GAIN = 0.12;
/** Share of it left with an open differential */
const SLIDE_OPEN_DIFF = 0.55;
/** Rear axle slip (rad) at which it fades in, body angle at which it fades out (38 to 50 degrees) */
const SLIDE_FROM = 0.16;
const SLIDE_FULL = 0.32;
const SLIDE_WIDE = 0.66;
const SLIDE_TOO_WIDE = 0.87;
/** Pavers and setts take a little speed (m/s^2 at roughness 1), loose ground takes most of the help */
const SLIDE_ROUGH_LOSS = 0.8;
const SLIDE_LOOSE_LOSS = 0.85;
/** Pull in reverse gear (m/s^2) */
export const REVERSE_ACCEL = 4.2;
/** Both pedals down: how much of the engine's pull the brake pedal takes away once the car rolls */
const BRAKE_CUTS_PULL = 0.85;
/** Below this speed (m/s) the engine keeps its full pull against the brakes: burnout on the spot */
const BURNOUT_SPEED = 1.5;
/**
 * One grip budget for braking and cornering (friction ellipse). Squared share of the cornering grip that full braking
 * takes from each axle: the front gives up more, so the car pushes wide instead of spinning round
 */
const BRAKE_TAKES_FRONT = 0.75;
const BRAKE_TAKES_REAR = 0.6;
/** ...and squared share of the braking force that tyres cornering at their limit have no grip for */
const CORNER_TAKES_BRAKE = 0.45;
/**
 * Engine braking goes through the driven wheels only: the most one axle can hold back (m/s^2 at full grip), and how much
 * of its cornering grip that takes. Lifting off in a corner tucks a rear-driven car in and pushes a front-driven one wide
 */
const COAST_LIMIT = 8.6;
const COAST_TAKES_SIDE = 1.4;
/** ...and never more than this (squared share): a downshift or snow must not spin a car steered with keys */
const COAST_TAKES_MAX = 0.2;
/** A car this long between the axles (m) feels all of it; the shorter ones turn round too easily as it is */
const COAST_FULL_WHEELBASE = 2.2;
const COAST_NO_WHEELBASE = 1.5;
/**
 * Breakaway: a tyre pushed past its best angle grips a little less, so the limit can be felt. In multiples of
 * angle x stiffness; the steering assist holds the front tyres right where it starts (ASSIST_PEAK)
 */
const BREAK_FROM = 2.1;
const BREAK_FULL = 4.5;
const BREAK_FRONT = 0.14;
/** The rear only when it slides without wheelspin: spinning wheels have paid already, and power slides stay as they are */
const BREAK_REAR = 0.1;
/** Longest distance the car may move between two collision tests (m) */
export const MAX_STEP_DIST = 0.25;

/** Per-frame surface contact, aggregated per axle and per side (module scratch, zero allocation) */
export interface SurfaceContact {
  frontLat: number;
  rearLat: number;
  frontLong: number;
  rearLong: number;
  frontStiff: number;
  rearStiff: number;
  /** Longitudinal grip under each wheel: FL, FR, RL, RR */
  wheelLong: number[];
  /** Mean longitudinal grip of left / right wheels */
  leftLong: number;
  rightLong: number;
  /** Rolling resistance of left / right wheel pairs: constant part and speed-proportional part */
  leftRoll: number;
  rightRoll: number;
  leftRollDrag: number;
  rightRollDrag: number;
  roughness: number;
  /** Mean longitudinal grip for the service brakes: on pavers and setts a slammed car keeps most of it */
  brakeLong: number;
  /** Share of the wheels on loose ground, 0..1 */
  loose: number;
  /** Mean torque-curve multiplier of the 4 wheels (not a speed limit) */
  topSpeed: number;
  /** Flat tyres: share of the engine's pull left at this speed, and how far the front ones steer by themselves (rad) */
  flatPull: number;
  flatSteer: number;
}

const SURF: SurfaceContact = {
  frontLat: 1,
  rearLat: 1,
  frontLong: 1,
  rearLong: 1,
  frontStiff: 1,
  rearStiff: 1,
  wheelLong: [1, 1, 1, 1],
  leftLong: 1,
  rightLong: 1,
  leftRoll: 0,
  rightRoll: 0,
  leftRollDrag: 0,
  rightRollDrag: 0,
  roughness: 0,
  brakeLong: 1,
  loose: 0,
  topSpeed: 1,
  flatPull: 1,
  flatSteer: 0,
};
const SURFACE_COUNTS = SURFACE_PARAMS.map(() => 0);

const offroadCache = new Map<number, readonly SurfaceParams[]>();

/** Surface table as this car feels it: loose ground is nearer to concrete for a real off-roader */
function surfacesFor(offroad = 0): readonly SurfaceParams[] {
  if (!(offroad > 0)) return SURFACE_PARAMS;
  let table = offroadCache.get(offroad);
  if (!table) {
    const up = (k: number) => k + Math.max(0, 1 - k) * offroad;
    table = SURFACE_PARAMS.map((p, i) =>
      SURFACE_PARAMS[i].fx !== 'rubber'
        ? {
            ...p,
            longGrip: up(p.longGrip),
            latGrip: up(p.latGrip),
            stiffness: up(p.stiffness),
            topSpeed: up(p.topSpeed),
            rollRes: p.rollRes * (1 - offroad),
            rollDrag: p.rollDrag * (1 - offroad),
          }
        : p
    );
    offroadCache.set(offroad, table);
  }
  return table;
}

/** Grip a wheel keeps without its tyre */
const BARE_RIM_GRIP = 0.1;
/** What the oil on the road leaves each wheel */
const OILED = [1, 1, 1, 1];

/** Sample the 4 wheel surfaces and fold them into per-axle / per-side tire multipliers. */
export function updateSurfaceContact(ds: DriftCarState, carSpec: CatalogItem, driftSpec?: CarDriftSpec): SurfaceContact {
  const ws = ds.wheelSurfaces;
  sampleWheelSurfaces(ds.x, ds.z, ds.rotY, carSpec.width, carSpec.length, ws);
  const params = surfacesFor((driftSpec ?? CAR_DRIFT_SPECS[carSpec.kind])?.offroad);
  const fl = params[ws[0]] ?? SURFACE_PARAMS[Surface.Concrete];
  const fr = params[ws[1]] ?? SURFACE_PARAMS[Surface.Concrete];
  const rl = params[ws[2]] ?? SURFACE_PARAMS[Surface.Concrete];
  const rr = params[ws[3]] ?? SURFACE_PARAMS[Surface.Concrete];
  // Same places as in sampleWheelSurfaces
  const [sin, cos] = [Math.sin(ds.rotY), Math.cos(ds.rotY)];
  const kept = (i: number) => {
    if (i === ds.bareRim) return BARE_RIM_GRIP;
    return stains.length ? OILED[i] : 1;
  };
  if (stains.length) {
    for (let i = 0; i < 4; i++) {
      const side = (i & 1 ? -1 : 1) * carSpec.width * WHEEL_TRACK_FACTOR;
      const along = (i < 2 ? 1 : -1) * carSpec.length * WHEEL_AXLE_FACTOR;
      OILED[i] = oilGrip(ds.x + side * cos + along * sin, ds.z - side * sin + along * cos);
    }
  }
  // All-terrain tyres give back a share of what rain and snow take
  const weatherGrip = driftSpec?.weatherGrip ?? 0;
  const weather = (k = 1) => k + (1 - k) * weatherGrip;
  // Weather (wet / snow) scales outdoor grip per wheel; the hall floor keeps factor 1 (weather.ts)
  const flLong = fl.longGrip * weather(WEATHER_GRIP_LONG[ws[0]]) * kept(0);
  const frLong = fr.longGrip * weather(WEATHER_GRIP_LONG[ws[1]]) * kept(1);
  const rlLong = rl.longGrip * weather(WEATHER_GRIP_LONG[ws[2]]) * kept(2);
  const rrLong = rr.longGrip * weather(WEATHER_GRIP_LONG[ws[3]]) * kept(3);
  SURF.frontLat = (fl.latGrip * weather(WEATHER_GRIP_LAT[ws[0]]) * kept(0) + fr.latGrip * weather(WEATHER_GRIP_LAT[ws[1]]) * kept(1)) * 0.5;
  SURF.rearLat = (rl.latGrip * weather(WEATHER_GRIP_LAT[ws[2]]) * kept(2) + rr.latGrip * weather(WEATHER_GRIP_LAT[ws[3]]) * kept(3)) * 0.5;
  SURF.frontLong = (flLong + frLong) * 0.5;
  SURF.rearLong = (rlLong + rrLong) * 0.5;
  SURF.frontStiff = (fl.stiffness * weather(WEATHER_GRIP_STIFF[ws[0]]) + fr.stiffness * weather(WEATHER_GRIP_STIFF[ws[1]])) * 0.5;
  SURF.rearStiff = (rl.stiffness * weather(WEATHER_GRIP_STIFF[ws[2]]) + rr.stiffness * weather(WEATHER_GRIP_STIFF[ws[3]])) * 0.5;
  SURF.wheelLong[0] = flLong;
  SURF.wheelLong[1] = frLong;
  SURF.wheelLong[2] = rlLong;
  SURF.wheelLong[3] = rrLong;
  SURF.leftLong = (flLong + rlLong) * 0.5;
  SURF.rightLong = (frLong + rrLong) * 0.5;
  SURF.leftRoll = (fl.rollRes + rl.rollRes) * 0.5;
  SURF.rightRoll = (fr.rollRes + rr.rollRes) * 0.5;
  SURF.leftRollDrag = (fl.rollDrag + rl.rollDrag) * 0.5;
  SURF.rightRollDrag = (fr.rollDrag + rr.rollDrag) * 0.5;
  SURF.roughness = (fl.roughness + fr.roughness + rl.roughness + rr.roughness) * 0.25;
  SURF.brakeLong = (SURF.frontLong + SURF.rearLong) * 0.5;
  SURF.loose =
    ((fl.fx === 'rubber' ? 0 : 1) + (fr.fx === 'rubber' ? 0 : 1) + (rl.fx === 'rubber' ? 0 : 1) + (rr.fx === 'rubber' ? 0 : 1)) * 0.25;
  SURF.topSpeed = (fl.topSpeed + fr.topSpeed + rl.topSpeed + rr.topSpeed) * 0.25;

  // Majority surface for the HUD (ties go to the rear wheels, which are sampled last)
  for (let i = 0; i < SURFACE_COUNTS.length; i++) SURFACE_COUNTS[i] = 0;
  let best = ws[3];
  let bestCount = 0;
  for (let i = 0; i < 4; i++) {
    const c = ++SURFACE_COUNTS[ws[i]];
    if (c >= bestCount) {
      bestCount = c;
      best = ws[i];
    }
  }
  ds.surface = best;
  return SURF;
}

/** Roughness of brushed concrete: up to here the suspension setup does not matter, from ruts (grass) on it matters fully */
const SMOOTH_ROUGHNESS = 0.04;
const RUTS_ROUGHNESS = 0.8;
/** Pavers and setts are below this, gravel, grass and kerbs above */
const PAVED_ROUGHNESS = 0.55;

/** Share of that loss the brakes feel: all of it only in ruts, on paved streets a slammed car must still stop */
const ROUGH_BRAKE_SHARE = 0.35;

/** Low, stiff cars skip over bumps and lose contact, high and soft ones keep their wheels on the ground */
export function applyRoughGround(sc: SurfaceContact, roughLoss: number): void {
  const rough = clamp((sc.roughness - SMOOTH_ROUGHNESS) / (RUTS_ROUGHNESS - SMOOTH_ROUGHNESS), 0, 1);
  if (rough === 0) return;
  const k = 1 - roughLoss * rough;
  sc.frontLat *= k;
  sc.rearLat *= k;
  sc.frontLong *= k;
  sc.rearLong *= k;
  for (let i = 0; i < 4; i++) sc.wheelLong[i] *= k;
  sc.brakeLong *= roughLoss > 0 && sc.roughness < PAVED_ROUGHNESS ? 1 - roughLoss * rough * ROUGH_BRAKE_SHARE : k;
}

/** Grip lost in the deepest rut, and how hard it holds the wheels (m/s^2); less once the car has got going */
const RUT_GRIP_LOSS = 0.4;
const RUT_DRAG = 2.6;
const RUT_FREE_SPEED = 6;
/** Wave in front of a car in the water: drag per metre of depth and (m/s)^2, its limit, and grip lost as the tyres float up */
const WAVE_DRAG = 0.07;
const WAVE_MAX = 5;
const FLOAT_LOSS = 0.09;

/** Ruts and water under the wheels; the wheels dig on in turn. After `updateSurfaceContact`, which knows the surfaces */
export function applySoftGround(sc: SurfaceContact, ds: DriftCarState, carSpec: CatalogItem, driftSpec: CarDriftSpec, dt: number): void {
  ds.dugIn = 0;
  if (sc.loose === 0 || ds.airborne) return;
  const offroad = driftSpec.offroad ?? 0;
  const [sin, cos] = [Math.sin(ds.rotY), Math.cos(ds.rotY)];
  const speed = Math.hypot(ds.vx, ds.vz);
  const driven = driftSpec.drivetrain === 'FWD' ? 0 : 2;
  let kFront = 0;
  let kRear = 0;
  for (let i = 0; i < 4; i++) {
    const surface = ds.wheelSurfaces[i];
    const side = (i & 1 ? -1 : 1) * carSpec.width * WHEEL_TRACK_FACTOR;
    const along = (i < 2 ? 1 : -1) * carSpec.length * WHEEL_AXLE_FACTOR;
    const x = ds.x + side * cos + along * sin;
    const z = ds.z - side * sin + along * cos;
    let k = 1;
    let drag = 0;
    if (surface === Surface.Water) {
      const depth = cityWaterDepth(x, z);
      drag = Math.min(WAVE_MAX, WAVE_DRAG * depth * speed * speed);
      k = 1 - Math.min(0.5, FLOAT_LOSS * depth * speed);
    } else {
      const soft = softnessOf(surface);
      if (soft > 0) {
        workGround(x, z, ds.rotY, surface, speed, ds.wheelSpin[i], offroad, dt);
        const rut = rutAt(x, z);
        const held = rut * (1 - 0.7 * offroad);
        k = 1 - RUT_GRIP_LOSS * held;
        drag = (RUT_DRAG * held) / (1 + speed / RUT_FREE_SPEED);
        if (i >> 1 === driven >> 1) ds.dugIn += rut * 0.5;
      }
    }
    sc.wheelLong[i] *= k;
    if (i < 2) kFront += k * 0.5;
    else kRear += k * 0.5;
    // The mean of the two wheels on a side, like the rolling resistance
    if (i & 1) sc.rightRoll += drag * 0.5;
    else sc.leftRoll += drag * 0.5;
  }
  sc.frontLat *= kFront;
  sc.frontLong *= kFront;
  sc.rearLat *= kRear;
  sc.rearLong *= kRear;
  sc.brakeLong *= (kFront + kRear) * 0.5;
}

/** Tyres gain a little less than the load they get, and lose a little less than it loses */
const LOAD_EXPONENT = 0.85;

/** Over a crest the car gets light and the tyres hold less, in a dip they hold more */
function applyRoadLoad(sc: SurfaceContact, load: number): void {
  if (Math.abs(load - 1) < 0.01) return;
  const k = load ** LOAD_EXPONENT;
  sc.frontLat *= k;
  sc.rearLat *= k;
  sc.frontLong *= k;
  sc.rearLong *= k;
  for (let i = 0; i < 4; i++) sc.wheelLong[i] *= k;
  sc.brakeLong *= k;
}

/** Drag and downforce lost right behind another car */
export const DRAFT_DRAG = 0.35;
export const DRAFT_DOWNFORCE = 0.3;
/** Extra drag of a car that travels sideways: its flank is bigger than its nose and not shaped for it */
export const SIDE_DRAG = 0.9;

/** Cornering grip of an axle with 0, 1 or 2 flat tyres; the rear loses more, so the tail swings out easily */
const FLAT_FRONT_LAT = [1, 0.62, 0.38];
const FLAT_REAR_LAT = [1, 0.55, 0.34];
const FLAT_STIFFNESS = 0.8;
/** Pull and braking of a flat tyre */
const FLAT_LONG = 0.5;
/** The front wheels turn towards a flat tyre by themselves (rad) */
const FLAT_STEER = 0.022;
/** Speed (m/s) at which the engine starts to lose against 0..4 flat tyres; FLAT_FADE above it nothing is left */
const FLAT_SPEED = [Infinity, 15, 12, 9, 7];
const FLAT_FADE = 7;
/** Drag of one flat tyre (m/s^2), and of all of them above that speed: per m/s and at most */
const FLAT_ROLL = 0.35;
const FLAT_FAST_DRAG = 0.25;
const FLAT_FAST_MAX = 3;

/** Punctured tyres: less grip on their axle, drag on their side, and only a slow way home */
export function applyFlatTires(sc: SurfaceContact, mask: number, speed: number): void {
  sc.flatPull = 1;
  sc.flatSteer = 0;
  if (!mask) return;
  const [fl, fr, rl, rr] = [mask & 1, (mask >> 1) & 1, (mask >> 2) & 1, (mask >> 3) & 1];
  const count = fl + fr + rl + rr;
  sc.frontLat *= FLAT_FRONT_LAT[fl + fr];
  sc.rearLat *= FLAT_REAR_LAT[rl + rr];
  sc.frontStiff *= FLAT_STIFFNESS ** (fl + fr);
  sc.rearStiff *= FLAT_STIFFNESS ** (rl + rr);
  for (let i = 0; i < 4; i++) if (mask & (1 << i)) sc.wheelLong[i] *= FLAT_LONG;
  sc.brakeLong *= 1 - ((1 - FLAT_LONG) * count) / 4;
  const over = Math.max(0, speed - FLAT_SPEED[count]);
  const fast = Math.min(FLAT_FAST_MAX, over * FLAT_FAST_DRAG);
  // surfaceDrag takes the mean of both sides
  sc.leftRoll += 2 * FLAT_ROLL * (fl + rl) + fast;
  sc.rightRoll += 2 * FLAT_ROLL * (fr + rr) + fast;
  sc.flatPull = clamp(1 - over / FLAT_FADE, 0, 1);
  sc.flatSteer = FLAT_STEER * (fl - fr);
}

/**
 * Rolling resistance + uneven-ground side pull. Returns the extra longitudinal deceleration
 * magnitude; writes the yaw acceleration from left/right drag imbalance into `SURF_PULL.yaw`.
 * Two wheels on grass drag harder than two on concrete, so the car pulls toward the grass.
 */
const SURF_PULL = { yaw: 0 };
function surfaceDrag(
  sc: SurfaceContact,
  vFwd: number,
  braking: boolean,
  brakeDecel: number,
  halfTrack: number
): number {
  const absV = Math.abs(vFwd);
  const left = sc.leftRoll + sc.leftRollDrag * absV + (braking ? brakeDecel * 0.5 * sc.leftLong : 0);
  const right = sc.rightRoll + sc.rightRollDrag * absV + (braking ? brakeDecel * 0.5 * sc.rightLong : 0);
  // Drag on the left side yaws the nose left (positive yaw) when rolling forward, mirrored in reverse
  const dir = vFwd >= 0 ? 1 : -1;
  SURF_PULL.yaw = absV > 0.5 ? (left - right) * halfTrack * 0.75 * dir : 0;
  return (sc.leftRoll + sc.rightRoll) * 0.5 + (sc.leftRollDrag + sc.rightRollDrag) * 0.5 * absV;
}

export function smoothstep(from: number, to: number, v: number): number {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Share of the grip left once a tyre is past its best angle */
function breakaway(stiffSlip: number, drop: number): number {
  return 1 - drop * smoothstep(BREAK_FROM, BREAK_FULL, Math.abs(stiffSlip));
}

/** Signed slip angle (rad): direction of travel relative to the nose, + = towards the car's left */
function velSlip(vLat: number, vFwd: number): number {
  return Math.atan2(vLat, Math.max(Math.abs(vFwd), 0.6));
}

/** Small random body shake on rough ground + raised-kerb roll lift & rumble kick. */
export function applySurfaceBodyShake(ds: DriftCarState, roughness: number, speed: number, clearance?: number): void {
  // A slammed car rolls less on a kerb, or its sills would go through the road
  const give = clearance === undefined ? 1 : clamp(clearance / 0.08, 0.25, 1);
  const ws = ds.wheelSurfaces;
  const leftKerb = (ws[0] === Surface.Kerb ? 0.5 : 0) + (ws[2] === Surface.Kerb ? 0.5 : 0);
  const rightKerb = (ws[1] === Surface.Kerb ? 0.5 : 0) + (ws[3] === Surface.Kerb ? 0.5 : 0);
  const anyKerb = leftKerb + rightKerb;

  if (anyKerb > 0) {
    // Kerb sits physically higher than the asphalt: tilts the car away from the raised side
    ds.bodyRoll += (rightKerb - leftKerb) * 0.036 * give;
    if (speed > 0.6) {
      const rumble = Math.sin(performance.now() * 0.045 * Math.min(18, speed)) * Math.min(1, speed / 8);
      ds.bodyPitch += rumble * 0.011 * anyKerb * give;
      ds.bodyRoll += rumble * 0.013 * anyKerb * give;
    }
  }

  if (roughness <= 0.01 || speed < 0.5) return;
  const amp = roughness * Math.min(1, speed / 9) * give;
  ds.bodyRoll += (Math.random() - 0.5) * 0.012 * amp;
  ds.bodyPitch += (Math.random() - 0.5) * 0.009 * amp;
}

/** Steering assist: tanh argument at which the front tyres give practically everything they have */
const ASSIST_PEAK = 2;
/** Tyres held at their best angle grip this much better than tyres scrubbing at full lock */
const ASSIST_GRIP = 0.08;

/** Does holding a steering key stop at the best tyre angle? Cars set up for drifting keep the full lock. */
export function hasSteerAssist(drivetrain: CarDriftSpec['drivetrain'], differential: DifferentialKind, driftTyres: boolean): boolean {
  if (drivetrain === 'FWD' || differential === Differential.Open) return true;
  return differential === Differential.Limited && !driftTyres;
}

/** Where the front wheels settle by themselves; gas makes them track the slide */
function casterAngle(throttle: number, vFwd: number, velSlipAngle: number, maxSteer: number, selfSteer = 1): number {
  if (vFwd <= 1.5) return 0;
  const factor = (throttle === 1 ? 0.52 : 0.12 + 0.4 * throttle) * selfSteer;
  return clamp(velSlipAngle * factor, -maxSteer * 0.78, maxSteer * 0.78);
}

/** What the car can run into */
export interface DriveHooks {
  /** Deepest contact of the car at a pose, with everything or with walls only */
  findContact: (x: number, z: number, rotY: number, wallsOnly: boolean) => CarContact | null;
  /** Places the middle of the car can never be in: inside a building, off the map */
  isOutOfBounds: (x: number, z: number) => boolean;
  /** Pushes the car out of round track barriers after every substep; returns true on contact */
  resolveBarriers?: (ds: DriftCarState) => boolean;
}

/**
 * Move the car for one substep at its new velocity, then settle what it touches. `power`: the engine pushes it
 * forward (1), back (-1) or not at all. Returns the car hit this frame, to be passed to the next substep.
 */
export function moveAndCollide(
  ds: DriftCarState,
  vx: number,
  vz: number,
  omega: number,
  power: number,
  speed: number,
  carSpec: CatalogItem,
  subDt: number,
  hooks: DriveHooks,
  struck: string | null
): string | null {
  const fx = Math.sin(ds.rotY);
  const fz = Math.cos(ds.rotY);
  const lx = Math.cos(ds.rotY);
  const lz = -Math.sin(ds.rotY);
  const { x: fromX, z: fromZ } = ds;
  const slip = power ? slipOff(ds, power, ds.steer, fx, fz, speed) : 0;
  ds.rotY += (omega + slip * SLIP_OFF_RATE) * subDt;
  // Sideways as seen from the end of the car that pushes
  ds.x += (vx + lx * slip * power * SLIP_OFF_SHIFT) * subDt;
  ds.z += (vz + lz * slip * power * SLIP_OFF_SHIFT) * subDt;
  const held = { x: ds.pressX, z: ds.pressZ, side: ds.pressSide };
  ds.pressX = ds.pressZ = ds.pressSide = 0;
  ds.vx = vx;
  ds.vz = vz;
  ds.yawRate = omega;

  // === 3. CONTACTS: slide along what was hit and bounce off it ===
  for (let pass = 0; pass < CONTACT_PASSES; pass++) {
    const contact = hooks.findContact(ds.x, ds.z, ds.rotY, pass >= CONTACT_PASSES - WALL_PASSES);
    if (!contact) {
      if (pass < CONTACT_PASSES - WALL_PASSES) break;
      continue;
    }
    const givesWay = contact.share < 1;
    resolveContact(ds, contact, carSpec.width, carSpec.length, givesWay && struck === contact.otherId);
    if (givesWay) struck = contact.otherId;
  }
  if (hooks.isOutOfBounds(ds.x, ds.z)) turnBack(ds, fromX, fromZ, hooks.isOutOfBounds);

  if (hooks.resolveBarriers?.(ds)) ds.colliding = true;
  if (ds.pressX || ds.pressZ) ds.pressAge = 0;
  else {
    ds.pressAge += subDt;
    ds.pressX = held.x;
    ds.pressZ = held.z;
    ds.pressSide = held.side;
  }
  return struck;
}

/** Car-frame velocity and slip angle after the last substep; returns the speed */
export function settleTelemetry(ds: DriftCarState): number {
  // Recompute final car-frame velocity & telemetry metrics
  const fx = Math.sin(ds.rotY);
  const fz = Math.cos(ds.rotY);
  const lx = Math.cos(ds.rotY);
  const lz = -Math.sin(ds.rotY);
  ds.vFwd = ds.vx * fx + ds.vz * fz;
  ds.vLat = ds.vx * lx + ds.vz * lz;

  const finalSpeed = Math.hypot(ds.vx, ds.vz);
  const slipRad =
    finalSpeed > 1.0 && ds.vFwd > -0.2
      ? Math.atan2(ds.vLat, Math.max(Math.abs(ds.vFwd), 0.35))
      : 0;
  ds.slipAngleRad = slipRad;
  ds.slipAngleDeg = Math.abs(slipRad) * (180 / Math.PI);
  return finalSpeed;
}

/** Is it a drift, and what is it worth? `lr`: rear axle to centre of gravity (m) */
export function scoreDrift(ds: DriftCarState, finalSpeed: number, lr: number, dt: number): void {
  // Active drift state & drift score accumulation
  // The rear axle itself must slide: the nose also points off the path in a tight, slow, grippy corner
  const rearSlide = Math.abs(ds.vLat - ds.yawRate * lr);
  const activelySliding =
    finalSpeed > 2.4 &&
    ds.vFwd > 0.3 &&
    ds.slipAngleDeg >= 11 &&
    Math.abs(ds.vLat) > 0.75 &&
    rearSlide > 0.21 * ds.vFwd;

  if (activelySliding) {
    ds.isDrifting = true;
    ds.driftGraceTimer = 0.85; // Keep combo alive during S-curve transitions!
    // Points scale with slip angle and speed
    const angleMult = clamp(ds.slipAngleDeg / 25, 0.5, 2.4);
    const speedMult = clamp(finalSpeed / 7.5, 0.5, 2.2);
    ds.driftScore += Math.round(140 * angleMult * speedMult * dt);
    if (ds.driftScore > ds.bestDriftScore) {
      ds.bestDriftScore = ds.driftScore;
    }
  } else {
    ds.isDrifting = false;
    if (ds.colliding) {
      // Hitting a wall ends the current combo
      ds.driftGraceTimer = 0;
      ds.driftScore = 0;
    } else if (ds.driftGraceTimer > 0) {
      ds.driftGraceTimer = Math.max(0, ds.driftGraceTimer - dt);
      if (ds.driftGraceTimer === 0) {
        ds.driftScore = 0;
      }
    }
  }
}

/**
 * Step 2D slip-angle drift physics with 4 substeps per frame (more at high speed) for rock-solid stability.
 * Seamlessly blends crisp Ackermann parking kinematics at low speed with realistic
 * RWD/AWD/FWD oversteer, handbrake initiation, clutch-kick wheelspin, and caster
 * self-aligning counter-steer at driving speeds.
 */
export function stepDriftPhysics(
  ds: DriftCarState,
  input: DriftInput,
  carSpec: CatalogItem,
  driftSpec: CarDriftSpec,
  dt: number,
  hooks: DriveHooks
): void {
  const drive = input.drive ?? DIRECT_DRIVE;
  if (drive.dead) input = { ...input, throttle: 0, clutchKick: 0 };
  // Gas only counts as "power on" when it drives the car forward: revving in neutral must not break grip.
  // A shift does not clear it, or every gear change would straighten a drift.
  const throttle = drive.manual && drive.gear < 1 ? 0 : input.throttle;
  const insideHall = isPositionInsideHall(ds.x, ds.z);
  // Per-wheel surface (epoxy floor, concrete, asphalt, paving, gravel, grass) -> per-axle grip & side drag
  const sc = updateSurfaceContact(ds, carSpec, driftSpec);
  if (driftSpec.roughLoss) applyRoughGround(sc, driftSpec.roughLoss);
  applySoftGround(sc, ds, carSpec, driftSpec, dt);
  applyRoadLoad(sc, ds.gLoad);
  applyFlatTires(sc, ds.flatTires, Math.hypot(ds.vx, ds.vz));
  // Wings work with the air along the car, so a slide takes their force away; brakes and drive get their share too
  const downShare = 1 - DRAFT_DOWNFORCE * ds.draft;
  const downFront = (driftSpec.downforceFront ?? 0) * downShare;
  const downRear = (driftSpec.downforceRear ?? 0) * downShare;
  const pressFront = downforceGrip(downFront, ds.vFwd);
  const pressRear = downforceGrip(downRear, ds.vFwd);
  for (let i = 0; i < 4; i++) sc.wheelLong[i] *= i < 2 ? pressFront : pressRear;
  const halfTrack = carSpec.width * WHEEL_TRACK_FACTOR;
  // Welded / limited-slip axles can hold a slide; the drift aids below fade out with an open one
  const diffLock = driftSpec.drivetrain === 'FWD' ? 0 : lockOf(driftSpec);
  // Only the hall has a speed limit; outside `refFwd` just shapes the engine's torque curve
  const refFwd = insideHall ? driftSpec.maxSpeedInside : driftSpec.maxSpeedOutside;
  const maxFwd = insideHall ? driftSpec.maxSpeedInside : Infinity;
  const maxRev = insideHall ? Math.min(3.0, driftSpec.maxReverseSpeed) : driftSpec.maxReverseSpeed;

  const wheelbase = carSpec.length * 0.62;
  const frontWeight = driftSpec.frontWeight ?? FRONT_WEIGHT;
  const lf = wheelbase * (1 - frontWeight); // Front axle distance from CG
  const lr = wheelbase * frontWeight; // Rear axle distance from CG

  const steerInput = input.steerLeft - input.steerRight; // +1 left, -1 right
  const totalSpeed = Math.hypot(ds.vx, ds.vz);

  // Determine current steering lock limit (wider lock when drifting for smooth keyboard counter-steer)
  const driftBlend = clamp((ds.slipAngleDeg - 8) / 20, 0, 1);
  const maxSteer =
    driftSpec.maxSteerNormal + (driftSpec.maxSteerDrift - driftSpec.maxSteerNormal) * driftBlend;

  // 1 up to HIGH_SPEED_FROM, then falling: a key tap at 150 km/h must not throw the car sideways
  const calm = Math.min(1, HIGH_SPEED_FROM / Math.max(totalSpeed, 0.1));
  const steerCalm = calm * Math.sqrt(calm);

  // Update steering angle with natural front-wheel caster self-alignment during powered drifts
  const velSlipAngle = totalSpeed > 1.2 ? velSlip(ds.vLat, ds.vFwd) : 0;
  // Keyboard assist 0..1: off when parking, on the handbrake and when steering into a slide
  let assist = 0;
  if (
    input.steerDirect == null && !input.steerAnalog && steerInput !== 0 && !input.handbrake && ds.vFwd > 0 &&
    hasSteerAssist(driftSpec.drivetrain, driftSpec.differential ?? 0, driftSpec.driftTyres ?? false)
  ) {
    assist = clamp((ds.vFwd - 4) / 4, 0, 1) * (1 - clamp((velSlipAngle * steerInput - 0.1) / 0.1, 0, 1));
  }
  if (input.steerDirect != null) {
    // One lock at all speeds, so the ratio never changes in the hands. The rate only hides the jump
    // when the wheel takes over from the keyboard
    const diff = clamp(input.steerDirect, -1, 1) * driftSpec.maxSteerDrift - ds.steer;
    ds.steer += clamp(diff, -DIRECT_STEER_RATE * dt, DIRECT_STEER_RATE * dt);
  } else if (steerInput !== 0) {
    // Faster steering response when counter-steering into a slide
    const isCounterSteering =
      Math.abs(ds.vLat) > 0.6 && Math.sign(steerInput) === Math.sign(ds.vLat);
    const steerRate = isCounterSteering ? 4.8 : 3.0 * steerCalm * (driftSpec.steerRate ?? 1);
    // At high speed the lock is measured from the direction of travel, so counter-steer keeps its range
    const lock = maxSteer * steerCalm;
    const steerMin = Math.max(-maxSteer, Math.min(0, velSlipAngle) - lock);
    const steerMax = Math.min(maxSteer, Math.max(0, velSlipAngle) + lock);
    if (input.steerAnalog) {
      // Stick part of the way: the wheels go to that angle and stay there. Near the centre the
      // target meets the self-aligning one below, so letting go gives no jerk
      const caster = casterAngle(throttle, ds.vFwd, velSlipAngle, maxSteer, driftSpec.selfSteer);
      const full = steerInput > 0 ? steerMax : steerMin;
      const diff = caster + (full - caster) * Math.abs(steerInput) - ds.steer;
      const rate = Math.sign(diff) === Math.sign(steerInput) ? steerRate : Math.max(steerRate, 3.2);
      ds.steer += clamp(diff, -rate * dt, rate * dt);
    } else if (assist > 0) {
      // Best tyre angle, measured from where the front axle is really heading
      const heading = Math.atan2(ds.vLat + ds.yawRate * lf, Math.max(ds.vFwd, 2));
      const best = clamp(
        heading + (steerInput * ASSIST_PEAK) / (driftSpec.frontStiffness * sc.frontStiff),
        steerInput > 0 ? 0 : steerMin,
        steerInput > 0 ? steerMax : 0
      );
      const full = steerInput > 0 ? steerMax : steerMin;
      const diff = full + (best - full) * assist - ds.steer;
      const rate = Math.sign(diff) === Math.sign(steerInput) ? steerRate : 3.2;
      // Eases in over the last few degrees, so the wheels do not tremble at the limit
      ds.steer += clamp(diff * (1 - Math.exp(-18 * dt)), -rate * dt, rate * dt);
    } else {
      ds.steer = clamp(ds.steer + steerInput * steerRate * dt, steerMin, steerMax);
    }
  } else if (totalSpeed > 0.15) {
    // Caster self-aligning torque: while on throttle in a drift, front wheels gently track the slide;
    // when coasting off-throttle, wheels recenter toward 0 so the car straightens out cleanly!
    const casterTarget = casterAngle(throttle, ds.vFwd, velSlipAngle, maxSteer, driftSpec.selfSteer);
    const alignRate = (ds.isDrifting ? 4.5 : 3.2) * (driftSpec.selfSteer ?? 1);
    const diff = casterTarget - ds.steer;
    const maxDelta = alignRate * dt;
    if (Math.abs(diff) <= maxDelta) ds.steer = casterTarget;
    else ds.steer += Math.sign(diff) * maxDelta;
  }

  const SUBSTEPS = Math.max(4, Math.ceil(dt / 0.005), Math.ceil((totalSpeed * dt) / MAX_STEP_DIST));
  const subDt = dt / SUBSTEPS;

  ds.colliding = false;
  /** Cars that give way too get one blow a frame: they only move once this step is over */
  let struck: string | null = null;
  ds.impactSpeed = 0;
  ds.impactOtherId = null;

  for (let step = 0; step < SUBSTEPS; step++) {
    const fx = Math.sin(ds.rotY);
    const fz = Math.cos(ds.rotY);
    const lx = Math.cos(ds.rotY);
    const lz = -Math.sin(ds.rotY);

    const vFwd = ds.vx * fx + ds.vz * fz;
    const vLat = ds.vx * lx + ds.vz * lz;
    const speedMag = Math.hypot(vFwd, vLat);
    let omega = ds.yawRate;

    // === 1. LONGITUDINAL TIRE FORCES (Throttle, Clutch-Kick, Braking, Handbrake, Drag) ===
    let aFwd = 0;
    let isBraking = false;
    let pull = 0;
    // Cornering grip left on each axle by engine braking
    let coastFront = 1;
    let coastRear = 1;
    const surfaceBrakeGrip = Math.min(1, sc.brakeLong) * (pressFront + pressRear) * 0.5;
    const vDenom = Math.max(Math.abs(vFwd), 2.0);
    const slipFront = ds.steer + sc.flatSteer - Math.atan2(vLat + omega * lf, vDenom);
    const slipRear = -Math.atan2(vLat - omega * lr, vDenom);
    // Share of their cornering grip the tyres are using right now: the brakes get what is left
    const useFront = Math.tanh(driftSpec.frontStiffness * sc.frontStiff * slipFront);
    const useRear = Math.tanh(driftSpec.rearStiffness * sc.rearStiff * slipRear);
    const pedalGrip = surfaceBrakeGrip * Math.sqrt(1 - CORNER_TAKES_BRAKE * 0.5 * (useFront * useFront + useRear * useRear));
    // Brake pedal together with the gas: the brakes work on their own, below, after the engine
    const bothPedals = input.throttle > 0 && input.brakeRev > 0 && !(drive.manual && drive.gear === 0);
    // The kick is a low-speed trick: fades out above the torque curve, so Shift is no permanent nitro
    const kickFade = insideHall ? 1 : clamp(2 - speedMag / Math.max(refFwd, 0.1), 0, 1);
    const clutchBoost = input.clutchKick && throttle ? 1 + 0.35 * kickFade : 1.0;

    if (drive.manual && drive.gear === -1 && input.throttle) {
      if (vFwd > 0.25) {
        aFwd = -driftSpec.brakeDecel * surfaceBrakeGrip * input.throttle;
        isBraking = true;
      } else {
        aFwd = -REVERSE_ACCEL * input.throttle * drive.force * clamp(1 + vFwd / Math.max(maxRev, 0.1), 0, 1);
      }
    } else if (throttle) {
      if (vFwd < -0.25) {
        // Braking from reverse, limited by surface grip
        aFwd = driftSpec.brakeDecel * surfaceBrakeGrip * throttle;
        isBraking = true;
      } else {
        // Progressive torque curve (stronger launch / mid-range punch for drifting)
        // Soft ground lowers the effective top speed: torque fades earlier, rolling drag wins
        const curveEnd = refFwd * sc.topSpeed;
        aFwd = drivenAxleAccel(driftSpec, drive, curveEnd, speedMag, insideHall) * clutchBoost * throttle * sc.flatPull;
        // RWD/AWD keeps driving forward along the angled nose through a drift
        if (ds.isDrifting && speedMag < refFwd * 0.92) {
          aFwd *= 1 + SLIDE_PULL * diffLock;
        }
        if (input.brakeRev) aFwd *= 1 - BRAKE_CUTS_PULL * input.brakeRev * clamp(Math.abs(vFwd) / BURNOUT_SPEED - 1, 0, 1);
        pull = aFwd;
      }
    } else if (input.brakeRev) {
      if (vFwd > 0.25) {
        // Service brakes (all 4 wheels), limited by surface grip
        aFwd = -driftSpec.brakeDecel * pedalGrip * input.brakeRev;
        isBraking = true;
      } else if (drive.manual || drive.dead) {
        // Manual: S never reverses, it brakes a rolling-back car and holds a standing one
        if (vFwd < -0.25) {
          aFwd = driftSpec.brakeDecel * surfaceBrakeGrip * input.brakeRev;
          isBraking = true;
        } else {
          aFwd = -vFwd / subDt;
        }
      } else {
        // Reverse gear
        const revRatio = clamp(-vFwd / Math.max(maxRev, 0.1), 0, 1.1);
        aFwd = -REVERSE_ACCEL * input.brakeRev * clamp(1 - revRatio, 0, 1);
      }
    } else {
      // Engine braking + rolling resistance
      if (Math.abs(vFwd) > 0.05) {
        const wanted = (2.0 + 0.05 * Math.abs(vFwd)) * drive.engineBrake;
        const toFront = driftSpec.drivetrain === 'FWD' ? 1 : driftSpec.drivetrain === 'AWD' ? 0.5 : 0;
        // On snow or loose ground the driven wheels cannot hold the car back that hard
        const limitF = COAST_LIMIT * Math.max(sc.frontLong, 0.05);
        const limitR = COAST_LIMIT * Math.max(sc.rearLong, 0.05);
        const holdF = Math.min(wanted * toFront, limitF);
        const holdR = Math.min(wanted * (1 - toFront), limitR);
        const takesMax = COAST_TAKES_MAX * smoothstep(COAST_NO_WHEELBASE, COAST_FULL_WHEELBASE, wheelbase);
        coastFront = Math.sqrt(1 - Math.min(takesMax, COAST_TAKES_SIDE * (holdF / limitF) ** 2));
        coastRear = Math.sqrt(1 - Math.min(takesMax, COAST_TAKES_SIDE * (holdR / limitR) ** 2));
        aFwd = -Math.sign(vFwd) * (holdF + holdR);
      }
    }

    // === Wheel loads, differential and grip budget: how much of the engine's pull reaches the ground ===
    // Held on the brakes with the gas down: the rear wheels spin, the fronts keep the car in place
    const burnout = bothPedals && pull > 0 && driftSpec.drivetrain !== 'FWD' && speedMag < BURNOUT_SPEED ? 0.8 * Math.min(input.throttle, input.brakeRev) : 0;
    const tires = stepTires(
      ds, driftSpec, sc.wheelLong, pull, input.handbrake > 0, pull > 0 && input.clutchKick ? kickFade : burnout, vFwd, omega,
      slipFront, slipRear, wheelbase, halfTrack, carSpec.height, subDt
    );
    if (pull > 0) aFwd = tires.thrust;
    const brakeUnderGas = bothPedals && !isBraking;
    if (brakeUnderGas) isBraking = Math.abs(vFwd) > 0.25;

    // Surface rolling resistance (soft grass / gravel bog the car down) + left/right drag imbalance
    const rollRes = surfaceDrag(sc, vFwd, isBraking, driftSpec.brakeDecel, halfTrack) + (driftSpec.toeDrag ?? 0);
    if (Math.abs(vFwd) > 0.05) {
      aFwd -= Math.sign(vFwd) * Math.min(rollRes, Math.abs(vFwd) / subDt);
    }
    // Handbrake longitudinal drag: locks rear wheels (slows moderately at speed, stops cleanly when slow)
    let parkingHandbrakeStop = false;
    if (input.handbrake) {
      if (speedMag < 1.2 && !throttle) {
        parkingHandbrakeStop = true;
      } else {
        // Locked rear wheels slow the car only as much as the ground lets them
        const hbDrag = (throttle ? 2.2 : 5.2) * (1 + 0.4 * (driftSpec.handbrake ?? 0)) * Math.min(1, sc.rearLong);
        aFwd -= Math.sign(vFwd || 1) * hbDrag;
      }
    }

    // Tire scrub drag during heavy sideways drift (especially when off throttle)
    if (Math.abs(vLat) > 0.6) {
      const scrubFactor = throttle ? 0.14 : 0.34;
      aFwd -= Math.sign(vFwd || 1) * Math.min(3.0, Math.abs(vLat) * scrubFactor);
    }

    if (brakeUnderGas) {
      // Works like friction: slows the car whichever way it rolls and then holds it, never pushes it back
      const grab = driftSpec.brakeDecel * pedalGrip * input.brakeRev;
      aFwd -= clamp(vFwd / subDt + aFwd, -grab, grab);
    }

    // === 2. LATERAL & YAW DYNAMICS (Hybrid Low-Speed Ackermann + Energy-Exact 2D Slip-Angle Drift) ===
    const g = 9.81;

    // Dynamic blend: 0 at < 0.8 m/s (crisp parking), 1 at > 2.4 m/s (full drift physics)
    const dynamicBlend =
      vFwd >= -0.05 ? clamp((speedMag - 0.8) / 1.6, 0, 1) : 0;

    // Low-speed / reverse kinematic Ackermann yaw rate
    const kinematicOmega =
      Math.abs(vFwd) > 0.01 ? (vFwd / wheelbase) * Math.tan(ds.steer) * lowSpeedSteerShare(driftSpec, ds.steer) : 0;

    let nextVx = ds.vx;
    let nextVz = ds.vz;
    let aLat = 0;

    if (parkingHandbrakeStop) {
      const damp = Math.max(0, 1 - 15 * subDt);
      nextVx *= damp;
      nextVz *= damp;
      omega *= damp;
      if (Math.hypot(nextVx, nextVz) < 0.04) {
        nextVx = 0;
        nextVz = 0;
        omega = 0;
      }
    } else if (dynamicBlend < 0.01) {
      // Pure crisp parking & reversing mode
      let newVFwd = vFwd + aFwd * subDt;
      if (!input.throttle && !input.brakeRev && Math.abs(newVFwd) < 0.04) {
        newVFwd = 0;
      }
      newVFwd = clamp(newVFwd, -maxRev, maxFwd);
      const newVLat = vLat * Math.max(0, 1 - 18 * subDt);
      if (speedMag > maxRev + 0.5) {
        // Spun round at speed: slide to a crawl instead of snapping to the reverse-gear limit
        const target = clamp(kinematicOmega, -14 / speedMag, 14 / speedMag);
        omega += (target - omega) * Math.min(1, 8 * subDt);
      } else {
        omega = kinematicOmega;
      }
      const dVx = newVFwd * fx + newVLat * lx - ds.vx;
      const dVz = newVFwd * fz + newVLat * lz - ds.vz;
      const dV = Math.hypot(dVx, dVz);
      const ease = dV > EASE_DECEL * subDt ? (EASE_DECEL * subDt) / dV : 1;
      nextVx = ds.vx + dVx * ease;
      nextVz = ds.vz + dVz * ease;
    } else {
      // Full 2D Bicycle Slip-Angle Physics with exact world-frame velocity integration!
      let rearGripMult = driftSpec.rearGrip * sc.rearLat * downforceGrip(downRear, vFwd);
      let frontGripMult = driftSpec.frontGrip * sc.frontLat * downforceGrip(downFront, vFwd);
      // Load transfer, traction already used and wheelspin (tireModel.ts)
      rearGripMult *= tires.rearLat * coastRear;
      frontGripMult *= tires.frontLat * coastFront;
      // The axle that carries more weight pushes harder
      if (driftSpec.frontWeight) {
        rearGripMult *= (1 - frontWeight) / (1 - FRONT_WEIGHT);
        frontGripMult *= frontWeight / FRONT_WEIGHT;
      }
      if (isBraking && input.brakeRev) {
        const pedal = input.brakeRev * input.brakeRev;
        frontGripMult *= Math.sqrt(1 - BRAKE_TAKES_FRONT * pedal) * (1 - (driftSpec.brakeLossFront ?? 0) * input.brakeRev);
        rearGripMult *= Math.sqrt(1 - BRAKE_TAKES_REAR * pedal) * (1 - (driftSpec.brakeLossRear ?? 0) * input.brakeRev);
      }
      if (input.handbrake) rearGripMult *= 0.2 * (1 - 0.9 * (driftSpec.handbrake ?? 0)); // Rear locks & steps out immediately on Space!

      // Smooth Pacejka-like saturating lateral tire forces (m/s^2 per unit mass)
      const peakFrontLat = frontGripMult * g * 1.18;
      const peakRearLat = rearGripMult * g * 1.18;

      const assistGrip = 1 + ASSIST_GRIP * assist * useFront * useFront;
      const rearDrop = input.handbrake ? 0 : BREAK_REAR * (1 - tires.rearSpin);
      const fyFront = peakFrontLat * assistGrip * useFront * breakaway(driftSpec.frontStiffness * sc.frontStiff * slipFront, BREAK_FRONT);
      const fyRear = peakRearLat * assistGrip * useRear * breakaway(driftSpec.rearStiffness * sc.rearStiff * slipRear, rearDrop);

      // Total lateral acceleration from tires
      aLat = (fyFront + fyRear) * 0.5;

      // Angular acceleration from front & rear lateral tire moments
      const invInertia = 1 / (lf * lr * driftSpec.inertiaFactor * 1.38);
      let yawAccel = (lf * fyFront - lr * fyRear) * 0.58 * invInertia;

      yawAccel += tires.scrubYaw * 0.58 * invInertia;
      // Uneven surface under left vs right wheels pulls the nose toward the draggier side
      yawAccel += SURF_PULL.yaw * invInertia * 1.6;
      // Rough ground (ruts, paving) nudges the heading randomly at speed
      if (sc.roughness > 0.01) {
        yawAccel += (Math.random() - 0.5) * 2.4 * sc.roughness * Math.min(1, speedMag / 8);
      }

      // Handbrake / Clutch-kick yaw flick when actively steering at speed
      if (
        (input.handbrake || (input.clutchKick && throttle && driftSpec.drivetrain !== 'FWD')) &&
        Math.abs(steerInput) > 0 &&
        speedMag > 2.2
      ) {
        const kickStrength = input.handbrake ? 5.2 * (1 + 0.5 * (driftSpec.handbrake ?? 0)) : 3.6 * diffLock;
        yawAccel += steerInput * kickStrength;
      }

      // RWD / AWD Donut capability at low-medium speed when steering into the turn + throttle
      if (
        driftSpec.drivetrain !== 'FWD' &&
        throttle &&
        Math.abs(steerInput) > 0 &&
        speedMag > 1.2 &&
        speedMag < 7.5
      ) {
        const donutBoost = (input.clutchKick ? 4.2 : 1.75) * diffLock * tires.rearSpin;
        yawAccel += steerInput * donutBoost;
      }

      // Active counter-steer recovery authority (pressing A/D into the slide straightens or transitions crisply!)
      const isActivelyCounterSteering =
        Math.abs(vLat) > 1.0 && steerInput !== 0 && Math.sign(steerInput) === Math.sign(vLat);
      if (isActivelyCounterSteering) {
        // Strong front bite torque in the counter-steer direction to catch/exit any drift cleanly
        yawAccel += steerInput * 3.8;
      }

      // Spin-out grace / angular damping so keyboard drifts hold sweet 25°-52° angles cleanly
      const currentSlipAbs = Math.abs(Math.atan2(vLat, Math.max(Math.abs(vFwd), 0.5)));
      // Both rear wheels spinning: the tail swings freely, which is what keeps a slide going
      const yawDamping = currentSlipAbs > 0.85 ? 5.0 : 1.85 * (1 - 0.4 * diffLock * tires.rearSpin);
      yawAccel -= omega * yawDamping;
      if (diffLock > 0 && !input.handbrake && currentSlipAbs > SLIDE_CATCH_FROM) {
        yawAccel += SLIDE_CATCH * diffLock * Math.min(currentSlipAbs - SLIDE_CATCH_FROM, 0.5) * Math.sign(vLat);
      }

      // High speed: the tail follows the nose like a dart, otherwise these oversteer-happy tyres
      // spin the car on any key tap. The handbrake still breaks it loose.
      const stab = (1 - calm) * (input.handbrake ? 0.25 : 1);
      if (stab > 0) {
        yawAccel += stab * (HIGH_SPEED_ALIGN * clamp(velSlip(vLat, vFwd), -0.35, 0.35) - 2 * omega);
      }

      // Power slide: give back part of the speed the sideways tyres take. Along the direction of travel,
      // so neither the line nor the angle of the drift changes
      let slideKeep = 0;
      if (pull > 0 && !input.handbrake && !insideHall && driftSpec.drivetrain !== 'FWD') {
        const gate =
          smoothstep(SLIDE_FROM, SLIDE_FULL, Math.abs(slipRear)) *
          (1 - smoothstep(SLIDE_WIDE, SLIDE_TOO_WIDE, currentSlipAbs)) *
          (1 - SLIDE_LOOSE_LOSS * sc.loose) *
          (1 - input.brakeRev);
        if (gate > 0) {
          const along = (aFwd * vFwd + aLat * vLat) / speedMag - driftSpec.aeroDrag * speedMag * speedMag;
          const wanted = SLIDE_GAIN * pull - SLIDE_ROUGH_LOSS * sc.roughness;
          const budget = SLIDE_BUDGET * pull * (SLIDE_OPEN_DIFF + (1 - SLIDE_OPEN_DIFF) * diffLock);
          slideKeep = (gate * clamp(wanted - along, 0, budget)) / speedMag;
        }
      }

      // Integrate world-frame velocity directly (exact Coriolis energy conservation!)
      const dynVx = ds.vx + (aFwd * fx + aLat * lx + slideKeep * ds.vx) * subDt;
      const dynVz = ds.vz + (aFwd * fz + aLat * lz + slideKeep * ds.vz) * subDt;
      const dynOmega = clamp(omega + yawAccel * subDt, -3.8, 3.8);

      // Blend smoothly from low-speed kinematic to high-speed dynamic
      if (dynamicBlend < 0.999) {
        const kinVFwd = clamp(vFwd + aFwd * subDt, -maxRev, maxFwd);
        const kinVLat = vLat * Math.max(0, 1 - 14 * subDt);
        const kinVx = kinVFwd * fx + kinVLat * lx;
        const kinVz = kinVFwd * fz + kinVLat * lz;
        nextVx = dynVx * dynamicBlend + kinVx * (1 - dynamicBlend);
        nextVz = dynVz * dynamicBlend + kinVz * (1 - dynamicBlend);
        omega = dynOmega * dynamicBlend + kinematicOmega * (1 - dynamicBlend);
      } else {
        nextVx = dynVx;
        nextVz = dynVz;
        omega = dynOmega;
      }

      // Hall speed limit; a car that rushes in faster is eased down to it
      if (insideHall) {
        const limit = maxFwd * (input.clutchKick ? 1.08 : 1.0);
        const capSpeed = Math.max(limit, speedMag - EASE_DECEL * subDt);
        const nextMag = Math.hypot(nextVx, nextVz);
        if (nextMag > capSpeed) {
          const s = capSpeed / nextMag;
          nextVx *= s;
          nextVz *= s;
        }
      }
    }

    // Wheels in the air push nothing: the car flies on as it left the road
    if (ds.airborne) {
      aFwd = aLat = 0;
      nextVx = ds.vx;
      nextVz = ds.vz;
      omega = ds.yawRate;
    }

    settleLoads(ds, driftSpec, aFwd, aLat, subDt);

    // Air drag along the direction of travel: the only thing that bounds the speed outside
    const sideways = speedMag > 1 ? Math.min(1, (vLat / speedMag) ** 2) : 0;
    const drag = driftSpec.aeroDrag * (1 - DRAFT_DRAG * ds.draft) * (1 + SIDE_DRAG * sideways);
    const air = Math.max(0, 1 - drag * speedMag * subDt);
    nextVx *= air;
    nextVz *= air;

    const backing = !isBraking && vFwd <= 0.25 && (drive.manual ? drive.gear === -1 && input.throttle > 0 : !drive.dead && !throttle && input.brakeRev > 0);
    const power = input.handbrake || input.brakeRev * input.throttle > 0 ? 0 : pull > 0 ? 1 : backing ? -1 : 0;
    struck = moveAndCollide(ds, nextVx, nextVz, omega, power, speedMag, carSpec, subDt, hooks, struck);
  }

  const finalSpeed = settleTelemetry(ds);

  // Per-wheel slip (0..1) for tire smoke, skid marks & sound
  const braking = ds.vFwd > 0.25 ? input.brakeRev : 0;
  updateWheelSlip(ds, driftSpec, input.handbrake > 0, braking, finalSpeed, wheelbase, halfTrack);

  scoreDrift(ds, finalSpeed, lr, dt);

  // Rough ground (paving, grass ruts) rattles the body: a small disturbance of the sprung
  // state, which stepCarSuspension then lets the springs absorb
  applySurfaceBodyShake(ds, sc.roughness, finalSpeed, driftSpec.scrapeClearance);
}

/**
 * Step the sprung body (heave / pitch / roll spring-dampers + road shape) of the
 * locally driven car. Driven by the car's *measured* accelerations, so braking,
 * throttle, cornering, drifts and wall / car impacts all load the springs.
 */
export function stepCarSuspension(
  ds: DriftCarState,
  carSpec: CatalogItem,
  driftSpec: CarDriftSpec,
  dt: number
): void {
  // World-frame acceleration projected onto the car's axes: includes centripetal,
  // slip-angle changes and impacts consistently (no rotating-frame artefacts)
  let aLong = 0;
  let aLat = 0;
  if (dt > 0) {
    const ax = (ds.vx - ds.suspPrevVx) / dt;
    const az = (ds.vz - ds.suspPrevVz) / dt;
    const sinR = Math.sin(ds.rotY);
    const cosR = Math.cos(ds.rotY);
    aLong = ax * sinR + az * cosR;
    aLat = ax * cosR - az * sinR; // + toward the car's left (+X local)
  }
  ds.suspPrevVx = ds.vx;
  ds.suspPrevVz = ds.vz;
  // `colliding` marks wall / car hits: only those velocity jumps become an impact impulse
  stepSuspension(
    ds,
    driftSpec,
    ds.x,
    ds.z,
    ds.rotY,
    carSpec.length,
    carSpec.width,
    aLong,
    aLat,
    dt,
    ds.colliding
  );
}

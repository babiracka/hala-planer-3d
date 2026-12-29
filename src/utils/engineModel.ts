import { packTable, type PackEngine } from '../data/packCar';
import type { ObjectKind, SceneObject } from '../types';
import { applyTuningToDriftSpec, CarTuning } from './carTuning';
import { fittedRevLimit, GEARBOX_OPTIONS, gearShortening } from './carSetup';
import { CAR_DRIFT_SPECS, driveBalance, topSpeedOutside } from './driftPhysics';
import { EngineSwapId, fittedEngine } from './engineSwaps';
import { fittedIntake, INTAKE, IntakeId, intakePull, isTurbocharged, takesBlowOff } from './intakes';

/**
 * Engine RPM / gearbox model for car sounds (pure logic, no Web Audio).
 *
 * Single source of truth for gear and revs. The driving loop steps one `EngineState` per frame
 * (localDrivetrain.ts) and the physics, the rev counter, the HUD, the sound and the network packet
 * all read it. Models: gear ratios from a short 1st up to each car's natural top speed, an automatic
 * and a manual shifter with a torque cut, a slipping clutch at launch, wheelspin flare, a bouncing
 * rev limiter, idle hunting, and start / stall sequences.
 */

export type EngineLayout = 'inline4' | 'inline6' | 'boxer4' | 'boxer6' | 'v6' | 'v8' | 'twoStrokeTwin' | 'rotary';
export type GearboxKind = 'manual' | 'cvt';

export interface EngineSpec {
  /** Short label for debugging */
  name: string;
  layout: EngineLayout;
  cylinders: number;
  /** 4-stroke fires every other revolution, 2-stroke every revolution (so does each rotor of a Wankel) */
  strokes: 2 | 4;
  idleRpm: number;
  redlineRpm: number;
  /** Fuel cut */
  limiterRpm: number;
  gears: number;
  gearbox: GearboxKind;
  /** Free-rev climb rate at full throttle (rpm/s), light flywheels rev faster */
  revRate: number;
  /** Share of the rev range below which the engine lugs (diesels and big V8s pull from low revs) */
  lugBelow: number;
  /** Full-throttle upshift point of the automatic (share of redline) */
  shiftAt: number;
  /** Length of the torque gap in a gear change (1 = ordinary gearbox) */
  shiftTime: number;
  /** Workshop gearbox: every gear change takes this share of the time (missing = 1) */
  shiftScale?: number;
  /** Rev limit moved in the workshop (rpm), and the revs past which the engine runs out of breath */
  revShift?: number;
  breathRpm?: number;
  /** Turbo pressure compared with the map (bar): more takes longer to build up */
  boostBar?: number;
  /** Starter cranking time before the engine catches (s) */
  crankTime: number;
  // ---- sound character ----
  /** Overall loudness */
  volume: number;
  /** 0..1 waveshaper drive on load ("chrapliwość") */
  rasp: number;
  /** Lowpass cutoff in multiples of the firing frequency */
  brightness: number;
  /** Firing irregularity 0..1: energy in non-firing orders (lumpy / gruff) */
  uneven: number;
  /** Exhaust / body resonance (Hz): stays put while the revs sweep through it, which gives each car its voice */
  bodyHz: number;
  /** Harmonic roll-off exponent (low = buzzy, high = smooth / round) */
  rolloff: number;
  /** Half-order amplitude wobble depth (boxer unequal-length headers, two-stroke ring-ding) */
  burble: number;
  /** Intake / exhaust noise amount */
  breath: number;
  /** Exhaust pops when lifting off at high rpm (0..1) */
  popChance: number;
  /** Turbo size 0..1 (0 = none): rush of air, spool and what it vents on lift-off */
  turbo: number;
  /** Belt-driven compressor whine 0..1 */
  blower: number;
  /** Rotrex whirr 0..1 */
  rotrex: number;
  /** Individual throttle bodies: induction roar 0..1 */
  itb: number;
  /** Intake from the workshop: shapes the pull over the revs */
  intake: IntakeId;
  /** Turbo vents through a valve ("tsuuu"); without one the air flutters back ("stututu") */
  blowOff: boolean;
  /** Switch to the wild cam profile (rpm, 0 = none): harder pull and a sharper howl above it */
  vtecRpm: number;
  /** Diesel combustion knock 0..1 (0 = petrol): loudest at idle and under load. No pops or blow-off either */
  clatter: number;
}

const BASE: Omit<EngineSpec, 'name'> = {
  layout: 'inline4',
  cylinders: 4,
  strokes: 4,
  idleRpm: 850,
  redlineRpm: 6500,
  limiterRpm: 6700,
  gears: 5,
  gearbox: 'manual',
  revRate: 7000,
  lugBelow: 0.48,
  shiftAt: 0.92,
  shiftTime: 1,
  crankTime: 0.75,
  volume: 0.8,
  rasp: 0.4,
  brightness: 4,
  uneven: 0.12,
  bodyHz: 230,
  rolloff: 0.9,
  burble: 0,
  breath: 0.35,
  popChance: 0.2,
  turbo: 0,
  blower: 0,
  rotrex: 0,
  itb: 0,
  intake: INTAKE.stock,
  blowOff: false,
  vtecRpm: 0,
  clatter: 0,
};

const BOGDAN_DIESEL: EngineSpec = {
  ...BASE,
  name: 'BMW N57S 3.0 R6 triturbo diesel',
  layout: 'inline6',
  cylinders: 6,
  bodyHz: 105,
  idleRpm: 680,
  redlineRpm: 4600,
  limiterRpm: 4800,
  gears: 8,
  revRate: 3800,
  lugBelow: 0.3,
  shiftAt: 0.84,
  shiftTime: 0.6,
  crankTime: 0.95,
  volume: 0.95,
  rasp: 0.3,
  brightness: 2.3,
  uneven: 0.14,
  rolloff: 1.35,
  breath: 0.2,
  popChance: 0,
  turbo: 0.35,
  clatter: 0.8,
};

/** Older and simpler than Bogdan's: 1990s swirl-chamber six, knocks louder, whistles less, five gears by hand */
const M51: EngineSpec = {
  ...BOGDAN_DIESEL,
  name: 'BMW M51 2.5 R6 diesel',
  bodyHz: 122,
  idleRpm: 780,
  redlineRpm: 4800,
  limiterRpm: 5000,
  gears: 5,
  revRate: 3300,
  shiftTime: 1.15,
  crankTime: 1.15,
  rasp: 0.4,
  brightness: 2.7,
  uneven: 0.2,
  rolloff: 1.2,
  breath: 0.3,
  turbo: 0.22,
  clatter: 1,
};

/** Twin-rotor Wankel with a turbo: buzzes instead of growling, revs like nothing else, brap-brap at idle */
const WANKEL: EngineSpec = {
  ...BASE,
  name: 'Mazda 13B-T',
  layout: 'rotary',
  cylinders: 2,
  strokes: 2,
  bodyHz: 320,
  idleRpm: 900,
  redlineRpm: 7600,
  limiterRpm: 7900,
  revRate: 11500,
  lugBelow: 0.54,
  shiftAt: 0.95,
  crankTime: 1,
  volume: 1,
  rasp: 0.85,
  brightness: 7,
  uneven: 0.24,
  rolloff: 0.52,
  burble: 0.08,
  breath: 0.6,
  popChance: 0.9,
  turbo: 0.75,
};

/** Engines of the pack's cars (src/data/packCars.ts); revs and gears come from the car */
const PACK_ENGINES: Record<PackEngine, Partial<EngineSpec>> = {
  // Small air-cooled twin of the sixties
  i2: { cylinders: 2, bodyHz: 260, idleRpm: 1000, volume: 0.6, rasp: 0.42, uneven: 0.3, brightness: 3.2, popChance: 0.05 },
  i3t: { cylinders: 3, bodyHz: 250, volume: 0.65, rasp: 0.35, uneven: 0.24, brightness: 3.4, turbo: 0.35 },
  i4: { bodyHz: 225, volume: 0.68, rasp: 0.28, brightness: 3.4, breath: 0.26, popChance: 0.05 },
  i4t: { bodyHz: 205, volume: 0.74, rasp: 0.34, brightness: 3.4, turbo: 0.45 },
  i4d: { bodyHz: 170, idleRpm: 800, revRate: 4600, lugBelow: 0.34, volume: 0.8, rasp: 0.32, brightness: 2.8, turbo: 0.5, clatter: 0.6, popChance: 0 },
  // Boxer with unequal headers: the rumble
  b4t: { layout: 'boxer4', bodyHz: 165, volume: 0.84, rasp: 0.42, brightness: 3.6, uneven: 0.3, burble: 0.3, turbo: 0.5, popChance: 0.35 },
  i6: { layout: 'inline6', cylinders: 6, bodyHz: 210, idleRpm: 700, volume: 0.84, rasp: 0.34, brightness: 4.6, uneven: 0.04, rolloff: 1, breath: 0.32, popChance: 0.2 },
  i6t: { layout: 'inline6', cylinders: 6, bodyHz: 180, idleRpm: 700, volume: 0.9, rasp: 0.38, brightness: 4.4, uneven: 0.04, rolloff: 1.02, turbo: 0.55, popChance: 0.4 },
  v6: { layout: 'v6', cylinders: 6, bodyHz: 190, idleRpm: 700, volume: 0.8, rasp: 0.32, brightness: 4, uneven: 0.07 },
  v6t: { layout: 'v6', cylinders: 6, bodyHz: 165, idleRpm: 700, volume: 0.88, rasp: 0.42, brightness: 4, uneven: 0.08, turbo: 0.55, popChance: 0.35 },
  v6d: { layout: 'v6', cylinders: 6, bodyHz: 150, idleRpm: 700, revRate: 4600, lugBelow: 0.32, volume: 0.85, rasp: 0.3, brightness: 2.8, turbo: 0.5, clatter: 0.45, popChance: 0 },
  v8: { layout: 'v8', cylinders: 8, bodyHz: 120, idleRpm: 700, revRate: 6500, lugBelow: 0.36, volume: 1, rasp: 0.45, uneven: 0.2, burble: 0.12, popChance: 0.3 },
  v8t: { layout: 'v8', cylinders: 8, bodyHz: 125, idleRpm: 700, revRate: 6800, lugBelow: 0.36, volume: 1, rasp: 0.5, uneven: 0.2, burble: 0.14, turbo: 0.6, popChance: 0.6 },
  v8d: { layout: 'v8', cylinders: 8, bodyHz: 115, idleRpm: 650, revRate: 4400, lugBelow: 0.3, volume: 0.9, rasp: 0.3, brightness: 2.8, turbo: 0.55, clatter: 0.45, popChance: 0 },
  // No ten cylinders here: an even, bright eight that revs comes closest
  v10: { layout: 'v8', cylinders: 8, bodyHz: 250, idleRpm: 900, revRate: 10500, volume: 1, rasp: 0.55, brightness: 5.4, uneven: 0.05, rolloff: 0.75, breath: 0.5, popChance: 0.5 },
  // Same with twelve: two smooth sixes
  v12: { layout: 'inline6', cylinders: 6, bodyHz: 270, idleRpm: 900, revRate: 9500, volume: 1, rasp: 0.5, brightness: 5.6, uneven: 0.03, rolloff: 0.78, breath: 0.45, popChance: 0.4 },
  b6: { layout: 'boxer6', cylinders: 6, bodyHz: 215, idleRpm: 850, revRate: 10000, volume: 0.98, rasp: 0.52, brightness: 5.2, breath: 0.5, popChance: 0.4 },
  b6t: { layout: 'boxer6', cylinders: 6, bodyHz: 200, idleRpm: 800, revRate: 9500, volume: 0.95, rasp: 0.48, brightness: 4.8, turbo: 0.5, popChance: 0.45 },
  // Two rotors: buzzes and spins up at once; without a turbo cleaner and a bit quieter
  r2: { layout: 'rotary', cylinders: 2, strokes: 2, bodyHz: 340, idleRpm: 850, revRate: 12000, lugBelow: 0.54, shiftAt: 0.95, crankTime: 1, volume: 0.88, rasp: 0.7, brightness: 6.6, uneven: 0.14, rolloff: 0.56, burble: 0.05, breath: 0.55, popChance: 0.5 },
  r2t: { layout: 'rotary', cylinders: 2, strokes: 2, bodyHz: 310, idleRpm: 900, revRate: 11500, lugBelow: 0.54, shiftAt: 0.95, crankTime: 1, volume: 1, rasp: 0.85, brightness: 7, uneven: 0.24, rolloff: 0.52, burble: 0.08, breath: 0.6, popChance: 0.9, turbo: 0.75 },
  // Electric: next to no sound, pulls from standstill, no gear changes
  ev: { gearbox: 'cvt', bodyHz: 420, idleRpm: 700, revRate: 9000, lugBelow: 0.05, volume: 0.14, rasp: 0, brightness: 2.2, uneven: 0, rolloff: 1.5, breath: 0.05, popChance: 0 },
};

/** Factory engines */
export const ENGINE_SPECS: Partial<Record<ObjectKind, EngineSpec>> = {
  // 1.8 BP-ZE: eager, bright, a bit of induction rasp, likes to pop on lift-off
  mazda_mx5_nb: {
    ...BASE,
    name: 'Mazda 1.8 BP I4',
    bodyHz: 265,
    idleRpm: 850,
    redlineRpm: 7000,
    limiterRpm: 7200,
    revRate: 9000,
    crankTime: 0.6,
    rasp: 0.55,
    brightness: 5,
    uneven: 0.1,
    breath: 0.45,
    popChance: 0.45,
  },
  // 1.6 B6ZE: smaller and buzzier than the later 1.8, always wants more revs
  mazda_mx5_na: {
    ...BASE,
    name: 'Mazda 1.6 B6ZE I4',
    bodyHz: 290,
    idleRpm: 850,
    redlineRpm: 7000,
    limiterRpm: 7200,
    revRate: 9600,
    crankTime: 0.55,
    volume: 0.88,
    rasp: 0.6,
    brightness: 5.4,
    uneven: 0.12,
    breath: 0.5,
    popChance: 0.5,
  },
  // 1.8 BP of the later NA, same as the bp18 swap
  mazda_mx5_na_stock: { ...BASE, name: 'Mazda 1.8 BP NA I4', idleRpm: 880, redlineRpm: 7200, limiterRpm: 7400, revRate: 9400, crankTime: 0.58, rasp: 0.62, brightness: 5.4, uneven: 0.12, breath: 0.5, popChance: 0.55 },
  // M54 inline six: silky 3rd-order wail, deeper and smoother
  bmw_e46_coupe: {
    ...BASE,
    name: 'BMW M54 I6',
    bodyHz: 185,
    layout: 'inline6',
    cylinders: 6,
    idleRpm: 700,
    redlineRpm: 6500,
    limiterRpm: 6750,
    revRate: 7000,
    crankTime: 0.8,
    volume: 0.9,
    rasp: 0.35,
    brightness: 4.5,
    uneven: 0.04,
    rolloff: 1.05,
    breath: 0.3,
    popChance: 0.3,
  },
  // N42 1.8 four in the compact: plainer, slightly thrashier than the six
  bmw_e46_compact: {
    ...BASE,
    name: 'BMW N42 I4',
    bodyHz: 225,
    idleRpm: 750,
    redlineRpm: 6500,
    limiterRpm: 6700,
    revRate: 7500,
    rasp: 0.45,
    brightness: 4,
    uneven: 0.12,
    rolloff: 0.95,
    popChance: 0.25,
  },
  // EJ boxer with unequal-length headers: the lumpy "boxer rumble"
  subaru_forester_mk2: {
    ...BASE,
    name: 'Subaru EJ20 boxer',
    bodyHz: 140,
    layout: 'boxer4',
    idleRpm: 750,
    redlineRpm: 6200,
    limiterRpm: 6400,
    revRate: 6500,
    crankTime: 0.85,
    volume: 0.95,
    rasp: 0.5,
    brightness: 3.4,
    uneven: 0.45,
    rolloff: 1.0,
    burble: 0.38,
    breath: 0.35,
    popChance: 0.25,
  },
  // Go-karts: a one-cylinder four-stroke with a centrifugal clutch, and a screaming 125 with six gears
  gokart_rental: {
    ...BASE, name: 'Kart 270 4T', cylinders: 1, bodyHz: 260, idleRpm: 1500, redlineRpm: 5200, limiterRpm: 5400, gearbox: 'cvt',
    revRate: 7000, crankTime: 0.5, volume: 0.7, rasp: 0.5, brightness: 5.5, uneven: 0.1, rolloff: 0.8, breath: 0.3, popChance: 0.05,
  },
  gokart_racing: {
    ...BASE, name: 'Kart KZ 125 2T', layout: 'twoStrokeTwin', cylinders: 1, strokes: 2, bodyHz: 480, idleRpm: 2600, redlineRpm: 13500,
    limiterRpm: 14000, gears: 6, revRate: 24000, shiftTime: 0.35, crankTime: 0.45, volume: 0.9, rasp: 0.7, brightness: 5, uneven: 0.05,
    rolloff: 0.72, breath: 0.2, popChance: 0.1,
  },
  // Cooper 1.6 (Tritec W10): small, eager and a little nasal
  mini_cooper_2000: {
    ...BASE,
    name: 'Mini W10 1.6 I4',
    bodyHz: 300,
    idleRpm: 800,
    redlineRpm: 6500,
    limiterRpm: 6750,
    revRate: 7800,
    crankTime: 0.65,
    volume: 0.8,
    rasp: 0.5,
    brightness: 4.6,
    uneven: 0.14,
    rolloff: 0.85,
    breath: 0.45,
    popChance: 0.35,
  },
  // 1.4 with a CVT: muted, droning, rpm parks at one pitch while the car gathers speed
  nissan_cube: {
    ...BASE,
    name: 'Nissan CR14 + CVT',
    bodyHz: 200,
    idleRpm: 700,
    redlineRpm: 6000,
    limiterRpm: 6200,
    gearbox: 'cvt',
    revRate: 5000,
    volume: 0.6,
    rasp: 0.2,
    brightness: 2.8,
    uneven: 0.06,
    rolloff: 1.2,
    breath: 0.2,
    popChance: 0,
  },
  // 530d Touring towing rig ("Bogdan"): slow-revving diesel six behind an 8-speed automatic
  bmw_f11_laweta: BOGDAN_DIESEL,
  range_rover_p38: M51,
  mazda_rx7_fc: WANKEL,
  // Twin-cam V6 with a small turbo on each bank: deep, smooth, a bit nasal when it pulls
  nissan_300zx: { ...BASE, name: 'Nissan VG30DETT', layout: 'v6', cylinders: 6, bodyHz: 155, idleRpm: 750, redlineRpm: 7000, limiterRpm: 7200, revRate: 7800, lugBelow: 0.42, crankTime: 0.8, volume: 0.95, rasp: 0.46, brightness: 3.8, uneven: 0.1, rolloff: 0.95, burble: 0.12, breath: 0.42, popChance: 0.45, turbo: 0.75 },
  // Old single-cam four: low, soft and unhurried
  mazda_929_hb: { ...BASE, name: 'Mazda FE 2.0i', bodyHz: 195, idleRpm: 800, redlineRpm: 6000, limiterRpm: 6250, revRate: 6200, volume: 0.76, rasp: 0.34, brightness: 3.2, uneven: 0.14, rolloff: 1.05, breath: 0.32, popChance: 0.15 },
  // Small 2.0 six: short stroke per cylinder, revs freely, creamy and quiet until the last thousand
  lexus_is200: {
    ...BASE,
    name: 'Toyota 1G-FE 2.0 I6',
    layout: 'inline6',
    cylinders: 6,
    bodyHz: 215,
    idleRpm: 700,
    redlineRpm: 6600,
    limiterRpm: 6800,
    gears: 6,
    revRate: 7400,
    crankTime: 0.75,
    volume: 0.8,
    rasp: 0.27,
    brightness: 4.8,
    uneven: 0.03,
    rolloff: 1.12,
    breath: 0.28,
    popChance: 0.2,
  },
  // C30A: titanium rods, revs to eight thousand. Smooth and polite, until the second cam profile comes in
  honda_nsx: {
    ...BASE,
    name: 'Honda C30A 3.0 V6 VTEC',
    layout: 'v6',
    cylinders: 6,
    bodyHz: 240,
    idleRpm: 800,
    redlineRpm: 8000,
    limiterRpm: 8300,
    revRate: 10200,
    lugBelow: 0.4,
    crankTime: 0.7,
    volume: 0.95,
    rasp: 0.46,
    brightness: 5,
    uneven: 0.07,
    rolloff: 0.78,
    burble: 0.06,
    breath: 0.5,
    popChance: 0.3,
    vtecRpm: 5800,
  },
  ...packTable((c): EngineSpec => ({
    ...BASE, ...PACK_ENGINES[c.engine], name: c.name, gears: c.gears, limiterRpm: c.rpm, redlineRpm: c.rpm - 200,
  })),
  // P601 two-stroke twin: fires every revolution, ring-ding buzz, blue smoke not included
  trabant: {
    ...BASE,
    name: 'Trabant P601 2T',
    bodyHz: 380,
    layout: 'twoStrokeTwin',
    cylinders: 2,
    strokes: 2,
    idleRpm: 950,
    redlineRpm: 4500,
    limiterRpm: 4800,
    gears: 4,
    revRate: 6000,
    crankTime: 1.1,
    volume: 0.85,
    rasp: 0.75,
    brightness: 6,
    uneven: 0.3,
    rolloff: 0.6,
    burble: 0.25,
    breath: 0.6,
    popChance: 0.15,
  },
};

const M54: EngineSpec = {
  ...BASE,
  name: 'BMW M54 I6',
  layout: 'inline6',
  cylinders: 6,
  bodyHz: 185,
  idleRpm: 700,
  redlineRpm: 6500,
  limiterRpm: 6750,
  crankTime: 0.8,
  volume: 0.9,
  rasp: 0.35,
  brightness: 4.5,
  uneven: 0.04,
  rolloff: 1.05,
  breath: 0.3,
  popChance: 0.3,
};

/** Cross-plane V8: the burble comes from the uneven firing of each bank */
const V8: EngineSpec = {
  ...BASE,
  name: 'V8',
  layout: 'v8',
  cylinders: 8,
  bodyHz: 120,
  idleRpm: 700,
  redlineRpm: 6200,
  limiterRpm: 6400,
  revRate: 6500,
  lugBelow: 0.36,
  crankTime: 0.8,
  volume: 1.25,
  rasp: 0.5,
  brightness: 3.2,
  uneven: 0.2,
  rolloff: 1.05,
  burble: 0.3,
  breath: 0.35,
  popChance: 0.4,
};

/** Bigger engines from the workshop (names, power and prices: engineSwaps.ts) */
const SWAP_SPECS: Record<EngineSwapId, EngineSpec> = {
  bp18: { ...BASE, name: 'Mazda 1.8 BP NA I4', idleRpm: 880, redlineRpm: 7200, limiterRpm: 7400, revRate: 9400, crankTime: 0.58, rasp: 0.62, brightness: 5.4, uneven: 0.12, breath: 0.5, popChance: 0.55 },
  bp18t: { ...BASE, name: 'Mazda 1.8 BP turbo I4', bodyHz: 235, idleRpm: 880, redlineRpm: 7000, limiterRpm: 7200, revRate: 8600, crankTime: 0.62, volume: 1, rasp: 0.6, brightness: 4.4, uneven: 0.14, breath: 0.48, popChance: 0.6, turbo: 0.85 },
  mzr25: { ...BASE, name: 'Mazda MZR 2.5 I4', bodyHz: 215, idleRpm: 800, redlineRpm: 6800, limiterRpm: 7000, revRate: 7800, volume: 0.88, rasp: 0.5, brightness: 4.3, breath: 0.42, popChance: 0.4 },
  ls1: { ...V8, name: 'Chevrolet LS1 5.7 V8' },
  m54b25: { ...M54, name: 'BMW M54B25 I6', bodyHz: 195 },
  m54b30: { ...M54, name: 'BMW M54B30 I6', bodyHz: 165, volume: 0.95, rasp: 0.42 },
  m62b44: { ...V8, name: 'BMW M62 4.4 V8', bodyHz: 135, redlineRpm: 6100, limiterRpm: 6300, volume: 1.1, rasp: 0.35, brightness: 3.5, burble: 0.2, popChance: 0.25 },
  ej25t: { ...BASE, name: 'Subaru EJ25 turbo boxer', layout: 'boxer4', bodyHz: 125, idleRpm: 780, redlineRpm: 6500, limiterRpm: 6700, revRate: 7000, crankTime: 0.85, volume: 1, rasp: 0.6, brightness: 3.3, uneven: 0.5, rolloff: 1, burble: 0.42, breath: 0.42, popChance: 0.4, turbo: 0.8 },
  ez30: { ...BASE, name: 'Subaru EZ30 boxer six', layout: 'boxer6', cylinders: 6, bodyHz: 160, idleRpm: 700, redlineRpm: 6800, limiterRpm: 7000, revRate: 7500, volume: 0.92, rasp: 0.4, brightness: 4, uneven: 0.12, rolloff: 1.05, burble: 0.14, breath: 0.35 },
  w11: { ...BASE, name: 'Mini W11 1.6 supercharged', bodyHz: 280, idleRpm: 800, redlineRpm: 6950, limiterRpm: 7150, revRate: 8200, volume: 0.88, rasp: 0.58, brightness: 4.6, uneven: 0.14, rolloff: 0.85, breath: 0.5, popChance: 0.55, blower: 0.8 },
  b48: { ...BASE, name: 'Mini B48 2.0 turbo', bodyHz: 210, idleRpm: 780, redlineRpm: 6500, limiterRpm: 6700, revRate: 7500, lugBelow: 0.38, volume: 0.92, rasp: 0.5, brightness: 3.8, breath: 0.42, popChance: 0.6, turbo: 0.8 },
  mr18: { ...BASE, name: 'Nissan MR18 + CVT', gearbox: 'cvt', bodyHz: 180, idleRpm: 700, redlineRpm: 6200, limiterRpm: 6400, revRate: 5600, volume: 0.68, rasp: 0.26, brightness: 3, uneven: 0.07, rolloff: 1.15, breath: 0.24, popChance: 0 },
  sr20det: { ...BASE, name: 'Nissan SR20DET', bodyHz: 220, idleRpm: 850, redlineRpm: 7000, limiterRpm: 7200, revRate: 8200, volume: 0.92, rasp: 0.6, brightness: 4.2, uneven: 0.16, breath: 0.48, popChance: 0.5, turbo: 0.9 },
  n57top: { ...BOGDAN_DIESEL, name: 'BMW N57S 3.0 R6 triturbo diesel, większe turbo', redlineRpm: 4800, limiterRpm: 5000, revRate: 4300, volume: 1, rasp: 0.38, turbo: 0.6 },
  n63: { ...V8, name: 'BMW N63 4.4 V8 turbo', bodyHz: 130, redlineRpm: 6000, limiterRpm: 6200, gears: 8, shiftTime: 0.6, volume: 1.15, rasp: 0.42, burble: 0.24, turbo: 0.6 },
  rover40: { ...V8, name: 'Rover 4.0 V8', bodyHz: 125, idleRpm: 720, redlineRpm: 5300, limiterRpm: 5500, revRate: 5600, volume: 1.1, rasp: 0.4, brightness: 3, burble: 0.34, popChance: 0.25 },
  rover46: { ...V8, name: 'Rover 4.6 V8', bodyHz: 112, idleRpm: 680, redlineRpm: 5300, limiterRpm: 5500, revRate: 5900, volume: 1.2, rasp: 0.46, brightness: 3, burble: 0.38, popChance: 0.3 },
  '13brew': { ...WANKEL, name: 'Mazda 13B-REW', bodyHz: 295, redlineRpm: 8000, limiterRpm: 8300, volume: 1.05, turbo: 1 },
  // Straight six of the GT-R: individual throttles, a hard howl up to eight thousand
  rb26dett: { ...M54, name: 'Nissan RB26DETT', bodyHz: 190, idleRpm: 950, redlineRpm: 8000, limiterRpm: 8200, revRate: 9200, volume: 1.05, rasp: 0.62, brightness: 5.4, uneven: 0.12, rolloff: 0.75, breath: 0.5, popChance: 0.6, turbo: 1 },
  '13bt': WANKEL,
  f2t: { ...BASE, name: 'Mazda F2T 2.2 turbo', bodyHz: 175, idleRpm: 800, redlineRpm: 6000, limiterRpm: 6200, revRate: 6800, lugBelow: 0.4, volume: 0.9, rasp: 0.5, brightness: 3.4, uneven: 0.16, breath: 0.42, popChance: 0.4, turbo: 0.85 },
  jz2ge: { ...M54, name: 'Toyota 2JZ-GE 3.0 I6', bodyHz: 160, redlineRpm: 6500, limiterRpm: 6700, gears: 5, volume: 0.95, rasp: 0.4 },
  // Iron-block twin turbo: deep six, loud whistle, blow-off on every lift
  jz2gte: { ...M54, name: 'Toyota 2JZ-GTE 3.0 I6 biturbo', bodyHz: 142, redlineRpm: 6800, limiterRpm: 7000, gears: 6, revRate: 7600, volume: 1.08, rasp: 0.55, brightness: 4, breath: 0.42, popChance: 0.6, turbo: 0.95 },
  // 3.7 from the Acura TL, a common swap: more of everything low down, less of a scream
  j37: { ...BASE, name: 'Honda J37 3.7 V6', layout: 'v6', cylinders: 6, bodyHz: 175, idleRpm: 720, redlineRpm: 6900, limiterRpm: 7100, gears: 6, revRate: 8200, lugBelow: 0.36, volume: 1.02, rasp: 0.5, brightness: 4.2, uneven: 0.08, rolloff: 0.88, burble: 0.1, breath: 0.42, popChance: 0.4, vtecRpm: 4900 },
  k24t: { ...BASE, name: 'Honda K24 2.4 turbo', bodyHz: 225, idleRpm: 880, redlineRpm: 7800, limiterRpm: 8000, gears: 6, revRate: 9200, lugBelow: 0.44, volume: 1.02, rasp: 0.64, brightness: 4.6, uneven: 0.12, breath: 0.5, popChance: 0.6, turbo: 0.95, vtecRpm: 5600 },
  // Dry-sump 4.2 from the GranSport: revs high and fast, a hard metallic howl on top, crackles on lift-off
  f136: { ...V8, name: 'Maserati F136 4.2 V8', bodyHz: 250, idleRpm: 850, redlineRpm: 7300, limiterRpm: 7500, gears: 6, revRate: 9800, lugBelow: 0.45, shiftTime: 0.7, crankTime: 0.7, volume: 1.15, rasp: 0.72, brightness: 6.5, uneven: 0.07, rolloff: 0.62, burble: 0.07, breath: 0.45, popChance: 0.75 },
};

const FALLBACK_SPEC: EngineSpec = { ...BASE, name: 'Generic I4' };

/** Workshop tuning fields (CarTuning in utils/carTuning), read defensively. */
interface TuningLike {
  engineStage?: number;
  /** legacy name */
  stage?: number;
  engineSwap?: number;
  intake?: number;
  blowOff?: boolean;
  gearbox?: number;
  revLimit?: number;
  boost?: number;
  /** 0 stock, 1 sport, 2 straight pipe */
  exhaust?: string | number | boolean;
}

/**
 * Engine of a car, the place where workshop tuning plugs in: a swap replaces the whole engine,
 * stage raises revs & rasp, the intake brings its own sound and pull, a sport exhaust is louder,
 * lower and pops more. Returns a cached object per (kind, tuning) so callers can hold it.
 */
const paramsCache = new Map<string, EngineSpec>();
export function engineSoundParams(car: Pick<SceneObject, 'kind'> & { tuning?: unknown }): EngineSpec {
  const t = (car.tuning && typeof car.tuning === 'object' ? car.tuning : null) as TuningLike | null;
  const stock = ENGINE_SPECS[car.kind] ?? FALLBACK_SPEC;
  if (!t) return stock;
  const swapId = fittedEngine(car.kind, t.engineSwap)?.id;
  const base = swapId ? SWAP_SPECS[swapId] : stock;
  const rawStage = typeof t.engineStage === 'number' ? t.engineStage : t.stage;
  const stage = typeof rawStage === 'number' && Number.isFinite(rawStage) ? Math.max(0, Math.min(3, rawStage)) : 0;
  const intake = fittedIntake(car.kind, t.engineSwap, t.intake);
  const blowOff = t.blowOff === true && takesBlowOff(car.kind, t.engineSwap, t.intake);
  const sportExhaust = Boolean(t.exhaust) && t.exhaust !== 'stock' && t.exhaust !== 0;
  // Straight pipe: louder and pops even more than a sport exhaust
  const straightPipe = t.exhaust === 2 || t.exhaust === 'straight';
  const gearbox = GEARBOX_OPTIONS[t.gearbox ?? 0] ?? GEARBOX_OPTIONS[0];
  const revLimit = fittedRevLimit(t);
  const boostBar = isTurbocharged(car.kind, t.engineSwap, t.intake) ? t.boost ?? 0 : 0;
  if (stage === 0 && intake === INTAKE.stock && !blowOff && !sportExhaust && gearbox.shift === 1 && !boostBar) return base;
  const key = `${car.kind}|${swapId ?? ''}|${stage}|${intake}|${blowOff ? 1 : 0}|${sportExhaust ? 1 : 0}|${straightPipe ? 1 : 0}|${gearbox.shift}|${revLimit}|${boostBar}`;
  let spec = paramsCache.get(key);
  if (!spec) {
    const diesel = base.clatter > 0;
    // A diesel gains torque from a remap, hardly any revs
    const mapRevs = stage * (diesel ? 100 : 250);
    // A diesel has less room either way
    const revShift = revLimit * (diesel ? 0.5 : 1);
    const moreRevs = mapRevs + revShift;
    const itb = intake === INTAKE.itb;
    // Another charger replaces the factory one
    const keep = intake === INTAKE.stock ? 1 : 0;
    spec = {
      ...base,
      redlineRpm: base.redlineRpm + moreRevs,
      limiterRpm: base.limiterRpm + moreRevs,
      revShift,
      breathRpm: revShift > 0 ? base.limiterRpm + mapRevs : undefined,
      shiftScale: gearbox.shift,
      boostBar,
      // No long pipe between the throttle and the valves
      revRate: base.revRate * (1 + stage * 0.08) * (itb ? 1.18 : 1),
      rasp: Math.min(1, base.rasp + stage * 0.08 + (sportExhaust ? 0.15 : 0) + (itb ? 0.12 : 0)),
      volume: base.volume * (sportExhaust ? (straightPipe ? 1.5 : 1.3) : 1) * (1 + stage * 0.04),
      brightness: base.brightness * (sportExhaust ? 0.85 : 1), // louder and lower
      bodyHz: base.bodyHz * (sportExhaust ? 0.85 : 1),
      breath: base.breath + (sportExhaust ? 0.15 : 0),
      popChance: diesel ? 0 : Math.min(1, base.popChance + (sportExhaust ? (straightPipe ? 0.55 : 0.35) : 0) + stage * 0.05),
      turbo: intake === INTAKE.turbo ? 1 : base.turbo * keep,
      blower: intake === INTAKE.compressor ? 1 : base.blower * keep,
      rotrex: intake === INTAKE.rotrex ? 1 : 0,
      itb: itb ? 1 : 0,
      intake,
      blowOff,
    };
    paramsCache.set(key, spec);
  }
  return spec;
}

/** Road speed at redline in 1st gear (m/s, ~34 km/h): short enough that a yard lap uses several gears */
const FIRST_GEAR_SPEED = 9.4;
/** Road speed at redline in reverse (m/s) */
const REVERSE_GEAR_SPEED = 6;

/** Speed (m/s) at redline for each gear: even steps from 1st up to the car's (tuned) top speed */
export function gearTopSpeeds(kind: ObjectKind, spec: EngineSpec, out: number[], tuning?: CarTuning): number[] {
  const base = CAR_DRIFT_SPECS[kind];
  const drift = applyTuningToDriftSpec(base, kind, tuning);
  // Broken / zero-speed specs (Trabant) still get a sensible gearbox for when it is fixed
  const vTop = Math.max(topSpeedOutside(drift), 30) * 1.04;
  // A stronger engine or taller tyres stretch 1st gear just like the rest
  const first = FIRST_GEAR_SPEED * (spec.gears > 6 ? 0.85 : 1) * (base.maxSpeedOutside > 0 ? drift.maxSpeedOutside / base.maxSpeedOutside : 1);
  // More revs = every gear reaches further
  const revRange = spec.redlineRpm / (spec.redlineRpm - (spec.revShift ?? 0));
  out.length = spec.gears;
  for (let i = 0; i < spec.gears; i++) {
    // Slightly wider steps at the bottom, closer ones at the top
    out[i] = first * Math.pow(vTop / first, Math.pow(i / (spec.gears - 1), 0.94));
    if (tuning && spec.gearbox !== 'cvt') out[i] *= revRange / gearShortening(tuning, i);
    // Whatever the sliders say, the next gear is longer than the last one
    if (i > 0) out[i] = Math.max(out[i], out[i - 1] * 1.05);
  }
  return out;
}

/** Pull of each gear compared with the factory gearing: a shorter one multiplies the torque more */
export function gearPulls(spec: EngineSpec, out: number[], tuning?: CarTuning): number[] {
  out.length = spec.gears;
  for (let i = 0; i < spec.gears; i++) out[i] = spec.gearbox === 'cvt' ? 1 : Math.pow(gearShortening(tuning, i), 0.6);
  return out;
}

/** Top speed outside (m/s) with this gearing: where the pull runs out or the last gear hits the limiter */
export function gearedTopSpeed(kind: ObjectKind, tuning?: CarTuning): number {
  const drift = applyTuningToDriftSpec(CAR_DRIFT_SPECS[kind], kind, tuning);
  const spec = engineSoundParams({ kind, tuning });
  const natural = topSpeedOutside(drift);
  if (spec.gearbox === 'cvt' || natural === 0) return natural;
  const speeds = gearTopSpeeds(kind, spec, [], tuning);
  const pulls = gearPulls(spec, [], tuning);
  let best = 0;
  for (let i = 0; i < speeds.length; i++) best = Math.max(best, Math.min(speeds[i] * (spec.limiterRpm / spec.redlineRpm), driveBalance(drift, pulls[i])));
  return best;
}

export type EngineMode = 'off' | 'crank' | 'run';

export interface EngineState {
  mode: EngineMode;
  rpm: number;
  /** -1 reverse, 0 neutral, 1..n forward */
  gear: number;
  /** Smoothed engine load 0..1 (throttle actually reaching the engine) */
  load: number;
  /** True when off-throttle at elevated rpm (engine braking: crackly, quieter) */
  overrun: boolean;
  /** Seconds of throttle cut left for the current gear change */
  shiftTimer: number;
  /** Bouncing off the hard limiter */
  onLimiter: boolean;
  /** Position in the current bounce 0..1: ignition cut first, then the revs climb back */
  limiterPhase: number;
  /** Ignition cut at this very moment (the sound drops out) */
  ignitionCut: boolean;
  /** Seconds the automatic still keeps its gear after a slide */
  driftHold: number;
  /** Seconds spent cranking in the current attempt */
  crankTimer: number;
  /** Broken engine: seconds it keeps running after catching (0 = healthy, runs forever) */
  runLeft: number;
  /** Rpm flare target right after the engine catches */
  flare: number;
  prevThrottle: number;
  /** Exhaust bangs of this step; exhaustPops.ts turns them into sound and fire */
  pendingPops: number;
  /** Two-stroke coughs while cranking (broken Trabant) */
  pendingCoughs: number;
  /** Turbo boost 0..1 (smoothed), and the boost caught behind a closed throttle this step (0 = none) */
  boost: number;
  pendingBlowOff: number;
  /** Random idle hunting phase */
  huntPhase: number;
  gearSpeeds: number[];
  /** Pull of each gear compared with the factory gearing */
  gearPull: number[];
  /** Smoothed pedal for the automatic: the pedal is on / off, so raw values would make it hunt */
  demand: number;
  /** Seconds since the last gear change */
  sinceShift: number;
  /** Seconds left of the "shift refused" hint (manual: would over-rev, or reverse while rolling) */
  denied: number;
  // ---- output for the drift physics ----
  /** Share of the engine's pull that reaches the wheels: 0 neutral / limiter, 0.3 mid-shift, 1 right gear */
  driveForce: number;
  /** How hard the wheels can be spun in this gear, 0..1 (low when lugging; ignores the shift cut) */
  traction: number;
  /** Engine braking multiplier (1 = automatic) */
  engineBrake: number;
}

export function createEngineState(): EngineState {
  return {
    mode: 'off',
    rpm: 0,
    gear: 0,
    load: 0,
    overrun: false,
    shiftTimer: 0,
    onLimiter: false,
    limiterPhase: 0,
    ignitionCut: false,
    driftHold: 0,
    crankTimer: 0,
    runLeft: 0,
    flare: 0,
    prevThrottle: 0,
    pendingPops: 0,
    pendingCoughs: 0,
    boost: 0,
    pendingBlowOff: 0,
    huntPhase: Math.random() * 10,
    gearSpeeds: [],
    gearPull: [],
    demand: 0,
    sinceShift: 9,
    denied: 0,
    driveForce: 1,
    traction: 1,
    engineBrake: 1,
  };
}

export interface EngineInput {
  /** Real speed of the driven wheels (m/s): the revs follow it, no wheelspin is guessed */
  wheelV?: number;
  /** Open clutch or a snapped half-shaft: the engine revs free of the wheels and gives them no pull */
  disconnected?: boolean;
  /** Signed forward speed (m/s), negative = reversing */
  vFwd: number;
  /** 0..1 */
  throttle: number;
  /** S key: brake / reverse */
  brake: number;
  /** Drive-wheel slip 0..1 (burnout / drift wheelspin raises revs above road speed) */
  driveSlip: number;
  /** Driven wheels spinning under power 0..1 (mean of the axle): takes the revs to the limiter in a drift */
  wheelspin: number;
  clutchKick: number;
  /** Broken engine: only the starter turns while this is held (Trabant "W/S" cranking) */
  crankHeld: boolean;
  broken: boolean;
  /** Sideways: hold the gear, forward speed drops with the angle although the wheels keep spinning */
  drifting: boolean;
  /** Angle between the nose and the way the car goes (deg) */
  slideAngle: number;
  /** 0..1 share of the pedal the engine really needs (below 1 when a speed limit holds the car back) */
  governor: number;
  /** Player shifts the gears */
  manual: boolean;
  /** Manual only: +1 / -1 gear requested this frame */
  shift: number;
}

/** Start the engine: starter cranks, then it catches with a rev flare. */
export function startEngine(st: EngineState): void {
  if (st.mode !== 'off') return;
  st.mode = 'crank';
  st.crankTimer = 0;
  st.gear = 0;
}

/** Ignition off: rpm winds down to zero, the audio layer fades with it. */
export function stopEngine(st: EngineState): void {
  if (st.mode === 'off') return;
  st.mode = 'off';
  st.load = 0;
  st.runLeft = 0;
}

function approach(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

/** Speed of the driven wheels in the direction of the engaged gear (m/s): rolling the other way slips the clutch */
function wheelSpeed(st: EngineState, vFwd: number): number {
  return Math.max(0, st.gear < 0 ? -vFwd : vFwd);
}

/** Revs the wheels dictate in the current gear, as a share of redline */
function gearRatio(st: EngineState, vFwd: number): number {
  if (st.gear === 0) return 0;
  return wheelSpeed(st, vFwd) / (st.gear < 0 ? REVERSE_GEAR_SPEED : st.gearSpeeds[st.gear - 1]);
}

/** Throttle shut under boost. A diesel has no throttle plate, so nothing to vent */
function vent(st: EngineState, spec: EngineSpec): void {
  if (spec.turbo > 0 && spec.clatter === 0 && st.boost > 0.12) st.pendingBlowOff = Math.max(st.pendingBlowOff, st.boost);
}

/** How readily it bangs, 0..1: squared, so a stock engine does it rarely and a sport exhaust often */
function popRate(spec: EngineSpec): number {
  return spec.popChance * spec.popChance;
}

function shiftUpEffects(st: EngineState, spec: EngineSpec): void {
  // Bang on hard upshifts for cars that like to pop
  if (st.load > 0.7 && Math.random() < popRate(spec) * 0.7) st.pendingPops += 1;
  vent(st, spec);
}

function setGear(st: EngineState, gear: number, cut: number): void {
  st.gear = gear;
  st.shiftTimer = cut;
  st.sinceShift = 0;
}

/** Road speed (share of the gear's top speed) at which even a sliding automatic has to shift up */
const DRIFT_OVERREV = 1.15;
/** The slide flag blinks when the car swings from one side to the other: keep the gear this long (s) */
const DRIFT_HOLD = 0.35;
/** Angle that makes a slide a drift (deg). Tuned cars wag up to 14° on a straight launch and must shift as usual */
const DRIFT_ANGLE = 16;

function shiftAutomatic(st: EngineState, spec: EngineSpec, input: EngineInput, cvt: boolean): void {
  const v = input.vFwd;
  // Reverse is on the brake pedal; a car spun round at speed keeps its forward gear with the clutch in
  if (v < 0.3 && v > -5 && !input.throttle && (input.brake > 0 || v < -0.5)) {
    if (st.gear !== -1) setGear(st, -1, 0);
    return;
  }
  if (st.gear < 0 && v < -0.3) return;
  if (Math.abs(v) < 0.08 && !input.throttle && !input.brake) {
    st.gear = 0;
    return;
  }
  if (st.gear <= 0) {
    if (v > 0.2 || input.throttle > 0) setGear(st, 1, 0);
    else st.gear = 0;
    return;
  }
  if (cvt) {
    st.gear = 1;
    return;
  }
  if (st.shiftTimer > 0) return;

  const gears = st.gearSpeeds;
  const r = gearRatio(st, v);
  // Sliding: keep the gear and hang on the limiter, until the road alone would over-rev the engine.
  // Never upshift with the foot off: the engine brakes in gear, and a tapped pedal can't make it hunt
  const upAt = st.driftHold > 0 ? DRIFT_OVERREV : input.drifting ? 0.96 : 0.5 + (spec.shiftAt - 0.5) * st.demand;
  if (st.gear < gears.length && input.throttle > 0 && r > upAt && st.sinceShift > 0.45) {
    shiftUpEffects(st, spec);
    // Straightened out after a long slide: one shift into the right gear, not one gear at a time
    let g = st.gear + 1;
    while (g < gears.length && v / gears[g - 1] > upAt) g++;
    setGear(st, g, 0.18 * spec.shiftTime * (spec.shiftScale ?? 1));
    return;
  }
  if (st.gear === 1 || st.sinceShift < (input.drifting ? 1 : 0.35)) return;
  // Kickdown: the lowest gear that still leaves room to rev
  const kickdown = st.demand > 0.6 && r < (input.drifting ? 0.35 : 0.48);
  let g = st.gear;
  if (kickdown) while (g > 1 && Math.max(0, v) / gears[g - 2] < 0.78) g--;
  else if (r < 0.27) g--;
  if (g !== st.gear) setGear(st, g, 0.1 * (spec.shiftScale ?? 1));
}

function shiftManual(st: EngineState, spec: EngineSpec, input: EngineInput): void {
  const v = input.vFwd;
  if (input.shift > 0) {
    if (st.gear < st.gearSpeeds.length) {
      if (st.gear > 0) vent(st, spec);
      setGear(st, st.gear + 1, st.gear > 0 ? 0.14 * (spec.shiftScale ?? 1) : 0);
    }
  } else if (input.shift < 0) {
    if (st.gear > 1) {
      // Money shift protection
      if (Math.max(0, v) / st.gearSpeeds[st.gear - 2] > 1.02) st.denied = 0.6;
      else setGear(st, st.gear - 1, 0.1 * (spec.shiftScale ?? 1));
    } else if (st.gear === 1) {
      setGear(st, 0, 0);
    } else if (st.gear === 0) {
      if (Math.abs(v) > 1.5) st.denied = 0.6;
      else setGear(st, -1, 0);
    }
  }
}

/** 0 = tame cam profile, 1 = the wild one */
export function vtecShare(spec: EngineSpec, rpm: number): number {
  return spec.vtecRpm > 0 ? Math.max(0, Math.min(1, (rpm - spec.vtecRpm) / 250)) : 0;
}

/** What the drift physics gets: pull, wheelspin potential and engine braking of the current gear */
function updateDriveOutput(st: EngineState, spec: EngineSpec, input: EngineInput, cvt: boolean): void {
  const r = gearRatio(st, input.wheelV ?? input.vFwd);
  // Neutral, clutch held or a snapped half-shaft: the engine turns free and nothing reaches the wheels
  if (st.gear === 0 || input.disconnected) {
    st.driveForce = 0;
    st.traction = 0;
    st.engineBrake = 0.3;
    return;
  }
  if (cvt) {
    st.driveForce = intakePull(spec.intake, Math.min(1, st.rpm / spec.redlineRpm), st.boost);
    st.traction = 1;
    st.engineBrake = 1;
    return;
  }
  // At low revs the engine lugs, the more so the taller the gear; 1st and R slip the clutch
  const floor = st.gear <= 1 ? 1 : 0.6 / st.gear;
  const revs = Math.min(1, r / spec.lugBelow);
  const pull = floor + (1 - floor) * revs * Math.sqrt(revs);
  // Road speed at the limiter: no more pull until the next gear. An automatic holding its gear in a slide
  // keeps the pull it would have had in the next one, so hanging on the limiter doesn't end the drift
  const holding = !input.manual && st.driftHold > 0;
  // Realistic driving cuts by the revs of its own wheels
  const limit = holding || input.wheelV !== undefined ? 1 : Math.max(0, Math.min(1, (spec.limiterRpm / spec.redlineRpm + 0.01 - r) / 0.04));
  // The limiter's bounce stays out of the physics
  const air = intakePull(spec.intake, st.onLimiter ? 1 : Math.min(1, st.rpm / spec.redlineRpm), st.boost);
  // The average stays the same: a little less below the switch, more above it
  const cam = spec.vtecRpm > 0 ? 0.96 + 0.11 * vtecShare(spec, st.onLimiter ? spec.limiterRpm : st.rpm) : 1;
  const breath = spec.breathRpm ? 1 - 1.2 * Math.max(0, st.rpm / spec.breathRpm - 1) : 1;
  const gearing = st.gear > 0 ? st.gearPull[st.gear - 1] ?? 1 : 1;
  st.driveForce = pull * limit * air * cam * breath * gearing * (st.shiftTimer > 0 ? 0.3 : 1);
  st.traction = Math.min(1, pull / 0.6);
  st.engineBrake = input.manual ? Math.min(1.6, 0.55 + r) : 1;
}

/**
 * Advance the engine one frame. No allocation.
 * `st.gearSpeeds` must be filled via `gearTopSpeeds` (done in `prepareEngine`).
 */
export function stepEngine(st: EngineState, spec: EngineSpec, input: EngineInput, dt: number): void {
  const idle = spec.idleRpm;
  const redline = spec.redlineRpm;
  st.sinceShift += dt;
  if (st.denied > 0) st.denied = Math.max(0, st.denied - dt);

  // ---------- OFF: spin down ----------
  if (st.mode === 'off') {
    leaveLimiter(st);
    st.load = approach(st.load, 0, 10, dt);
    st.overrun = false;
    st.boost = approach(st.boost, 0, 3, dt);
    // Real engines stop within ~0.5 s once fuel is cut
    st.rpm = Math.max(0, st.rpm - (st.rpm * 2.6 + 300) * dt);
    if (input.broken && input.crankHeld) startEngine(st);
    return;
  }

  // Once a drift, always one until the car straightens out
  if (input.drifting && (st.driftHold > 0 || input.slideAngle > DRIFT_ANGLE)) st.driftHold = DRIFT_HOLD;
  else st.driftHold = Math.max(0, st.driftHold - dt);

  // Gears work while the starter still turns: a player in a hurry drives off at once
  const cvt = spec.gearbox === 'cvt' && !input.manual;
  if (st.shiftTimer > 0) st.shiftTimer = Math.max(0, st.shiftTimer - dt);
  if (input.broken || st.gearSpeeds.length === 0) st.gear = 0;
  else if (input.manual) shiftManual(st, spec, input);
  else shiftAutomatic(st, spec, input, cvt);
  updateDriveOutput(st, spec, input, cvt);

  // ---------- CRANK: starter motor ----------
  if (st.mode === 'crank') {
    st.crankTimer += dt;
    st.load = approach(st.load, 0, 8, dt);
    // Compression strokes make the cranking speed pulse
    st.rpm = 210 + Math.sin(st.crankTimer * 2 * Math.PI * 3.6) * 35;
    if (input.broken) {
      if (!input.crankHeld) {
        st.mode = 'off';
        return;
      }
      // Every ~0.9 s of cranking: a two-stroke cough, sometimes it actually catches for a moment
      if (st.crankTimer > 0.9) {
        st.crankTimer = 0;
        if (Math.random() < 0.4) {
          st.mode = 'run';
          st.runLeft = 1.6 + Math.random() * 2.2;
          st.flare = idle * 1.5;
          st.rpm = idle * 0.8;
        } else {
          st.pendingCoughs += 1 + Math.floor(Math.random() * 3);
        }
      }
      return;
    }
    // Foot on the gas already: the car is moving, so don't leave it with a cranking sound for long
    if (st.crankTimer >= (input.throttle > 0 || input.brake > 0 ? Math.min(spec.crankTime, 0.35) : spec.crankTime)) {
      st.mode = 'run';
      st.flare = idle * 1.9;
      st.rpm = idle * 0.9;
    }
    return;
  }

  // ---------- RUN ----------
  if (input.broken && st.runLeft > 0) {
    st.runLeft -= dt;
    if (st.runLeft <= 0) {
      // Dies again: one last cough and silence
      st.pendingCoughs += 2;
      stopEngine(st);
      return;
    }
  }

  // In the automatic's reverse the brake pedal is the gas
  const throttle = input.manual || st.gear !== -1 ? input.throttle : input.brake;
  const wanted = throttle * input.governor;
  st.demand = approach(st.demand, wanted, wanted > st.demand ? 5 : 1.2, dt);

  // Engine load: throttle cut during shifts; a diesel's governor eases off at the top instead of cutting
  const diesel = spec.clatter > 0;
  const governed = diesel && st.rpm > spec.limiterRpm * 0.985 ? 0.6 : 1;
  const effThrottle = st.shiftTimer > 0 ? 0 : wanted * governed;
  st.load = approach(st.load, effThrottle, effThrottle > st.load ? 14 : st.shiftTimer > 0 ? 22 : 7, dt);

  let target: number;
  let engaged = false;
  const speed = wheelSpeed(st, input.vFwd);
  if (st.gear === 0 || input.disconnected) {
    // Neutral or snapped half-shaft: free revving
    target = idle + st.load * (spec.limiterRpm + 200 - idle);
  } else if (cvt && st.gear > 0) {
    // CVT: rpm parks at a load-dependent pitch and only creeps up with speed
    const speedFrac = Math.min(1, speed / st.gearSpeeds[st.gearSpeeds.length - 1]);
    target = idle * 1.1 + st.load * (0.5 * redline - idle) + speedFrac * redline * (0.12 + 0.3 * st.load);
    engaged = speed > 1;
  } else {
    const inGearRpm = Math.min(spec.limiterRpm * 1.03, gearRatio(st, input.wheelV ?? input.vFwd) * redline);
    // Wheelspin / drift: drive wheels turn faster than the ground speed, eating into the rev headroom
    const spin = input.wheelV !== undefined ? 0 : input.driveSlip * st.load * (0.35 + 0.25 * input.clutchKick);
    let slipping = inGearRpm + spin * Math.max(0, redline - inGearRpm);
    // Power slide: the driven wheels run away from the road, up to the limiter if the gear is low enough
    if (input.wheelV === undefined && st.driftHold > 0 && wanted > 0.5 && st.gear > 0) {
      const wheels = inGearRpm + input.wheelspin * (SPIN_GAIN * inGearRpm + SPIN_BASE * redline);
      slipping = Math.max(slipping, Math.min(spec.limiterRpm * 1.03, wheels));
    }
    // Clutch slips below the launch rpm (stand-still throttle, pulling away)
    const clutchRpm = idle + st.load * ((0.42 + 0.2 * input.clutchKick) * redline - idle);
    engaged = slipping >= clutchRpm;
    target = engaged ? slipping : clutchRpm;
  }

  // After catching: brief flare above idle
  if (st.flare > 0) {
    target = Math.max(target, st.flare);
    st.flare = Math.max(0, st.flare - idle * 1.6 * dt);
    if (st.flare < idle) st.flare = 0;
  }

  // Idle hunting: slow random wobble around idle
  st.huntPhase += dt;
  const hunt = (Math.sin(st.huntPhase * 2.3) + Math.sin(st.huntPhase * 5.1) * 0.5) * idle * 0.012;
  target = Math.max(target, idle + hunt);

  // Hard limiter: takes over the revs while the wheels (or the pedal in neutral) ask for more than it allows
  const top = spec.limiterRpm;
  st.onLimiter =
    !diesel && st.shiftTimer === 0 && wanted > 0.3 &&
    (st.onLimiter ? target > top * LIMITER_EXIT : target >= top * LIMITER_ENTER && st.rpm >= top * LIMITER_ENTER);

  // Rpm dynamics: in gear the crank follows the wheels tightly, free revs are limited by inertia
  if (st.onLimiter) {
    bounceOffLimiter(st, spec, dt);
  } else if (engaged && st.shiftTimer === 0) {
    st.rpm = approach(st.rpm, target, 16, dt);
  } else {
    // Mid-shift: revs drop onto the next gear, or blip up for the lower one
    const shifting = st.shiftTimer > 0;
    const up = spec.revRate * (shifting ? 1.6 : 0.25 + 0.75 * st.load) * dt;
    const down = (st.rpm * 1.1 + 1800) * (shifting ? 1.8 : 1) * dt;
    const d = target - st.rpm;
    st.rpm += d > 0 ? Math.min(d, up) : Math.max(d, -down);
  }

  if (!st.onLimiter) leaveLimiter(st);
  st.rpm = Math.min(st.rpm, top);

  updateOverrun(st, spec, throttle, dt);
}

/** Bounces per second */
const LIMITER_HZ = 12.5;
/** Depth of a bounce, share of the limiter rpm */
const LIMITER_DEPTH = 0.075;
/** Share of a bounce with the ignition cut */
const LIMITER_CUT = 0.45;
/** Wanted revs (share of the limiter) that start and end the bouncing */
const LIMITER_ENTER = 0.985;
const LIMITER_EXIT = 0.955;
/** How far spinning wheels run ahead: share of the road speed, and of the redline on top */
const SPIN_GAIN = 0.8;
const SPIN_BASE = 0.35;

/**
 * Hard limiter: ignition cut, revs drop, spark comes back, revs hit the limit again. A plain wave in time,
 * so it is just as fast at any frame rate, for our engine and for other players'. The physics never sees it:
 * the average pull stays what it was.
 */
function bounceOffLimiter(st: EngineState, spec: EngineSpec, dt: number): void {
  const before = st.limiterPhase;
  st.limiterPhase += dt * LIMITER_HZ;
  if (before === 0 || st.limiterPhase >= 1) {
    st.limiterPhase %= 1;
    // Unburnt fuel of this cut goes off in the hot exhaust
    if (Math.random() < popRate(spec) * 0.45) st.pendingPops += 1;
  }
  const p = Math.max(st.limiterPhase, 1e-4);
  st.limiterPhase = p;
  st.ignitionCut = p < LIMITER_CUT;
  const drop = st.ignitionCut ? p / LIMITER_CUT : 1 - (p - LIMITER_CUT) / (1 - LIMITER_CUT);
  st.rpm = spec.limiterRpm * (1 - LIMITER_DEPTH * drop);
}

function leaveLimiter(st: EngineState): void {
  st.onLimiter = false;
  st.limiterPhase = 0;
  st.ignitionCut = false;
}

/** Overrun crackle, lift-off pops and turbo: shared by our own engine and remote players' */
function updateOverrun(st: EngineState, spec: EngineSpec, throttle: number, dt: number): void {
  const idle = spec.idleRpm;
  const redline = spec.redlineRpm;

  // Overrun (engine braking) & exhaust pops when lifting off high in the revs
  st.overrun = st.load < 0.15 && st.rpm > idle * 1.5;
  if (st.prevThrottle > 0.5 && throttle < 0.5) vent(st, spec);
  if (st.prevThrottle > 0.5 && throttle < 0.5 && st.rpm > redline * 0.55) {
    const rate = popRate(spec);
    if (Math.random() < rate * 1.2) {
      st.pendingPops += 1 + Math.floor(Math.random() * (1 + rate * 4));
    }
  } else if (st.overrun && st.rpm > redline * 0.5 && Math.random() < popRate(spec) * 2 * dt) {
    st.pendingPops += 1;
  }
  st.prevThrottle = throttle;

  // Turbo spools with load and rpm
  const boostTarget = spec.turbo > 0 ? st.load * Math.min(1, Math.max(0, (st.rpm - idle * 2) / (redline * 0.5))) : 0;
  st.boost = approach(st.boost, boostTarget, boostTarget > st.boost ? 2.2 / (1 + 0.8 * (spec.boostBar ?? 0)) : 6, dt);
}

/** Prepare an engine state for a given car (fills the gear table). Call when the car changes. */
export function prepareEngine(st: EngineState, kind: ObjectKind, spec: EngineSpec, tuning?: CarTuning): void {
  gearTopSpeeds(kind, spec, st.gearSpeeds, tuning);
  gearPulls(spec, st.gearPull, tuning);
}

export interface DynoPoint {
  rpm: number;
  hp: number;
  nm: number;
}

/**
 * Power and torque over the revs for the workshop chart. The game has no torque map per engine, so this is a
 * plausible curve built from what the physics does use (lugging, intake, cam switch, breath), scaled to `peakHp`.
 */
export function dynoCurve(spec: EngineSpec, peakHp: number): DynoPoint[] {
  const points: DynoPoint[] = [];
  let peak = 0;
  for (let rpm = Math.ceil((spec.idleRpm * 1.4) / 100) * 100; rpm <= spec.limiterRpm; rpm += 100) {
    const revs = rpm / (spec.breathRpm ?? spec.redlineRpm);
    const low = Math.min(1, revs / spec.lugBelow);
    const spool = spec.turbo > 0 ? Math.min(1, Math.max(0, (rpm - spec.idleRpm * 2) / (spec.redlineRpm * 0.35))) : 0;
    const cam = spec.vtecRpm > 0 ? 0.96 + 0.11 * vtecShare(spec, rpm) : 1;
    const fade = 1 - (spec.clatter > 0 ? 0.5 : 0.22) * Math.max(0, revs - 0.55) - 1.6 * Math.max(0, revs - 0.92);
    const charge = spec.turbo > 0 ? 0.7 + 0.3 * spool * spec.turbo : intakePull(spec.intake, Math.min(1, revs), 0);
    const nm = (0.62 + 0.38 * low * Math.sqrt(low)) * charge * cam * fade;
    points.push({ rpm, nm, hp: (nm * rpm) / 7024 });
    peak = Math.max(peak, points[points.length - 1].hp);
  }
  const k = peakHp / Math.max(peak, 1e-6);
  for (const p of points) {
    p.hp *= k;
    p.nm *= k;
  }
  return points;
}

/**
 * Follow another player's engine from the gear, rpm and load in their packets (20 Hz): smooths the
 * revs in between and adds the local effects (pops, blow-off, turbo). Packets are too rare to
 * carry the limiter's bounce, so they only say that it is on and the bounce is made here.
 */
export function followEngine(
  st: EngineState, spec: EngineSpec, gear: number, rpm: number, load: number, limiter: boolean, dt: number
): void {
  if (limiter && spec.clatter === 0) {
    st.onLimiter = true;
    bounceOffLimiter(st, spec, dt);
  } else {
    leaveLimiter(st);
    st.rpm = approach(st.rpm, Math.min(spec.limiterRpm, Math.max(spec.idleRpm * 0.9, rpm)), 18, dt);
  }
  st.load = approach(st.load, load, 18, dt);
  st.flare = 0;
  if (gear !== st.gear) {
    if (gear > st.gear && st.gear > 0) shiftUpEffects(st, spec);
    st.gear = gear;
  }
  updateOverrun(st, spec, load, dt);
}

/**
 * Firing frequency (Hz): how many combustion pulses per second.
 * 4-stroke: rpm/60 * cyl/2, 2-stroke: rpm/60 * cyl.
 */
export function firingHz(spec: EngineSpec, rpm: number): number {
  return (rpm / 60) * (spec.strokes === 4 ? spec.cylinders / 2 : spec.cylinders);
}

/** Frequency of one full engine cycle (the lowest order the waveform repeats at). */
export function cycleHz(spec: EngineSpec, rpm: number): number {
  return spec.strokes === 4 ? rpm / 120 : rpm / 60;
}

/** Number of firing pulses per engine cycle (harmonic index of the firing frequency). */
export function firingOrder(spec: EngineSpec): number {
  return spec.cylinders;
}

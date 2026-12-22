import type { ObjectKind, SceneObject } from '../types';
import { applyTuningToDriftSpec, CarTuning } from './carTuning';
import { CAR_DRIFT_SPECS, topSpeedOutside } from './driftPhysics';

/**
 * Engine RPM / gearbox model for car sounds (pure logic, no Web Audio).
 *
 * Single source of truth for gear and revs. The driving loop steps one `EngineState` per frame
 * (localDrivetrain.ts) and the physics, the rev counter, the HUD, the sound and the network packet
 * all read it. Models: gear ratios from a short 1st up to each car's natural top speed, an automatic
 * and a manual shifter with a torque cut, a slipping clutch at launch, wheelspin flare, a bouncing
 * rev limiter, idle hunting, and start / stall sequences.
 */

export type EngineLayout = 'inline4' | 'inline6' | 'boxer4' | 'twoStrokeTwin';
export type GearboxKind = 'manual' | 'cvt';

export interface EngineSpec {
  /** Short label for debugging */
  name: string;
  layout: EngineLayout;
  cylinders: number;
  /** 4-stroke fires every other revolution, 2-stroke every revolution */
  strokes: 2 | 4;
  idleRpm: number;
  redlineRpm: number;
  /** Fuel cut */
  limiterRpm: number;
  gears: number;
  gearbox: GearboxKind;
  /** Free-rev climb rate at full throttle (rpm/s), light flywheels rev faster */
  revRate: number;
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
  /** Turbo whistle amount (0 = none; tuning hook) */
  turbo: number;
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
};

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
    name: 'Subaru EJ25 boxer',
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
  // Classic Mini 1.3 A-series: gruff, buzzy, 4-speed, straight-cut gear whine
  mini_cooper_2000: {
    ...BASE,
    name: 'Mini A-series 1.3',
    bodyHz: 300,
    idleRpm: 900,
    redlineRpm: 6000,
    limiterRpm: 6200,
    gears: 4,
    revRate: 8000,
    crankTime: 0.7,
    volume: 0.85,
    rasp: 0.65,
    brightness: 4.4,
    uneven: 0.22,
    rolloff: 0.8,
    burble: 0.08,
    breath: 0.5,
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
  // BMW 530d / 535i F11 Touring towing rig ("Bogdan")
  bmw_f11_laweta: {
    ...BASE,
    name: 'BMW F11 3.0 R6',
    bodyHz: 150,
    layout: 'inline6',
    cylinders: 6,
    idleRpm: 680,
    redlineRpm: 5800,
    limiterRpm: 6000,
    gears: 6,
    revRate: 5600,
    crankTime: 0.85,
    volume: 0.88,
    rasp: 0.28,
    brightness: 3.6,
    uneven: 0.04,
    rolloff: 1.15,
    breath: 0.25,
    popChance: 0.08,
  },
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

const FALLBACK_SPEC: EngineSpec = { ...BASE, name: 'Generic I4' };

/** Workshop tuning fields (CarTuning in utils/carTuning), read defensively. */
interface TuningLike {
  engineStage?: number;
  /** legacy name */
  stage?: number;
  turbo?: boolean | number;
  /** 0 stock, 1 sport, 2 straight pipe */
  exhaust?: string | number | boolean;
}

/**
 * Sound parameters for a car, the place where workshop tuning plugs in:
 * stage raises revs & rasp, turbo adds a whistle and blow-off, a sport exhaust is louder,
 * lower and pops more. Returns a cached object per (kind, tuning) so callers can hold it.
 */
const paramsCache = new Map<string, EngineSpec>();
export function engineSoundParams(car: Pick<SceneObject, 'kind'> & { tuning?: unknown }): EngineSpec {
  const base = ENGINE_SPECS[car.kind] ?? FALLBACK_SPEC;
  const t = (car.tuning && typeof car.tuning === 'object' ? car.tuning : null) as TuningLike | null;
  if (!t) return base;
  const rawStage = typeof t.engineStage === 'number' ? t.engineStage : t.stage;
  const stage = typeof rawStage === 'number' && Number.isFinite(rawStage) ? Math.max(0, Math.min(3, rawStage)) : 0;
  const turbo = t.turbo === true ? 1 : typeof t.turbo === 'number' && Number.isFinite(t.turbo) ? Math.max(0, Math.min(1, t.turbo)) : 0;
  const sportExhaust = Boolean(t.exhaust) && t.exhaust !== 'stock' && t.exhaust !== 0;
  // Straight pipe: louder and pops even more than a sport exhaust
  const straightPipe = t.exhaust === 2 || t.exhaust === 'straight';
  if (stage === 0 && turbo === 0 && !sportExhaust) return base;
  const key = `${car.kind}|${stage}|${turbo}|${sportExhaust ? 1 : 0}|${straightPipe ? 1 : 0}`;
  let spec = paramsCache.get(key);
  if (!spec) {
    spec = {
      ...base,
      redlineRpm: base.redlineRpm + stage * 250,
      limiterRpm: base.limiterRpm + stage * 250,
      revRate: base.revRate * (1 + stage * 0.08),
      rasp: Math.min(1, base.rasp + stage * 0.08 + (sportExhaust ? 0.15 : 0)),
      volume: base.volume * (sportExhaust ? (straightPipe ? 1.5 : 1.3) : 1) * (1 + stage * 0.04),
      brightness: base.brightness * (sportExhaust ? 0.85 : 1), // louder and lower
      bodyHz: base.bodyHz * (sportExhaust ? 0.85 : 1),
      breath: base.breath + (sportExhaust ? 0.15 : 0),
      popChance: Math.min(1, base.popChance + (sportExhaust ? (straightPipe ? 0.55 : 0.35) : 0) + stage * 0.05),
      turbo: Math.max(base.turbo, turbo),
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
  const first = FIRST_GEAR_SPEED * (base.maxSpeedOutside > 0 ? drift.maxSpeedOutside / base.maxSpeedOutside : 1);
  out.length = spec.gears;
  for (let i = 0; i < spec.gears; i++) {
    // Slightly wider steps at the bottom, closer ones at the top
    out[i] = first * Math.pow(vTop / first, Math.pow(i / (spec.gears - 1), 0.94));
  }
  return out;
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
  /** Seconds of fuel cut left at the limiter */
  limiterTimer: number;
  /** Seconds spent cranking in the current attempt */
  crankTimer: number;
  /** Broken engine: seconds it keeps running after catching (0 = healthy, runs forever) */
  runLeft: number;
  /** Rpm flare target right after the engine catches */
  flare: number;
  prevThrottle: number;
  /** Exhaust pops / coughs queued for the audio layer to play */
  pendingPops: number;
  /** Two-stroke coughs while cranking (broken Trabant) */
  pendingCoughs: number;
  /** Turbo boost 0..1 (smoothed) and a blow-off trigger */
  boost: number;
  pendingBlowOff: number;
  /** Random idle hunting phase */
  huntPhase: number;
  gearSpeeds: number[];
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
    limiterTimer: 0,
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
    demand: 0,
    sinceShift: 9,
    denied: 0,
    driveForce: 1,
    traction: 1,
    engineBrake: 1,
  };
}

export interface EngineInput {
  /** Signed forward speed (m/s), negative = reversing */
  vFwd: number;
  /** 0..1 */
  throttle: number;
  /** S key: brake / reverse */
  brake: number;
  /** Drive-wheel slip 0..1 (burnout / drift wheelspin raises revs above road speed) */
  driveSlip: number;
  clutchKick: number;
  /** Broken engine: only the starter turns while this is held (Trabant "W/S" cranking) */
  crankHeld: boolean;
  broken: boolean;
  /** Sideways: hold the gear, forward speed drops with the angle although the wheels keep spinning */
  drifting: boolean;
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

function shiftUpEffects(st: EngineState, spec: EngineSpec): void {
  // Bang on hard upshifts for cars that like to pop
  if (st.load > 0.7 && Math.random() < spec.popChance * 0.5) st.pendingPops += 1;
  if (st.boost > 0.5 && spec.turbo > 0) st.pendingBlowOff = 1;
}

function setGear(st: EngineState, gear: number, cut: number): void {
  st.gear = gear;
  st.shiftTimer = cut;
  st.sinceShift = 0;
}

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
  // Never upshift with the foot off: the engine brakes in gear, and a tapped pedal can't make it hunt
  const upAt = input.drifting ? 0.96 : 0.5 + 0.42 * st.demand;
  if (st.gear < gears.length && input.throttle > 0 && r > upAt && st.sinceShift > 0.45) {
    shiftUpEffects(st, spec);
    setGear(st, st.gear + 1, 0.18);
    return;
  }
  if (st.gear === 1 || st.sinceShift < (input.drifting ? 1 : 0.35)) return;
  // Kickdown: the lowest gear that still leaves room to rev
  const kickdown = st.demand > 0.6 && r < (input.drifting ? 0.35 : 0.48);
  let g = st.gear;
  if (kickdown) while (g > 1 && Math.max(0, v) / gears[g - 2] < 0.78) g--;
  else if (r < 0.27) g--;
  if (g !== st.gear) setGear(st, g, 0.1);
}

function shiftManual(st: EngineState, input: EngineInput): void {
  const v = input.vFwd;
  if (input.shift > 0) {
    if (st.gear < st.gearSpeeds.length) setGear(st, st.gear + 1, st.gear > 0 ? 0.14 : 0);
  } else if (input.shift < 0) {
    if (st.gear > 1) {
      // Money shift protection
      if (Math.max(0, v) / st.gearSpeeds[st.gear - 2] > 1.02) st.denied = 0.6;
      else setGear(st, st.gear - 1, 0.1);
    } else if (st.gear === 1) {
      setGear(st, 0, 0);
    } else if (st.gear === 0) {
      if (Math.abs(v) > 1.5) st.denied = 0.6;
      else setGear(st, -1, 0);
    }
  }
}

/** What the drift physics gets: pull, wheelspin potential and engine braking of the current gear */
function updateDriveOutput(st: EngineState, spec: EngineSpec, input: EngineInput, cvt: boolean): void {
  const r = gearRatio(st, input.vFwd);
  if (st.gear === 0) {
    st.driveForce = 0;
    st.traction = 0;
    st.engineBrake = 0.3;
    return;
  }
  if (cvt) {
    st.driveForce = 1;
    st.traction = 1;
    st.engineBrake = 1;
    return;
  }
  // Below half the rev range the engine lugs, the more so the taller the gear; 1st and R slip the clutch
  const floor = st.gear <= 1 ? 1 : 0.6 / st.gear;
  const revs = Math.min(1, r / 0.48);
  const pull = floor + (1 - floor) * revs * Math.sqrt(revs);
  // Road speed at the limiter: no more pull until the next gear
  const limit = Math.max(0, Math.min(1, (spec.limiterRpm / spec.redlineRpm + 0.01 - r) / 0.04));
  st.driveForce = pull * limit * (st.shiftTimer > 0 ? 0.3 : 1);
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
    st.load = approach(st.load, 0, 10, dt);
    st.overrun = false;
    st.boost = approach(st.boost, 0, 3, dt);
    // Real engines stop within ~0.5 s once fuel is cut
    st.rpm = Math.max(0, st.rpm - (st.rpm * 2.6 + 300) * dt);
    if (input.broken && input.crankHeld) startEngine(st);
    return;
  }

  // Gears work while the starter still turns: a player in a hurry drives off at once
  const cvt = spec.gearbox === 'cvt' && !input.manual;
  if (st.shiftTimer > 0) st.shiftTimer = Math.max(0, st.shiftTimer - dt);
  if (input.broken || st.gearSpeeds.length === 0) st.gear = 0;
  else if (input.manual) shiftManual(st, input);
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

  if (st.limiterTimer > 0) st.limiterTimer = Math.max(0, st.limiterTimer - dt);

  // In the automatic's reverse the brake pedal is the gas
  const throttle = input.manual || st.gear !== -1 ? input.throttle : input.brake;
  const wanted = throttle * input.governor;
  st.demand = approach(st.demand, wanted, wanted > st.demand ? 5 : 1.2, dt);

  // Engine load: throttle cut during shifts and at the limiter
  const effThrottle = st.shiftTimer > 0 || st.limiterTimer > 0 ? 0 : wanted;
  st.load = approach(st.load, effThrottle, effThrottle > st.load ? 14 : st.shiftTimer > 0 ? 22 : 7, dt);

  let target: number;
  let engaged = false;
  const speed = wheelSpeed(st, input.vFwd);
  if (st.gear === 0) {
    // Neutral: free revving
    target = idle + st.load * (spec.limiterRpm + 200 - idle);
  } else if (cvt && st.gear > 0) {
    // CVT: rpm parks at a load-dependent pitch and only creeps up with speed
    const speedFrac = Math.min(1, speed / st.gearSpeeds[st.gearSpeeds.length - 1]);
    target = idle * 1.1 + st.load * (0.5 * redline - idle) + speedFrac * redline * (0.12 + 0.3 * st.load);
    engaged = speed > 1;
  } else {
    const inGearRpm = Math.min(spec.limiterRpm + 50, gearRatio(st, input.vFwd) * redline);
    // Wheelspin / drift: drive wheels turn faster than the ground speed, eating into the rev headroom
    const spin = input.driveSlip * st.load * (0.35 + 0.25 * input.clutchKick);
    const slipping = inGearRpm + spin * Math.max(0, redline - inGearRpm);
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

  // Rpm dynamics: in gear the crank follows the wheels tightly, free revs are limited by inertia
  if (engaged && st.shiftTimer === 0) {
    st.rpm = approach(st.rpm, target, 16, dt);
  } else {
    // Mid-shift: revs drop onto the next gear, or blip up for the lower one
    const shifting = st.shiftTimer > 0;
    const up = spec.revRate * (shifting ? 1.6 : 0.25 + 0.75 * st.load) * dt;
    const down = (st.rpm * 1.1 + 1800) * (shifting ? 1.8 : 1) * dt;
    const d = target - st.rpm;
    st.rpm += d > 0 ? Math.min(d, up) : Math.max(d, -down);
  }

  // Rev limiter: fuel cut bounces the needle
  if (st.rpm >= spec.limiterRpm) {
    st.rpm = spec.limiterRpm - 180;
    st.limiterTimer = 0.07;
  }

  updateOverrun(st, spec, throttle, dt);
}

/** Overrun crackle, lift-off pops and turbo: shared by our own engine and remote players' */
function updateOverrun(st: EngineState, spec: EngineSpec, throttle: number, dt: number): void {
  const idle = spec.idleRpm;
  const redline = spec.redlineRpm;

  // Overrun (engine braking) & exhaust pops when lifting off high in the revs
  st.overrun = st.load < 0.15 && st.rpm > idle * 1.5;
  if (st.prevThrottle > 0.5 && throttle < 0.5 && st.rpm > redline * 0.55) {
    if (Math.random() < spec.popChance + 0.1) {
      st.pendingPops += 1 + Math.floor(Math.random() * (1 + spec.popChance * 4));
    }
    if (st.boost > 0.4 && spec.turbo > 0) st.pendingBlowOff = 1;
  } else if (st.overrun && st.rpm > redline * 0.5 && Math.random() < spec.popChance * 1.2 * dt) {
    st.pendingPops += 1;
  }
  st.prevThrottle = throttle;

  // Turbo spools with load and rpm
  const boostTarget = spec.turbo > 0 ? st.load * Math.min(1, Math.max(0, (st.rpm - idle * 2) / (redline * 0.5))) : 0;
  st.boost = approach(st.boost, boostTarget, boostTarget > st.boost ? 2.2 : 6, dt);
}

/** Prepare an engine state for a given car (fills the gear table). Call when the car changes. */
export function prepareEngine(st: EngineState, kind: ObjectKind, spec: EngineSpec, tuning?: CarTuning): void {
  gearTopSpeeds(kind, spec, st.gearSpeeds, tuning);
}

/**
 * Follow another player's engine from the gear, rpm and load in their packets (20 Hz): smooths the
 * revs in between and adds the local effects (pops, blow-off, turbo whistle).
 */
export function followEngine(st: EngineState, spec: EngineSpec, gear: number, rpm: number, load: number, dt: number): void {
  st.rpm = approach(st.rpm, Math.min(spec.limiterRpm, Math.max(spec.idleRpm * 0.9, rpm)), 18, dt);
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

import type { ObjectKind, SceneObject } from '../types';
import { applyTuningToDriftSpec, CarTuning } from './carTuning';
import { CAR_DRIFT_SPECS, topSpeedOutside } from './driftPhysics';

/**
 * Engine RPM / gearbox model for car sounds (pure logic, no Web Audio).
 *
 * The drift physics only knows speed and throttle, so this layer invents the rest:
 * pseudo gear ratios scaled to each car's natural top speed (45-60 m/s stock; the hall limit near
 * 7 m/s stays in 1st, the yard and the track use the rest), an automatic shifter
 * with a throttle cut, a slipping clutch at launch, wheelspin flare, a bouncing rev limiter,
 * idle hunting, and start / stall sequences.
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
    layout: 'inline6',
    cylinders: 6,
    idleRpm: 680,
    redlineRpm: 5800,
    limiterRpm: 6000,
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
      breath: base.breath + (sportExhaust ? 0.15 : 0),
      popChance: Math.min(1, base.popChance + (sportExhaust ? (straightPipe ? 0.55 : 0.35) : 0) + stage * 0.05),
      turbo: Math.max(base.turbo, turbo),
    };
    paramsCache.set(key, spec);
  }
  return spec;
}

/** Speed (m/s) at redline for each gear, derived from the car's (tuned) top speed. */
const GEAR_SPREAD: Record<number, number[]> = {
  4: [0.3, 0.52, 0.76, 1.0],
  5: [0.25, 0.42, 0.6, 0.8, 1.0],
};

export function gearTopSpeeds(kind: ObjectKind, spec: EngineSpec, out: number[], tuning?: CarTuning): number[] {
  const drift = applyTuningToDriftSpec(CAR_DRIFT_SPECS[kind], kind, tuning);
  // Broken / zero-speed specs (Trabant) still get a sensible gearbox for when it is fixed
  const vTop = Math.max(topSpeedOutside(drift), 30) * 1.04;
  const spread = GEAR_SPREAD[spec.gears] ?? GEAR_SPREAD[5];
  out.length = spread.length;
  for (let i = 0; i < spread.length; i++) out[i] = vTop * spread[i];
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

/**
 * Advance the engine one frame. No allocation.
 * `spec.gearSpeeds` must be filled via `gearTopSpeeds` (done in `prepareEngine`).
 */
export function stepEngine(st: EngineState, spec: EngineSpec, input: EngineInput, dt: number): void {
  const idle = spec.idleRpm;
  const redline = spec.redlineRpm;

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
    if (st.crankTimer >= spec.crankTime) {
      st.mode = 'run';
      st.flare = idle * 1.9;
      st.rpm = idle * 0.9;
      st.gear = 0;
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

  const speed = Math.abs(input.vFwd);
  const gears = st.gearSpeeds;
  const nGears = gears.length;
  const throttle = input.throttle;

  // Timers
  if (st.shiftTimer > 0) st.shiftTimer = Math.max(0, st.shiftTimer - dt);
  if (st.limiterTimer > 0) st.limiterTimer = Math.max(0, st.limiterTimer - dt);

  // Engine load: throttle cut during shifts and at the limiter
  const effThrottle = st.shiftTimer > 0 || st.limiterTimer > 0 ? 0 : throttle;
  st.load = approach(st.load, effThrottle, effThrottle > st.load ? 14 : 7, dt);

  // Gear: broken / immobile cars free-rev in neutral; reverse when rolling backwards
  if (input.broken || nGears === 0) {
    st.gear = 0;
  } else if (input.vFwd < -0.3) {
    st.gear = -1;
  } else if (st.gear <= 0) {
    st.gear = speed > 0.2 || throttle > 0 ? 1 : 0;
  }

  let target: number;
  let engaged = false;
  if (st.gear === 0) {
    // Neutral: free revving
    target = idle + st.load * (spec.limiterRpm + 200 - idle);
  } else if (spec.gearbox === 'cvt' && st.gear > 0) {
    // CVT: rpm parks at a load-dependent pitch and only creeps up with speed
    const vTop = gears[nGears - 1] || 18;
    const speedFrac = Math.min(1, speed / vTop);
    target = idle * 1.1 + st.load * (0.5 * redline - idle) + speedFrac * redline * (0.12 + 0.3 * st.load);
    engaged = speed > 1;
  } else {
    const gIdx = st.gear === -1 ? 0 : st.gear - 1;
    const wheelRpm = (speed / gears[gIdx]) * redline;
    // Automatic shifter for the forward gears
    if (st.gear > 0 && st.shiftTimer === 0) {
      // Shift points follow the driver's pedal, not the (cut) engine load, or a shift would chain
      const upAt = redline * (0.5 + 0.42 * throttle);
      const downAt = redline * (0.26 + 0.2 * throttle);
      if (st.gear < nGears && wheelRpm > upAt) {
        st.gear++;
        st.shiftTimer = 0.2;
        // Off-throttle bang on hard upshifts for cars that like to pop
        if (st.load > 0.7 && Math.random() < spec.popChance * 0.5) st.pendingPops += 1;
        if (st.boost > 0.5 && spec.turbo > 0) st.pendingBlowOff = 1;
      } else if (st.gear > 1 && wheelRpm < downAt) {
        st.gear--;
        st.shiftTimer = 0.12;
      }
    }
    const gIdx2 = st.gear === -1 ? 0 : st.gear - 1;
    const inGearRpm = (speed / gears[gIdx2]) * redline;
    // Wheelspin / drift: drive wheels turn faster than the ground speed
    const spin = input.driveSlip * st.load * (0.35 + 0.25 * input.clutchKick);
    const slipping = inGearRpm * (1 + spin);
    // Clutch slips below the launch rpm (stand-still throttle, pulling away)
    const clutchRpm = idle + st.load * (0.42 * redline - idle);
    if (slipping >= clutchRpm) {
      target = slipping;
      engaged = true;
    } else {
      target = Math.max(slipping, clutchRpm);
    }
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
    const up = spec.revRate * (0.25 + 0.75 * st.load) * dt;
    const down = (st.rpm * 1.1 + 1800) * dt;
    const d = target - st.rpm;
    st.rpm += d > 0 ? Math.min(d, up) : Math.max(d, -down);
  }

  // Rev limiter: fuel cut bounces the needle
  if (st.rpm >= spec.limiterRpm) {
    st.rpm = spec.limiterRpm - 120;
    st.limiterTimer = 0.07;
  }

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

/** Rev counter reading from road speed alone (works with sound off): same gears and shift points as `stepEngine` */
export function tachoRpm(spec: EngineSpec, gearSpeeds: readonly number[], speed: number, throttle: number): number {
  const idle = spec.idleRpm;
  const n = gearSpeeds.length;
  if (n === 0) return idle;
  if (spec.gearbox === 'cvt') {
    const frac = Math.min(1, speed / gearSpeeds[n - 1]);
    return idle * 1.1 + throttle * (0.5 * spec.redlineRpm - idle) + frac * spec.redlineRpm * (0.12 + 0.3 * throttle);
  }
  const upAt = spec.redlineRpm * (0.5 + 0.42 * throttle);
  let rpm = 0;
  for (let i = 0; i < n; i++) {
    rpm = (speed / gearSpeeds[i]) * spec.redlineRpm;
    if (rpm <= upAt) break;
  }
  // Clutch slip while pulling away
  return Math.min(spec.limiterRpm, Math.max(rpm, idle + throttle * (0.42 * spec.redlineRpm - idle)));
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

import { CarAudioBuffers, startLoop } from './carAudioBuffers';
import { cycleHz, EngineSpec, EngineState, firingHz, firingOrder, vtecShare } from './engineModel';

/**
 * Synthesised engine voice (Web Audio, no samples).
 *
 *   osc (PeriodicWave: one engine cycle, firing-order harmonics + uneven sub-orders)
 *     -> drive gain -> waveshaper (asymmetric tanh = rasp on load)
 *   noise -> bandpass -> AM at firing rate (intake / exhaust breath) ----+
 *     -> lowpass (cutoff follows firing frequency & load) -> body resonances -> burble AM -> level -> out
 *   diesel only: noise -> bandpass (block ring) -> AM by sharp firing pulses (combustion knock) --> out
 *   slow noise -> osc detune (no two combustion cycles are alike, so a held note never sounds static)
 *   starter motor (sawtooth, pulsing with compression) ---------------------------> out
 *   noise -> bandpass -> AM at firing rate (ITB only) (rush of air: turbo, Rotrex, ITB) -----> out
 *   compressor and Rotrex only: osc -> lowpass (whine of the rotors) ---------------> out
 *   one-shots: exhaust bangs (from exhaustPops.ts), two-stroke coughs, blow-off ---------------------------> out
 *
 * `update()` only schedules AudioParam ramps (setTargetAtTime): no allocation per frame.
 */

const waveCache = new WeakMap<EngineSpec, PeriodicWave>();
let shaperCurve: Float32Array<ArrayBuffer> | null = null;

const HARMONICS = 72;

function buildWave(ctx: BaseAudioContext, spec: EngineSpec): PeriodicWave {
  const hit = waveCache.get(spec);
  if (hit) return hit;
  const F = firingOrder(spec);
  const real = new Float32Array(HARMONICS + 1);
  const imag = new Float32Array(HARMONICS + 1);
  for (let k = 1; k <= HARMONICS; k++) {
    const m = k / F;
    let a: number;
    if (k % F === 0) {
      // Firing pulses and their overtones
      a = 1 / Math.pow(m, spec.rolloff);
    } else {
      // Cylinder-to-cylinder differences leak energy into the other engine orders
      a = (spec.uneven * 0.7) / Math.pow(m + 0.6, spec.rolloff);
    }
    if (spec.layout === 'boxer4' && k % 2 === 0 && k % F !== 0) {
      // Unequal-length headers: strong once-per-revolution order ("boxer rumble")
      a += 0.45 / Math.pow(m + 0.3, spec.rolloff);
    }
    if (spec.layout === 'inline6' && k % 3 === 0) {
      // Six-cylinder wail: 1.5 order of the revolution helps the smooth top end
      a *= 1.25;
    }
    if (spec.layout === 'v6' && k % 3 === 0 && k % F !== 0) {
      // Each bank of three has its own pipe: a growl half way below the six-cylinder note
      a += 0.3 / Math.pow(m + 0.4, spec.rolloff);
    }
    if (spec.layout === 'v8' && k % F !== 0) {
      // Cross-plane crank: each bank fires unevenly, so the half orders and the 2nd order burble
      a += (k % 4 === 0 ? 0.26 : k % 2 === 1 ? 0.15 : 0.06) / Math.pow(m + 0.4, spec.rolloff);
    }
    if (spec.layout === 'boxer6' && k % 3 === 0 && k % F !== 0) {
      // Two banks of three with separate headers: a hollow beat below the six-cylinder note
      a += 0.38 / Math.pow(m + 0.4, spec.rolloff);
    }
    if (spec.layout === 'rotary') {
      // Ports open abruptly: hard-edged pulses with loud overtones, plus a rasp between them
      if (k % F !== 0) a += 0.16 / Math.pow(m + 0.4, spec.rolloff);
      else if (m >= 3) a *= 1.4;
    }
    if (spec.layout === 'twoStrokeTwin' && k % F === 0 && (k / F) % 2 === 1) {
      // Ring-ding: odd multiples of the firing order stay loud (thin, buzzy pulse)
      a *= 1.5;
    }
    // Cosine phases line the harmonics up into sharp pressure pulses (like real exhaust pulses)
    real[k] = a;
    imag[k] = 0;
  }
  const wave = ctx.createPeriodicWave(real, imag);
  waveCache.set(spec, wave);
  return wave;
}

/** Combustion knock envelope of a diesel: one short spike per cylinder, none quite alike */
function buildKnockWave(ctx: BaseAudioContext, spec: EngineSpec): PeriodicWave {
  const F = firingOrder(spec);
  const real = new Float32Array(HARMONICS + 1);
  const imag = new Float32Array(HARMONICS + 1);
  for (let k = 1; k <= HARMONICS; k++) real[k] = (k % F === 0 ? 1 : 0.16) * Math.exp(-k / (F * 7));
  return ctx.createPeriodicWave(real, imag);
}

function getShaperCurve(): Float32Array<ArrayBuffer> {
  if (shaperCurve) return shaperCurve;
  const n = 2048;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    // Asymmetric soft clip: even harmonics, a "chrapliwy" exhaust edge when driven hard
    c[i] = x >= 0 ? Math.tanh(x * 1.6) : Math.tanh(x * 1.15) * 0.88;
  }
  shaperCurve = c;
  return c;
}

const TAU = 0.03;

/**
 * Soft limiter for the sum of all cars: untouched up to 0.6, then bends towards 1, so a straight-piped
 * convoy never clips. (A DynamicsCompressor would add delay and make-up gain.)
 */
export function createCarMix(ctx: BaseAudioContext, out: AudioNode): GainNode {
  const RANGE = 4;
  const KNEE = 0.6;
  const n = 4097;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * RANGE;
    const a = Math.abs(x);
    curve[i] = a <= KNEE ? x : Math.sign(x) * (KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE)));
  }
  const mix = ctx.createGain();
  mix.gain.value = 1 / RANGE;
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve;
  mix.connect(shaper);
  shaper.connect(out);
  return mix;
}

export class EngineVoice {
  readonly out: GainNode;
  private readonly ctx: AudioContext;
  private readonly buffers: CarAudioBuffers;
  private readonly osc: OscillatorNode;
  private readonly drive: GainNode;
  private readonly shaper: WaveShaperNode;
  private readonly lp: BiquadFilterNode;
  private readonly bodyLow: BiquadFilterNode;
  private readonly bodyHigh: BiquadFilterNode;
  private readonly jitterDepth: GainNode;
  private readonly burbleAm: GainNode;
  private readonly burbleOsc: OscillatorNode;
  private readonly burbleDepth: GainNode;
  private readonly level: GainNode;
  private readonly noiseBp: BiquadFilterNode;
  private readonly noiseAm: GainNode;
  private readonly noiseAmOsc: OscillatorNode;
  private readonly noiseAmDepth: GainNode;
  private readonly noiseGain: GainNode;
  private readonly starterOsc: OscillatorNode;
  private readonly starterAm: GainNode;
  private readonly starterAmOsc: OscillatorNode;
  private readonly starterGain: GainNode;
  private readonly rushBp: BiquadFilterNode;
  private readonly rushGain: GainNode;
  private readonly rushAmDepth: GainNode;
  /** Rotor whine, built only when a car with a compressor plays on this voice */
  private whineOsc: OscillatorNode | null = null;
  private whineLp: BiquadFilterNode | null = null;
  private whineGain: GainNode | null = null;
  /** Diesel knock, built only when a diesel plays on this voice */
  private knockOsc: OscillatorNode | null = null;
  private knockGain: GainNode | null = null;
  private spec: EngineSpec | null = null;
  private lastVent = -1;
  /** Last values pushed to the graph (debug / tests) */
  readonly debug = { level: 0, freq: 0, firing: 0, cutoff: 0, drive: 0, noise: 0, starter: 0, rush: 0, whine: 0, knock: 0 };

  constructor(ctx: AudioContext, buffers: CarAudioBuffers) {
    this.ctx = ctx;
    this.buffers = buffers;
    this.out = ctx.createGain();

    this.osc = ctx.createOscillator();
    this.osc.frequency.value = 10;
    this.drive = ctx.createGain();
    this.drive.gain.value = 0.6;
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = getShaperCurve();
    this.shaper.oversample = '2x';
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 800;
    this.lp.Q.value = 0.8;
    this.bodyLow = ctx.createBiquadFilter();
    this.bodyLow.type = 'peaking';
    this.bodyLow.Q.value = 1.3;
    this.bodyLow.gain.value = 7;
    this.bodyHigh = ctx.createBiquadFilter();
    this.bodyHigh.type = 'peaking';
    this.bodyHigh.Q.value = 1.6;
    this.bodyHigh.gain.value = 5;
    const jitter = startLoop(ctx, buffers.white);
    // Slowed-down noise, then smoothed: a random walk of a few Hz
    jitter.playbackRate.value = 0.02;
    const jitterLp = ctx.createBiquadFilter();
    jitterLp.type = 'lowpass';
    jitterLp.frequency.value = 25;
    this.jitterDepth = ctx.createGain();
    this.jitterDepth.gain.value = 0;
    jitter.connect(jitterLp);
    jitterLp.connect(this.jitterDepth);
    this.jitterDepth.connect(this.osc.detune);
    this.burbleAm = ctx.createGain();
    this.burbleAm.gain.value = 1;
    this.burbleOsc = ctx.createOscillator();
    this.burbleOsc.type = 'sine';
    this.burbleOsc.frequency.value = 10;
    this.burbleDepth = ctx.createGain();
    this.burbleDepth.gain.value = 0;
    this.level = ctx.createGain();
    this.level.gain.value = 0;

    this.osc.connect(this.drive);
    this.drive.connect(this.shaper);
    this.shaper.connect(this.lp);
    this.lp.connect(this.bodyLow);
    this.bodyLow.connect(this.bodyHigh);
    this.bodyHigh.connect(this.burbleAm);
    this.burbleOsc.connect(this.burbleDepth);
    this.burbleDepth.connect(this.burbleAm.gain);
    this.burbleAm.connect(this.level);
    this.level.connect(this.out);

    // Breath: noise band around the exhaust note, chopped at the firing rate
    const noise = startLoop(ctx, buffers.white);
    this.noiseBp = ctx.createBiquadFilter();
    this.noiseBp.type = 'bandpass';
    this.noiseBp.frequency.value = 400;
    this.noiseBp.Q.value = 0.9;
    this.noiseAm = ctx.createGain();
    this.noiseAm.gain.value = 0.5;
    this.noiseAmOsc = ctx.createOscillator();
    this.noiseAmOsc.frequency.value = 30;
    this.noiseAmDepth = ctx.createGain();
    this.noiseAmDepth.gain.value = 0.5;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    noise.connect(this.noiseBp);
    this.noiseBp.connect(this.noiseAm);
    this.noiseAmOsc.connect(this.noiseAmDepth);
    this.noiseAmDepth.connect(this.noiseAm.gain);
    this.noiseAm.connect(this.noiseGain);
    this.noiseGain.connect(this.lp);

    // Starter motor: geared whine pulsing with each compression stroke
    this.starterOsc = ctx.createOscillator();
    this.starterOsc.type = 'sawtooth';
    this.starterOsc.frequency.value = 145;
    const starterLp = ctx.createBiquadFilter();
    starterLp.type = 'lowpass';
    starterLp.frequency.value = 1300;
    this.starterAm = ctx.createGain();
    this.starterAm.gain.value = 0.55;
    this.starterAmOsc = ctx.createOscillator();
    this.starterAmOsc.frequency.value = 7;
    const starterAmDepth = ctx.createGain();
    starterAmDepth.gain.value = 0.45;
    this.starterGain = ctx.createGain();
    this.starterGain.gain.value = 0;
    this.starterOsc.connect(starterLp);
    starterLp.connect(this.starterAm);
    this.starterAmOsc.connect(starterAmDepth);
    starterAmDepth.connect(this.starterAm.gain);
    this.starterAm.connect(this.starterGain);
    this.starterGain.connect(this.out);

    // Air rushing into a turbo, a Rotrex or open throttle bodies (silent without them)
    this.rushBp = ctx.createBiquadFilter();
    this.rushBp.type = 'bandpass';
    this.rushBp.frequency.value = 700;
    this.rushBp.Q.value = 2.2;
    this.rushGain = ctx.createGain();
    this.rushGain.gain.value = 0;
    noise.connect(this.rushBp);
    this.rushBp.connect(this.rushGain);
    this.rushGain.connect(this.out);
    this.rushAmDepth = ctx.createGain();
    this.rushAmDepth.gain.value = 0;
    this.noiseAmOsc.connect(this.rushAmDepth);
    this.rushAmDepth.connect(this.rushGain.gain);

    const t = ctx.currentTime;
    this.osc.start(t);
    this.burbleOsc.start(t);
    this.noiseAmOsc.start(t);
    this.starterOsc.start(t);
    this.starterAmOsc.start(t);
  }

  /** Switch engine character (on car change). */
  setSpec(spec: EngineSpec): void {
    if (this.spec === spec) return;
    this.spec = spec;
    this.osc.setPeriodicWave(buildWave(this.ctx, spec));
    if (spec.clatter > 0) this.setUpKnock(spec);
    if (spec.blower > 0 || spec.rotrex > 0) this.setUpWhine(spec);
    this.rushBp.Q.value = spec.itb > 0 ? 0.8 : 2.2;
    this.bodyLow.frequency.setTargetAtTime(spec.bodyHz, this.ctx.currentTime, 0.05);
    this.bodyHigh.frequency.setTargetAtTime(spec.bodyHz * 4.3, this.ctx.currentTime, 0.05);
  }

  private setUpWhine(spec: EngineSpec): void {
    const ctx = this.ctx;
    if (!this.whineOsc) {
      this.whineOsc = ctx.createOscillator();
      this.whineOsc.frequency.value = 100;
      this.whineLp = ctx.createBiquadFilter();
      this.whineLp.type = 'lowpass';
      this.whineLp.frequency.value = 800;
      this.whineGain = ctx.createGain();
      this.whineGain.gain.value = 0;
      this.jitterDepth.connect(this.whineOsc.detune);
      this.whineOsc.connect(this.whineLp);
      this.whineLp.connect(this.whineGain);
      this.whineGain.connect(this.out);
      this.whineOsc.start(ctx.currentTime);
    }
    // Lobes of a Roots blower bite the air; the planetary drive of a Rotrex runs smooth
    this.whineOsc.type = spec.blower > 0 ? 'sawtooth' : 'sine';
  }

  private setUpKnock(spec: EngineSpec): void {
    const ctx = this.ctx;
    if (!this.knockOsc) {
      const noise = startLoop(ctx, this.buffers.white);
      const ring = ctx.createBiquadFilter();
      ring.type = 'bandpass';
      ring.frequency.value = 2100;
      ring.Q.value = 1.1;
      const am = ctx.createGain();
      am.gain.value = 0.06;
      this.knockOsc = ctx.createOscillator();
      this.knockOsc.frequency.value = 10;
      this.knockGain = ctx.createGain();
      this.knockGain.gain.value = 0;
      noise.connect(ring);
      ring.connect(am);
      this.knockOsc.connect(am.gain);
      am.connect(this.knockGain);
      this.knockGain.connect(this.out);
      this.knockOsc.start(ctx.currentTime);
    }
    this.knockOsc.setPeriodicWave(buildKnockWave(ctx, spec));
  }

  /** Push the engine state into the graph. */
  update(st: EngineState): void {
    const spec = this.spec;
    if (!spec) return;
    const t = this.ctx.currentTime;
    if (!Number.isFinite(t)) return;
    const rpm = Number.isFinite(st.rpm) ? Math.max(0, st.rpm) : 0;
    const load = Number.isFinite(st.load) ? Math.max(0, Math.min(1, st.load)) : 0;
    const boost = Number.isFinite(st.boost) ? Math.max(0, Math.min(1.5, st.boost)) : 0;
    const rpmFrac = Math.min(1, rpm / Math.max(1, spec.redlineRpm));
    const cycle = Math.max(1, cycleHz(spec, rpm));
    const firing = Math.max(1, firingHz(spec, rpm));
    const cranking = st.mode === 'crank';

    // Running factor: fades the combustion sound in as the engine catches and out as it stops
    const runF = st.mode === 'run' ? 1 : Math.min(1, Math.max(0, (rpm - 250) / Math.max(1, spec.idleRpm * 0.7)));
    // The second cam profile of a VTEC: louder, harder and brighter at once
    const cam = vtecShare(spec, rpm) * (0.35 + 0.65 * load);
    // Engine braking: quieter than on the gas, but clearly there
    const overrunGain = st.overrun ? 1.35 : 1;
    const level =
      (st.ignitionCut ? 0.12 : 1) * spec.volume * 0.32 * runF * overrunGain * (0.42 + 0.58 * load) * (0.6 + 0.55 * rpmFrac) * (1 + 0.22 * cam);
    const drive = 0.45 + spec.rasp * (0.25 + 2.6 * load) + (st.overrun ? spec.rasp * 0.5 : 0) + 0.55 * cam;
    const cutoff = Math.min(
      9500,
      // Floor keeps the idle audible on small speakers (fundamental is often < 40 Hz)
      Math.max(380 + 500 * load, firing * spec.brightness * (0.4 + 1.0 * load + 0.25 * rpmFrac) * (1 + 0.45 * cam))
    );
    const noise = (st.ignitionCut ? 0.25 : 1) * spec.breath * runF * (0.08 + 0.5 * load + (st.overrun ? 0.4 : 0)) * (0.4 + 0.6 * rpmFrac) * (1 + 0.5 * cam);

    if (!Number.isFinite(cycle) || !Number.isFinite(firing) || !Number.isFinite(level) || !Number.isFinite(cutoff)) {
      return;
    }

    // Hard limiter: the cuts are only ~35 ms long, so the note has to stop and start at once
    const gate = st.onLimiter ? 0.004 : TAU;
    this.osc.frequency.setTargetAtTime(cycle, t, 0.012);
    // Wankel at idle: exhaust gas left in the chamber spoils every few combustions ("brap ... brap")
    const lope = spec.layout === 'rotary' ? Math.max(0, 1 - Math.max(0, rpm - spec.idleRpm) / 1600) * (1 - 0.7 * load) * runF : 0;
    this.burbleOsc.frequency.setTargetAtTime(firing * (lope > 0 ? 0.14 : 0.5), t, 0.02);
    this.noiseAmOsc.frequency.setTargetAtTime(firing, t, 0.012);
    this.noiseBp.frequency.setTargetAtTime(Math.min(6000, firing * 3.2 + 180), t, TAU);
    // Closed throttle: uneven, burbling pulses; idle hunts more than a spinning engine
    this.burbleDepth.gain.setTargetAtTime(spec.burble * 0.5 + (st.overrun ? 0.18 : 0) + lope * 0.6, t, 0.05);
    this.jitterDepth.gain.setTargetAtTime((1 - 0.65 * rpmFrac) * (90 + 160 * spec.uneven + 260 * lope), t, 0.1);
    this.drive.gain.setTargetAtTime(drive, t, TAU);
    this.lp.frequency.setTargetAtTime(cutoff, t, TAU);
    this.level.gain.setTargetAtTime(level, t, st.mode === 'off' ? 0.08 : gate);
    this.noiseGain.gain.setTargetAtTime(noise, t, gate);

    // Diesel knock: rattles at idle, hardens under load, gone when the injection cuts on overrun
    const knock =
      spec.clatter * spec.volume * runF * (st.overrun ? 0.12 : 0.55 + 0.75 * load) * (1 - 0.3 * rpmFrac);
    if (this.knockGain && this.knockOsc) {
      this.knockGain.gain.setTargetAtTime(knock, t, TAU);
      this.knockOsc.frequency.setTargetAtTime(cycle, t, 0.012);
    }

    // Starter motor follows the cranking speed
    const starter = cranking ? 0.07 * spec.volume : 0;
    this.starterGain.gain.setTargetAtTime(starter, t, cranking ? 0.02 : 0.06);
    if (cranking) {
      this.starterOsc.frequency.setTargetAtTime(120 + rpm * 0.16, t, 0.05);
      this.starterAmOsc.frequency.setTargetAtTime((rpm / 60) * (spec.cylinders / (spec.strokes === 4 ? 2 : 1)), t, 0.05);
    }

    // Rush of air, only on the gas. Low pitch and a hard cap: a high, steady tone hurts the ears
    const revs2 = rpmFrac * rpmFrac;
    const itb = spec.itb * runF * (st.ignitionCut ? 0.4 : 1) * (0.06 + 0.94 * load) * (0.3 + 0.7 * rpmFrac) * 0.28;
    const rush = itb + Math.min(0.13, (spec.turbo * boost + spec.rotrex * revs2 * 0.6) * load * 0.13);
    const rushHz = spec.itb > 0 ? 420 + 900 * rpmFrac : 650 + (spec.turbo > 0 ? boost : revs2) * 850 + rpmFrac * 200;
    this.rushGain.gain.setTargetAtTime(rush, t, spec.itb > 0 ? TAU : 0.06);
    this.rushAmDepth.gain.setTargetAtTime(itb * 0.85, t, TAU);
    this.rushBp.frequency.setTargetAtTime(Math.min(1700, rushHz), t, 0.1);

    // Rotor whine: geared to the crank, so it follows every blip
    let whine = 0;
    if (this.whineOsc && this.whineLp && this.whineGain) {
      const blower = spec.blower > 0;
      const hz = Math.min(1700, blower ? (rpm / 60) * 11.5 : 350 + 1250 * rpmFrac * Math.sqrt(rpmFrac));
      whine = runF * (blower ? spec.blower * 0.09 * (0.12 + 0.88 * load) * (0.35 + 0.65 * rpmFrac) : spec.rotrex * 0.02 * (0.1 + 0.9 * load) * revs2);
      this.whineOsc.frequency.setTargetAtTime(hz, t, 0.02);
      this.whineLp.frequency.setTargetAtTime(Math.min(2600, hz * 2), t, 0.02);
      this.whineGain.gain.setTargetAtTime(whine, t, 0.04);
    }

    const d = this.debug;
    d.level = level;
    d.freq = cycle;
    d.firing = firing;
    d.cutoff = cutoff;
    d.drive = drive;
    d.noise = noise;
    d.starter = starter;
    d.rush = rush;
    d.whine = whine;
    d.knock = knock;

    // One-shots queued by the model
    if (st.pendingCoughs > 0) {
      const n = Math.min(st.pendingCoughs, 3);
      for (let i = 0; i < n; i++) {
        this.oneShot(this.buffers.cough, t + i * (0.12 + Math.random() * 0.1), 0.35 * spec.volume, 0.85 + Math.random() * 0.3);
      }
      st.pendingCoughs = 0;
    }
    // A gear change and the lift that comes with it are one breath
    if (st.pendingBlowOff > 0 && t - this.lastVent < 0.4) st.pendingBlowOff = 0;
    if (st.pendingBlowOff > 0) {
      this.lastVent = t;
      // Little boost, next to nothing to vent
      const p = Math.min(1, st.pendingBlowOff);
      const gain = p * p * (0.4 + 0.6 * spec.turbo);
      if (spec.blowOff) this.oneShot(this.buffers.blowOff, t, 0.3 * gain, 1.15 - 0.2 * p + Math.random() * 0.06);
      else this.oneShot(this.buffers.flutter, t, 1.1 * gain, 1.12 - 0.17 * p + Math.random() * 0.06);
      st.pendingBlowOff = 0;
    }
  }

  /** Exhaust bang `delay` seconds from now */
  pop(delay: number, strength: number, rate: number): void {
    if (this.spec) this.oneShot(this.buffers.pop, this.ctx.currentTime + delay, 0.6 * strength * this.spec.volume, rate);
  }

  /** Rare event sound (pop, cough, blow-off): the only nodes created after construction. */
  private oneShot(buffer: AudioBuffer, when: number, gain: number, rate: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.out);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    src.start(when);
  }
}

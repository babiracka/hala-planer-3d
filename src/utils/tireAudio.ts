import { CarAudioBuffers, startLoop } from './carAudioBuffers';
import type { ImpactMaterial } from './driftPhysics';
import { Surface } from './surfaces';

/**
 * Tire voice: what the 4 contact patches sound like on the ground under them.
 *
 *  - squeal  (asphalt, concrete, paving, epoxy hall floor): two resonant noise bands + a wobbling
 *            tone, pitch rises with slip; the hall floor squeaks higher and louder,
 *  - crunch  (gravel): looped crackle sped up with wheel speed, loud when sliding,
 *  - swish   (grass): muffled low noise,
 *  - roll    (all): brown-noise road roar rising with speed, paving joints rattle it,
 *  - impact  one-shot on wall / car hits.
 */

export interface TireInput {
  /** Ground speed (m/s) */
  speed: number;
  /** Max wheel slip 0..1 (rear / front, includes handbrake and wheelspin) */
  slip: number;
  /** Slip angle (deg) */
  slipAngleDeg: number;
  isDrifting: boolean;
  /** Surface under FL, FR, RL, RR */
  wheels: ArrayLike<Surface>;
  /** Lowered car underbody scrape intensity on speed bumps (0..1) */
  scrape?: number;
  /** Air rushing past the driver's own car (m/s); missing = not heard */
  wind?: number;
  /** 0..1: how deep in the wake of another car, where the air is quiet but gusty */
  draft?: number;
}

interface SurfaceSound {
  /** Squeal loudness & pitch multiplier (0 = loose ground, no squeal) */
  squeal: number;
  squealPitch: number;
  crunch: number;
  swish: number;
  /** Rolling roar loudness and brightness */
  roll: number;
  rollBright: number;
  /** Rattle (paving joints) depth */
  rattle: number;
}

const SURFACE_SOUND: Record<Surface, SurfaceSound> = {
  [Surface.HallFloor]: { squeal: 1.15, squealPitch: 1.35, crunch: 0, swish: 0, roll: 0.35, rollBright: 1.4, rattle: 0 },
  [Surface.Concrete]: { squeal: 0.9, squealPitch: 1.05, crunch: 0, swish: 0, roll: 0.6, rollBright: 1.1, rattle: 0.08 },
  [Surface.Asphalt]: { squeal: 1.0, squealPitch: 0.95, crunch: 0, swish: 0, roll: 0.7, rollBright: 1.0, rattle: 0 },
  [Surface.Paving]: { squeal: 0.7, squealPitch: 1.0, crunch: 0, swish: 0, roll: 0.9, rollBright: 1.2, rattle: 0.6 },
  [Surface.Gravel]: { squeal: 0, squealPitch: 1, crunch: 1, swish: 0.15, roll: 0.85, rollBright: 0.8, rattle: 0.25 },
  [Surface.Grass]: { squeal: 0, squealPitch: 1, crunch: 0.05, swish: 1, roll: 0.35, rollBright: 0.45, rattle: 0.1 },
  [Surface.Kerb]: { squeal: 0.72, squealPitch: 0.86, crunch: 0.22, swish: 0, roll: 1.55, rollBright: 1.4, rattle: 2.1 },
  [Surface.Setts]: { squeal: 0.6, squealPitch: 0.95, crunch: 0, swish: 0, roll: 1.15, rollBright: 1.05, rattle: 1.0 },
  [Surface.GravelRoad]: { squeal: 0, squealPitch: 1, crunch: 0.85, swish: 0.1, roll: 0.9, rollBright: 0.8, rattle: 0.2 },
  [Surface.CyclePath]: { squeal: 1.0, squealPitch: 0.95, crunch: 0, swish: 0, roll: 0.7, rollBright: 1.0, rattle: 0 },
  [Surface.Sidewalk]: { squeal: 0.7, squealPitch: 1.0, crunch: 0, swish: 0, roll: 0.9, rollBright: 1.2, rattle: 0.6 },
  [Surface.Dirt]: { squeal: 0, squealPitch: 1, crunch: 0.4, swish: 0.3, roll: 0.7, rollBright: 0.6, rattle: 0.2 },
  [Surface.Mud]: { squeal: 0, squealPitch: 1, crunch: 0, swish: 1.3, roll: 0.4, rollBright: 0.35, rattle: 0.05 },
  [Surface.Sand]: { squeal: 0, squealPitch: 1, crunch: 0.3, swish: 1, roll: 0.4, rollBright: 0.5, rattle: 0 },
  [Surface.Water]: { squeal: 0, squealPitch: 1, crunch: 0, swish: 1.8, roll: 0.3, rollBright: 0.6, rattle: 0.1 },
};

const TAU = 0.04;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Loudness of the wind at full speed, next to 0.26 of the rolling roar */
const WIND_LOUDNESS = 0.3;

export class TireVoice {
  readonly out: GainNode;
  private readonly ctx: AudioContext;
  private readonly buffers: CarAudioBuffers;
  private readonly squealBp1: BiquadFilterNode;
  private readonly squealBp2: BiquadFilterNode;
  private readonly squealTone: OscillatorNode;
  private readonly squealVib: OscillatorNode;
  private readonly squealVibDepth: GainNode;
  private readonly squealGain: GainNode;
  private readonly crunchSrc: AudioBufferSourceNode;
  private readonly crunchGain: GainNode;
  private readonly swishLp: BiquadFilterNode;
  private readonly swishGain: GainNode;
  private readonly rollLp: BiquadFilterNode;
  private readonly rollAm: GainNode;
  private readonly rattleOsc: OscillatorNode;
  private readonly rattleDepth: GainNode;
  private readonly rollGain: GainNode;
  private readonly kerbOsc: OscillatorNode;
  private readonly kerbLp: BiquadFilterNode;
  private readonly kerbGain: GainNode;
  private readonly scrapeSrc: AudioBufferSourceNode;
  private readonly scrapeBp: BiquadFilterNode;
  private readonly scrapeOsc: OscillatorNode;
  private readonly scrapeGain: GainNode;
  private readonly windBp: BiquadFilterNode;
  private readonly windGain: GainNode;
  private gust = 0;
  private wobble = Math.random() * 10;
  readonly debug = { squeal: 0, squealFreq: 0, crunch: 0, swish: 0, roll: 0, rollCutoff: 0, wind: 0, surface: 'hard' as string };

  constructor(ctx: AudioContext, buffers: CarAudioBuffers) {
    this.ctx = ctx;
    this.buffers = buffers;
    this.out = ctx.createGain();

    // --- squeal ---
    const squealNoise = startLoop(ctx, buffers.white);
    this.squealBp1 = ctx.createBiquadFilter();
    this.squealBp1.type = 'bandpass';
    this.squealBp1.frequency.value = 900;
    this.squealBp1.Q.value = 14;
    this.squealBp2 = ctx.createBiquadFilter();
    this.squealBp2.type = 'bandpass';
    this.squealBp2.frequency.value = 1900;
    this.squealBp2.Q.value = 18;
    this.squealTone = ctx.createOscillator();
    this.squealTone.type = 'triangle';
    this.squealTone.frequency.value = 900;
    this.squealVib = ctx.createOscillator();
    this.squealVib.frequency.value = 7.3;
    this.squealVibDepth = ctx.createGain();
    this.squealVibDepth.gain.value = 30;
    const toneGain = ctx.createGain();
    toneGain.gain.value = 0.07;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    squealNoise.connect(this.squealBp1);
    squealNoise.connect(this.squealBp2);
    this.squealBp1.connect(this.squealGain);
    const bp2Gain = ctx.createGain();
    bp2Gain.gain.value = 0.6;
    this.squealBp2.connect(bp2Gain);
    bp2Gain.connect(this.squealGain);
    this.squealVib.connect(this.squealVibDepth);
    this.squealVibDepth.connect(this.squealTone.frequency);
    this.squealTone.connect(toneGain);
    toneGain.connect(this.squealGain);
    this.squealGain.connect(this.out);

    // --- gravel crunch ---
    this.crunchSrc = startLoop(ctx, buffers.crackle);
    const crunchHp = ctx.createBiquadFilter();
    crunchHp.type = 'highpass';
    crunchHp.frequency.value = 900;
    this.crunchGain = ctx.createGain();
    this.crunchGain.gain.value = 0;
    this.crunchSrc.connect(crunchHp);
    crunchHp.connect(this.crunchGain);
    this.crunchGain.connect(this.out);

    // --- grass swish ---
    const swishNoise = startLoop(ctx, buffers.white);
    this.swishLp = ctx.createBiquadFilter();
    this.swishLp.type = 'lowpass';
    this.swishLp.frequency.value = 450;
    this.swishLp.Q.value = 0.5;
    this.swishGain = ctx.createGain();
    this.swishGain.gain.value = 0;
    swishNoise.connect(this.swishLp);
    this.swishLp.connect(this.swishGain);
    this.swishGain.connect(this.out);

    // --- rolling roar ---
    const rollNoise = startLoop(ctx, buffers.brown);
    this.rollLp = ctx.createBiquadFilter();
    this.rollLp.type = 'lowpass';
    this.rollLp.frequency.value = 200;
    this.rollAm = ctx.createGain();
    this.rollAm.gain.value = 1;
    this.rattleOsc = ctx.createOscillator();
    this.rattleOsc.type = 'square';
    this.rattleOsc.frequency.value = 10;
    this.rattleDepth = ctx.createGain();
    this.rattleDepth.gain.value = 0;
    this.rollGain = ctx.createGain();
    this.rollGain.gain.value = 0;
    rollNoise.connect(this.rollLp);
    this.rollLp.connect(this.rollAm);
    this.rattleOsc.connect(this.rattleDepth);
    this.rattleDepth.connect(this.rollAm.gain);
    this.rollAm.connect(this.rollGain);
    this.rollGain.connect(this.out);

    // --- wind: a broad band of noise, brighter the faster it blows ---
    this.windBp = ctx.createBiquadFilter();
    this.windBp.type = 'bandpass';
    this.windBp.frequency.value = 400;
    this.windBp.Q.value = 0.5;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    startLoop(ctx, buffers.white).connect(this.windBp);
    this.windBp.connect(this.windGain);
    this.windGain.connect(this.out);

    // --- raised FIA kerb rumble strip ("tarka" rhythmic low thump/buzz) ---
    this.kerbOsc = ctx.createOscillator();
    this.kerbOsc.type = 'sawtooth';
    this.kerbOsc.frequency.value = 48;
    this.kerbLp = ctx.createBiquadFilter();
    this.kerbLp.type = 'lowpass';
    this.kerbLp.frequency.value = 230;
    this.kerbLp.Q.value = 2.2;
    this.kerbGain = ctx.createGain();
    this.kerbGain.gain.value = 0;
    this.kerbOsc.connect(this.kerbLp);
    this.kerbLp.connect(this.kerbGain);
    this.kerbGain.connect(this.out);

    // --- lowered underbody speed-bump scrape (metallic grind + asphalt grit) ---
    this.scrapeSrc = startLoop(ctx, buffers.crackle);
    this.scrapeBp = ctx.createBiquadFilter();
    this.scrapeBp.type = 'bandpass';
    this.scrapeBp.frequency.value = 1450;
    this.scrapeBp.Q.value = 2.2;
    this.scrapeOsc = ctx.createOscillator();
    this.scrapeOsc.type = 'sawtooth';
    this.scrapeOsc.frequency.value = 185;
    const scrapeOscGain = ctx.createGain();
    scrapeOscGain.gain.value = 0.22;
    this.scrapeGain = ctx.createGain();
    this.scrapeGain.gain.value = 0;
    this.scrapeSrc.connect(this.scrapeBp);
    this.scrapeBp.connect(this.scrapeGain);
    this.scrapeOsc.connect(scrapeOscGain);
    scrapeOscGain.connect(this.scrapeBp);
    this.scrapeGain.connect(this.out);

    const t = ctx.currentTime;
    this.squealTone.start(t);
    this.squealVib.start(t);
    this.rattleOsc.start(t);
    this.kerbOsc.start(t);
    this.scrapeOsc.start(t);
  }

  update(input: TireInput, dt: number): void {
    const t = this.ctx.currentTime;
    // Mix of the 4 wheels' surfaces
    let squeal = 0;
    let pitch = 0;
    let crunch = 0;
    let swish = 0;
    let roll = 0;
    let bright = 0;
    let rattle = 0;
    let hardWheels = 0;
    let kerbWheels = 0;
    const w = input.wheels;
    for (let i = 0; i < 4; i++) {
      if (w[i] === Surface.Kerb) kerbWheels++;
      const s = SURFACE_SOUND[w[i] as Surface] ?? SURFACE_SOUND[Surface.Concrete];
      squeal += s.squeal * 0.25;
      if (s.squeal > 0) {
        pitch += s.squealPitch;
        hardWheels++;
      }
      crunch += s.crunch * 0.25;
      swish += s.swish * 0.25;
      roll += s.roll * 0.25;
      bright += s.rollBright * 0.25;
      rattle += s.rattle * 0.25;
    }
    pitch = hardWheels > 0 ? pitch / hardWheels : 1;

    const speed = Number.isFinite(input.speed) ? Math.max(0, input.speed) : 0;
    const rawSlip = Number.isFinite(input.slip) ? Math.max(0, input.slip) : 0;
    const rawSlipAngle = Number.isFinite(input.slipAngleDeg) ? Math.max(0, input.slipAngleDeg) : 0;
    const speedF = Math.min(1, speed / 16);
    // Slide intensity: wheel slip, plus the slip angle itself while really sideways
    const slide = Math.max(
      smoothstep(0.12, 0.75, rawSlip),
      input.isDrifting ? smoothstep(6, 25, rawSlipAngle) : 0
    );
    const moving = smoothstep(0.4, 3, speed);

    // Squeal: needs grippy ground, slip and some speed (a burnout squeals at standstill too)
    const squealAmt = squeal * slide * Math.max(moving, rawSlip > 0.6 ? 0.6 : 0);
    this.wobble += dt * (2 + slide * 5);
    const wob = Math.sin(this.wobble * 3.1) * 0.03 + Math.sin(this.wobble * 7.7) * 0.02;
    const squealFreq = (720 + slide * 380 + speedF * 160) * pitch * (1 + wob);
    const squealGain = squealAmt * 0.22;

    // Gravel crunch grows with speed and much more when sliding
    const crunchGain = crunch * (moving * (0.05 + 0.18 * speedF) + slide * 0.28);
    // Grass: muffled swish
    const swishGain = swish * (moving * (0.05 + 0.12 * speedF) + slide * 0.12);
    // Rolling roar
    const rollGain = roll * moving * (0.04 + 0.22 * speedF);
    const rollCutoff = (140 + speed * 38) * bright;

    this.squealGain.gain.setTargetAtTime(squealGain, t, squealGain > this.debug.squeal ? 0.03 : 0.08);
    this.squealBp1.frequency.setTargetAtTime(squealFreq, t, TAU);
    this.squealBp2.frequency.setTargetAtTime(squealFreq * 2.08, t, TAU);
    this.squealTone.frequency.setTargetAtTime(squealFreq, t, TAU);
    this.squealVib.frequency.setTargetAtTime(6 + slide * 4, t, 0.1);
    this.crunchGain.gain.setTargetAtTime(crunchGain, t, TAU);
    this.crunchSrc.playbackRate.setTargetAtTime(0.55 + speedF * 0.9 + slide * 0.4, t, 0.1);
    this.swishGain.gain.setTargetAtTime(swishGain, t, TAU);
    this.swishLp.frequency.setTargetAtTime(280 + speedF * 450, t, 0.1);
    this.rollGain.gain.setTargetAtTime(rollGain, t, 0.06);
    this.rollLp.frequency.setTargetAtTime(rollCutoff, t, 0.06);
    // Joints every ~0.5 m: rattle rate follows the speed
    this.rattleOsc.frequency.setTargetAtTime(Math.max(1, speed * 2.2), t, 0.1);
    this.rattleDepth.gain.setTargetAtTime(rattle * 0.45, t, 0.1);

    // Wind: silent in town, loud on the motorway; it drops and flutters behind another car
    const wind = Number.isFinite(input.wind) ? Math.max(0, input.wind!) : 0;
    const draft = Number.isFinite(input.draft) ? Math.min(1, Math.max(0, input.draft!)) : 0;
    const windF = smoothstep(14, 65, wind);
    this.gust += dt * (9 + 5 * Math.sin(this.wobble));
    const flutter = 1 + draft * 0.35 * Math.sin(this.gust);
    const windGain = windF * WIND_LOUDNESS * (1 - 0.7 * draft) * flutter;
    this.windGain.gain.setTargetAtTime(windGain, t, 0.06);
    this.windBp.frequency.setTargetAtTime((350 + wind * 14) * (1 - 0.4 * draft), t, 0.1);

    // Raised FIA kerb rumble: pitch & intensity scale with speed and wheels on the kerb
    const kerbAmt = kerbWheels > 0 ? (0.45 + kerbWheels * 0.14) * moving : 0;
    const kerbGain = kerbAmt * (0.12 + 0.16 * speedF);
    const kerbFreq = 26 + Math.min(82, speed * 3.6);
    this.kerbOsc.frequency.setTargetAtTime(kerbFreq, t, 0.04);
    this.kerbLp.frequency.setTargetAtTime(160 + speed * 14, t, 0.05);
    this.kerbGain.gain.setTargetAtTime(kerbGain, t, 0.025);

    // Underbody metallic scrape over speed bumps (lowered cars)
    const scrapeAmt = Number.isFinite(input.scrape) ? Math.min(1, Math.max(0, input.scrape!)) : 0;
    this.scrapeGain.gain.setTargetAtTime(scrapeAmt * 0.42, t, scrapeAmt > 0.05 ? 0.018 : 0.06);
    this.scrapeBp.frequency.setTargetAtTime(1150 + speedF * 1100, t, 0.04);
    this.scrapeSrc.playbackRate.setTargetAtTime(0.85 + speedF * 1.1, t, 0.05);
    this.scrapeOsc.frequency.setTargetAtTime(150 + speedF * 130, t, 0.05);

    const d = this.debug;
    d.squeal = squealGain;
    d.squealFreq = squealFreq;
    d.crunch = crunchGain;
    d.swish = swishGain;
    d.roll = rollGain;
    d.rollCutoff = rollCutoff;
    d.wind = windGain;
    d.surface = crunch > 0.4 ? 'gravel' : swish > 0.4 ? 'grass' : 'hard';
  }

  /** Silence everything (car parked / voice released). */
  mute(): void {
    const t = this.ctx.currentTime;
    this.squealGain.gain.setTargetAtTime(0, t, 0.05);
    this.crunchGain.gain.setTargetAtTime(0, t, 0.05);
    this.swishGain.gain.setTargetAtTime(0, t, 0.05);
    this.rollGain.gain.setTargetAtTime(0, t, 0.05);
    this.kerbGain.gain.setTargetAtTime(0, t, 0.04);
    this.windGain.gain.setTargetAtTime(0, t, 0.05);
    this.scrapeGain.gain.setTargetAtTime(0, t, 0.04);
    this.debug.squeal = 0;
    this.debug.crunch = 0;
    this.debug.swish = 0;
    this.debug.roll = 0;
    this.debug.wind = 0;
  }

  /** Material-aware collision sound, intensity 0..1. */
  impact(intensity: number, kind: ImpactMaterial = 'concrete'): void {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const mag = Math.min(1, Math.max(0.05, Number.isFinite(intensity) ? intensity : 0.3));
    const gainLevel = 0.18 + 0.56 * mag;

    if (kind === 'tire') {
      // Dull, muffled rubbery thud (no metallic ring)
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(112 + Math.random() * 18, t);
      osc.frequency.exponentialRampToValueAtTime(36, t + 0.16);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.001, t);
      og.gain.linearRampToValueAtTime(gainLevel * 0.9, t + 0.01);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      osc.connect(og);
      og.connect(this.out);
      osc.start(t);
      osc.stop(t + 0.21);
      osc.onended = () => {
        osc.disconnect();
        og.disconnect();
      };

      const src = ctx.createBufferSource();
      src.buffer = this.buffers.impact;
      src.playbackRate.value = 0.55 + Math.random() * 0.12;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 185;
      lp.Q.value = 0.7;
      const g = ctx.createGain();
      g.gain.value = gainLevel * 0.65;
      src.connect(lp);
      lp.connect(g);
      g.connect(this.out);
      src.onended = () => {
        src.disconnect();
        lp.disconnect();
        g.disconnect();
      };
      src.start(t);
      return;
    }

    if (kind === 'barrel') {
      // Hollow resonant plastic/metal drum bonk
      const baseFreq = 185 + Math.random() * 35;
      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(baseFreq, t);
      osc1.frequency.exponentialRampToValueAtTime(baseFreq * 0.68, t + 0.22);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(baseFreq * 1.72, t);
      osc2.frequency.exponentialRampToValueAtTime(baseFreq * 1.25, t + 0.16);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 340;
      bp.Q.value = 2.6;

      const og = ctx.createGain();
      og.gain.setValueAtTime(0.001, t);
      og.gain.linearRampToValueAtTime(gainLevel * 0.85, t + 0.006);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

      osc1.connect(bp);
      osc2.connect(bp);
      bp.connect(og);
      og.connect(this.out);
      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + 0.26);
      osc2.stop(t + 0.26);
      osc1.onended = () => {
        osc1.disconnect();
        osc2.disconnect();
        bp.disconnect();
        og.disconnect();
      };

      const src = ctx.createBufferSource();
      src.buffer = this.buffers.impact;
      src.playbackRate.value = 1.15 + Math.random() * 0.2;
      const ng = ctx.createGain();
      ng.gain.value = gainLevel * 0.32;
      src.connect(ng);
      ng.connect(this.out);
      src.onended = () => {
        src.disconnect();
        ng.disconnect();
      };
      src.start(t);
      return;
    }

    if (kind === 'concrete') {
      // Heavy, dry concrete/building thud (damped highs, solid low punch)
      const src = ctx.createBufferSource();
      src.buffer = this.buffers.impact;
      src.playbackRate.value = 0.72 + Math.random() * 0.18;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 380 + mag * 180;
      lp.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.value = gainLevel * 0.95;
      src.connect(lp);
      lp.connect(g);
      g.connect(this.out);
      src.onended = () => {
        src.disconnect();
        lp.disconnect();
        g.disconnect();
      };
      src.start(t);
      return;
    }

    // 'metal': car-to-car sharp metallic crunch + sheet-metal clang
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.impact;
    src.playbackRate.value = 0.95 + Math.random() * 0.28;
    const g = ctx.createGain();
    g.gain.value = gainLevel * 0.85;
    src.connect(g);
    g.connect(this.out);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    src.start(t);

    const clang = ctx.createOscillator();
    clang.type = 'sawtooth';
    clang.frequency.setValueAtTime(780 + Math.random() * 140, t);
    clang.frequency.exponentialRampToValueAtTime(340, t + 0.17);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1650;
    bp.Q.value = 5.5;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.001, t);
    cg.gain.linearRampToValueAtTime(gainLevel * 0.42, t + 0.004);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    clang.connect(bp);
    bp.connect(cg);
    cg.connect(this.out);
    clang.start(t);
    clang.stop(t + 0.2);
    clang.onended = () => {
      clang.disconnect();
      bp.disconnect();
      cg.disconnect();
    };
  }
}

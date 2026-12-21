/**
 * Procedural sample buffers for car sounds, generated once per AudioContext (no files to load).
 * Loops: white / brown noise, gravel crackle. One-shots: exhaust pop, two-stroke cough,
 * collision impact, turbo blow-off.
 */

export interface CarAudioBuffers {
  white: AudioBuffer;
  brown: AudioBuffer;
  crackle: AudioBuffer;
  pop: AudioBuffer;
  cough: AudioBuffer;
  impact: AudioBuffer;
  blowOff: AudioBuffer;
}

const cache = new WeakMap<BaseAudioContext, CarAudioBuffers>();

/** Small deterministic PRNG so every page load sounds the same */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBuffer(ctx: BaseAudioContext, seconds: number, fill: (d: Float32Array, sr: number) => void): AudioBuffer {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(1, Math.max(1, Math.floor(seconds * sr)), sr);
  fill(buf.getChannelData(0), sr);
  return buf;
}

/** Fade loop ends a few ms so looping never clicks */
function fadeEdges(d: Float32Array, sr: number): void {
  const n = Math.min(d.length >> 2, Math.floor(sr * 0.005));
  for (let i = 0; i < n; i++) {
    const g = i / n;
    d[i] *= g;
    d[d.length - 1 - i] *= g;
  }
}

export function getCarAudioBuffers(ctx: BaseAudioContext): CarAudioBuffers {
  const hit = cache.get(ctx);
  if (hit) return hit;
  const rnd = mulberry32(0x5a2d0);

  const white = makeBuffer(ctx, 2, (d) => {
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
  });

  const brown = makeBuffer(ctx, 2, (d) => {
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = (last + 0.02 * (rnd() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    fadeEdges(d, ctx.sampleRate);
  });

  // Gravel: sparse sharp ticks of random size, each a decaying burst of noise
  const crackle = makeBuffer(ctx, 1.5, (d, sr) => {
    let i = 0;
    while (i < d.length) {
      i += Math.floor(sr * (0.002 + rnd() * 0.012));
      const amp = 0.2 + rnd() * 0.8;
      const len = Math.floor(sr * (0.0015 + rnd() * 0.004));
      for (let j = 0; j < len && i + j < d.length; j++) {
        d[i + j] += amp * (rnd() * 2 - 1) * Math.exp(-j / (len * 0.3));
      }
    }
    fadeEdges(d, sr);
  });

  // Exhaust pop: crack of noise over a low thump
  const pop = makeBuffer(ctx, 0.16, (d, sr) => {
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      d[i] =
        (rnd() * 2 - 1) * Math.exp(-t / 0.012) * 0.9 +
        Math.sin(2 * Math.PI * 85 * t) * Math.exp(-t / 0.04) * 0.8;
    }
  });

  // Two-stroke cough: 3 soggy low "puh" pulses
  const cough = makeBuffer(ctx, 0.36, (d, sr) => {
    let lp = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      let env = 0;
      for (let k = 0; k < 3; k++) {
        const tk = t - k * 0.085;
        if (tk >= 0) env += Math.exp(-tk / 0.025) * (1 - k * 0.25);
      }
      lp += 0.08 * ((rnd() * 2 - 1) - lp);
      d[i] = (lp * 3 + Math.sin(2 * Math.PI * 60 * t) * 0.5) * env;
    }
  });

  // Collision: body thump + metallic clank
  const impact = makeBuffer(ctx, 0.5, (d, sr) => {
    let lp = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      lp += 0.15 * ((rnd() * 2 - 1) - lp);
      d[i] =
        Math.sin(2 * Math.PI * (55 + 40 * Math.exp(-t / 0.03)) * t) * Math.exp(-t / 0.12) +
        lp * 1.6 * Math.exp(-t / 0.05) +
        (Math.sin(2 * Math.PI * 1730 * t) + Math.sin(2 * Math.PI * 2390 * t) * 0.7) * 0.18 * Math.exp(-t / 0.09);
    }
  });

  // Turbo blow-off valve: airy "pssh" that swells and fades
  const blowOff = makeBuffer(ctx, 0.45, (d, sr) => {
    let hp = 0;
    let prev = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const n = rnd() * 2 - 1;
      hp = 0.9 * (hp + n - prev);
      prev = n;
      d[i] = hp * Math.min(1, t / 0.02) * Math.exp(-t / 0.14) * 0.7;
    }
  });

  const result = { white, brown, crackle, pop, cough, impact, blowOff };
  cache.set(ctx, result);
  return result;
}

/** Looping source of a buffer, started immediately, with a random start offset. */
export function startLoop(ctx: BaseAudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.start(0, Math.random() * buffer.duration);
  return src;
}

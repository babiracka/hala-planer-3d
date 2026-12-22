/**
 * Procedural sample buffers for car sounds, generated once per AudioContext (no files to load).
 * Loops: white / brown noise, gravel crackle. One-shots: exhaust pop, two-stroke cough,
 * collision impact, turbo blow-off valve and compressor flutter.
 */

export interface CarAudioBuffers {
  white: AudioBuffer;
  brown: AudioBuffer;
  crackle: AudioBuffer;
  pop: AudioBuffer;
  cough: AudioBuffer;
  impact: AudioBuffer;
  blowOff: AudioBuffer;
  flutter: AudioBuffer;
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

  // Blow-off valve: a long "tsuuuu", the hiss gets darker as the pressure runs out
  const blowOff = makeBuffer(ctx, 1.1, (d, sr) => {
    let low = 0;
    let lp = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const n = rnd() * 2 - 1;
      low += 0.08 * (n - low);
      const cutoff = 1300 + 4200 * Math.exp(-t / 0.25);
      lp += (1 - Math.exp((-2 * Math.PI * cutoff) / sr)) * (n - low - lp);
      d[i] = lp * 1.6 * Math.min(1, t / 0.012) * Math.exp(-t / 0.3) * Math.min(1, (1.1 - t) / 0.1);
    }
  });

  // No valve: the air chops its way back through the compressor, "stututu", slower and weaker each time
  const flutter = makeBuffer(ctx, 0.8, (d, sr) => {
    let at = 0;
    for (let k = 0; k < 9; k++) {
      const start = Math.floor(at * sr);
      const amp = Math.pow(0.8, k);
      const len = Math.floor(0.055 * sr);
      let low = 0;
      let lp = 0;
      for (let j = 0; j < len && start + j < d.length; j++) {
        const t = j / sr;
        const n = rnd() * 2 - 1;
        low += 0.05 * (n - low);
        lp += 0.28 * (n - low - lp);
        d[start + j] +=
          amp * Math.min(1, t / 0.003) * Math.exp(-t / 0.014) * (lp * 2 + Math.sin(2 * Math.PI * (210 - 6 * k) * t) * 0.35);
      }
      at += 0.056 + 0.005 * k;
    }
  });

  const result = { white, brown, crackle, pop, cough, impact, blowOff, flutter };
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

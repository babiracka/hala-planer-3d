import { createAudioBus, getAudioContext } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';

/** A slow West Coast beat of our own: fat bass, a snare on two and four and a whining lead. All of it oscillators */
const STEP = 60 / 92 / 4;
/** Semitones from A; a bar of sixteenths each. null = rest */
const _ = null;
const BASS: ReadonlyArray<ReadonlyArray<number | null>> = [
  [0, _, _, 0, _, _, 0, _, _, _, 12, _, 10, _, 7, _],
  [5, _, _, 5, _, _, 5, _, _, _, 3, _, 5, _, 3, _],
  [8, _, _, 8, _, _, 8, _, _, _, 7, _, 8, _, 7, _],
  [7, _, _, 7, _, _, 7, _, 11, _, _, _, 7, _, 2, _],
];
const LEAD: typeof BASS = [
  [24, _, _, _, 27, _, _, _, 31, _, _, 29, _, _, 27, _],
  [29, _, _, _, _, _, 32, _, 29, _, _, _, 27, _, _, _],
  [27, _, _, _, 24, _, _, _, 32, _, _, 31, _, _, 27, _],
  [26, _, _, _, _, _, 23, _, 26, _, _, _, _, _, _, _],
];
const hz = (semi: number): number => 55 * 2 ** (semi / 12);

let bus: GainNode | null = null;
let timer = 0;

export function startMusic(): void {
  stopMusic();
  const ctx = getAudioContext();
  const volume = carAudioBusGain(getCarAudioSettings());
  const out = volume ? createAudioBus(Math.min(1, volume) * 0.4) : null;
  if (!ctx || !out) return;
  bus = out;

  const noise = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const env = (at: number, peak: number, length: number): GainNode => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    g.connect(out);
    return g;
  };
  const tone = (type: OscillatorType, from: number, to: number, at: number, length: number, peak: number): void => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + Math.min(0.09, length));
    o.connect(env(at, peak, length));
    o.start(at);
    o.stop(at + length);
  };
  const hiss = (at: number, length: number, peak: number, above: number): void => {
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    s.buffer = noise;
    f.type = 'highpass';
    f.frequency.value = above;
    s.connect(f).connect(env(at, peak, length));
    s.start(at);
    s.stop(at + length);
  };

  let step = 0;
  let next = ctx.currentTime + 0.1;
  let last = hz(24);
  timer = window.setInterval(() => {
    // Behind after a hidden tab: carry on from now
    if (next < ctx.currentTime) next = ctx.currentTime + 0.05;
    while (next < ctx.currentTime + 0.4) {
      const [bar, i] = [Math.floor(step / 16), step % 16];
      const b = BASS[bar % 4][i];
      if (b !== null) tone('triangle', hz(b), hz(b), next, STEP * 2.6, 0.75);
      // The lead joins after four bars and slides from note to note
      const l = bar >= 4 ? LEAD[bar % 4][i] : null;
      if (l !== null) { tone('sine', last, hz(l + 12), next, STEP * 5, 0.13); last = hz(l + 12); }
      if (i === 0 || i === 7 || i === 10) tone('sine', 130, 42, next, 0.28, 0.9);
      if (i === 4 || i === 12) { hiss(next, 0.17, 0.35, 1400); tone('triangle', 220, 150, next, 0.1, 0.25); }
      if (i % 2 === 0) hiss(next, 0.045, 0.12, 7000);
      step++;
      next += STEP;
    }
  }, 100);
}

export function stopMusic(fade = 0.4): void {
  window.clearInterval(timer);
  const [old, ctx] = [bus, getAudioContext()];
  bus = null;
  if (!old || !ctx) return;
  old.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
  window.setTimeout(() => old.disconnect(), fade * 1000 + 600);
}

function sweep(type: OscillatorType, points: Array<[at: number, hz: number]>, peak: number): void {
  const ctx = getAudioContext();
  const volume = carAudioBusGain(getCarAudioSettings());
  const out = volume ? createAudioBus(Math.min(1, volume) * peak) : null;
  if (!ctx || !out) return;
  const o = ctx.createOscillator();
  o.type = type;
  points.forEach(([at, f], i) => (i ? o.frequency.linearRampToValueAtTime(f, ctx.currentTime + at) : o.frequency.setValueAtTime(f, ctx.currentTime)));
  o.connect(out);
  o.start();
  o.stop(ctx.currentTime + points[points.length - 1][0]);
  o.onended = () => out.disconnect();
}
export const playRing = (): void => sweep('square', [[0, 900], [0.1, 1200], [0.2, 900], [0.3, 1200], [0.4, 900], [0.5, 1200], [0.6, 900]], 0.06);
export const playWhoop = (): void => sweep('sawtooth', [[0, 500], [0.45, 1400], [0.9, 520], [1.3, 1400], [1.8, 480]], 0.07);

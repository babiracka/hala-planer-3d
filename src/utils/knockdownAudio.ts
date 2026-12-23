import { createAudioBus, getAudioContext, isAudioRunning } from './audioContext';
import { carAudioBusGain, getCarAudioSettings } from './carAudioSettings';
import { localPlayerPose } from './playerPresence';

/**
 * Cartoon "BUM - boing ... plask" for a player hit by a car. Synthesised, no samples; follows the
 * car sound switch and volume. All nodes are one-shots that free themselves when they end.
 */

let bus: GainNode | null = null;
let noise: AudioBuffer | null = null;

function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === c.sampleRate) return noise;
  noise = c.createBuffer(1, Math.floor(c.sampleRate * 0.25), c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

function thump(c: AudioContext, out: AudioNode, t: number, from: number, to: number, len: number, gain: number): void {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + len + 0.02);

  const n = c.createBufferSource();
  const f = c.createBiquadFilter();
  const ng = c.createGain();
  n.buffer = noiseBuffer(c);
  f.type = 'lowpass';
  f.frequency.value = 900;
  ng.gain.setValueAtTime(gain * 0.5, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  n.connect(f).connect(ng).connect(out);
  n.start(t);
  n.stop(t + 0.15);
}

function boing(c: AudioContext, out: AudioNode, t: number, gain: number): void {
  const osc = c.createOscillator();
  const lfo = c.createOscillator();
  const depth = c.createGain();
  const g = c.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(170, t);
  osc.frequency.exponentialRampToValueAtTime(430, t + 0.45);
  lfo.frequency.setValueAtTime(26, t);
  lfo.frequency.linearRampToValueAtTime(11, t + 0.5);
  depth.gain.setValueAtTime(90, t);
  depth.gain.linearRampToValueAtTime(15, t + 0.5);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
  lfo.connect(depth).connect(osc.frequency);
  osc.connect(g).connect(out);
  osc.start(t);
  lfo.start(t);
  osc.stop(t + 0.6);
  lfo.stop(t + 0.6);
}

/** `power` = launch speed (m/s), `landS` = when the body first touches the ground (s) */
export function playKnockdownSound(x: number, z: number, power: number, landS: number): void {
  const level = carAudioBusGain(getCarAudioSettings());
  if (level <= 0) return;
  const c = getAudioContext();
  // Suspended context (no gesture yet): scheduled sounds would all fire at once on resume
  if (!c || !isAudioRunning()) return;
  bus ??= createAudioBus(1);
  if (!bus) return;
  const d = localPlayerPose.valid ? Math.hypot(x - localPlayerPose.x, z - localPlayerPose.z) : 0;
  const gain = (level * (0.55 + Math.min(1, power / 11) * 0.45)) / (1 + (d / 9) ** 2);
  if (!(gain > 0.004)) return;
  const t = c.currentTime + 0.01;
  thump(c, bus, t, 170, 42, 0.32, gain);
  boing(c, bus, t + 0.07, gain * 0.45);
  thump(c, bus, t + Math.max(0.2, landS), 120, 50, 0.18, gain * 0.6);
}

/** Rats out of a bin: three short high chirps */
export function playSqueak(x: number, z: number): void {
  const level = carAudioBusGain(getCarAudioSettings());
  if (level <= 0) return;
  const c = getAudioContext();
  if (!c || !isAudioRunning()) return;
  bus ??= createAudioBus(1);
  const d = localPlayerPose.valid ? Math.hypot(x - localPlayerPose.x, z - localPlayerPose.z) : 0;
  const gain = (level * 0.12) / (1 + (d / 9) ** 2);
  if (!bus || !(gain > 0.002)) return;
  for (let k = 0; k < 3; k++) {
    const t = c.currentTime + 0.12 + k * 0.11 + Math.random() * 0.04;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.frequency.setValueAtTime(2300 + Math.random() * 500, t);
    osc.frequency.exponentialRampToValueAtTime(3600, t + 0.07);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(g).connect(bus);
    osc.start(t);
    osc.stop(t + 0.09);
  }
}

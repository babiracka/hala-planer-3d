import { createAudioBus, getAudioContext, isAudioRunning } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';
import type { TransitVehicle } from './transitSim';

/**
 * Sound of the nearest tram or train, synthesised: the rush of the wheels, the hum of the motors, the clatter over the
 * joints, a tram's bell and a train's horn. Follows the volume of the car sounds.
 */
interface Voice { bus: GainNode; rush: GainNode; filter: BiquadFilterNode; hum: GainNode; osc: OscillatorNode; noise: AudioBuffer }
let voice: Voice | null = null;
let current = -1;
let joint = 0;
let nextSignal = 0;
let level = 0;
let playing = false;
let lastCall = 0;
let watchdog = 0;

function getVoice(): Voice | null {
  if (voice) return voice;
  const c = getAudioContext();
  const bus = createAudioBus(1);
  if (!c || !bus) return null;
  const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 300;
  const [rush, hum] = [c.createGain(), c.createGain()];
  rush.gain.value = hum.gain.value = 0;
  src.connect(filter).connect(rush).connect(bus);
  const osc = c.createOscillator();
  osc.type = 'triangle';
  osc.connect(hum).connect(bus);
  src.start();
  osc.start();
  voice = { bus, rush, filter, hum, osc, noise };
  return voice;
}

export function silenceTransit(): void {
  playing = false;
  window.clearInterval(watchdog);
  watchdog = 0;
  const c = getAudioContext();
  if (!voice || !c) return;
  voice.rush.gain.setTargetAtTime(0, c.currentTime, 0.1);
  voice.hum.gain.setTargetAtTime(0, c.currentTime, 0.1);
}

function clack(c: AudioContext, v: Voice, at: number, gain: number, heavy: boolean): void {
  const [src, f, g] = [c.createBufferSource(), c.createBiquadFilter(), c.createGain()];
  src.buffer = v.noise;
  f.type = 'bandpass';
  f.frequency.value = heavy ? 210 : 420;
  f.Q.value = 1.4;
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
  src.connect(f).connect(g).connect(v.bus);
  src.start(at, Math.random());
  src.stop(at + 0.1);
}

function tone(c: AudioContext, v: Voice, at: number, hz: number, type: OscillatorType, gain: number, attack: number, length: number, ring: boolean): void {
  const [osc, g] = [c.createOscillator(), c.createGain()];
  osc.type = type;
  osc.frequency.value = hz;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + attack);
  if (!ring) g.gain.setValueAtTime(gain, at + length * 0.8);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(g).connect(v.bus);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

/** Once per frame with the nearest vehicle, or null. `warn`: somebody is on its track */
export function playTransit(v: TransitVehicle | null, warn: boolean): void {
  if (!v || v.dist > 170) { if (playing) silenceTransit(); return; }
  const volume = carAudioBusGain(getCarAudioSettings());
  const c = getAudioContext();
  if (volume <= 0 || !c || !isAudioRunning()) { if (playing) silenceTransit(); return; }
  const a = getVoice();
  if (!a) return;
  const now = c.currentTime;
  lastCall = performance.now();
  // Frames stop in a hidden tab, timers don't
  if (!playing) { playing = true; watchdog = window.setInterval(() => { if (performance.now() - lastCall > 400) silenceTransit(); }, 300); }
  const heavy = v.kind !== 'tram';
  const speed = v.at.v;
  const fast = Math.min(1, speed / (heavy ? 24 : 11));
  const near = 1 / (1 + (v.dist / (heavy ? 22 : 13)) ** 2);
  level = volume * near;
  a.rush.gain.setTargetAtTime(level * fast * (heavy ? 0.75 : 0.42), now, 0.12);
  a.filter.frequency.setTargetAtTime((heavy ? 240 : 380) + fast * 650, now, 0.15);
  a.hum.gain.setTargetAtTime(level * (0.02 + 0.05 * fast), now, 0.12);
  a.osc.frequency.setTargetAtTime((heavy ? 55 : 95) + speed * (heavy ? 7 : 24), now, 0.1);
  const at = Math.floor(v.at.s / 12.5);
  if (v.key !== current) { current = v.key; joint = at; nextSignal = Math.max(nextSignal, now + 0.3); }
  if (at !== joint) {
    joint = at;
    const gap = Math.min(0.25, 2 / Math.max(3, speed));
    for (const t of [0.01, 0.01 + gap]) clack(c, a, now + t, level * (0.25 + 0.5 * fast), heavy);
  }
  if (!warn || now < nextSignal || level < 0.01) return;
  if (heavy) {
    nextSignal = now + 3.2;
    for (const hz of [311, 370]) tone(c, a, now + 0.02, hz, 'sawtooth', Math.min(0.16, volume * 0.22 * Math.sqrt(near)), 0.06, 1.1, false);
  } else {
    nextSignal = now + 1.5;
    for (let k = 0; k < 4; k++) for (const [hz, g] of [[1180, 0.2], [2950, 0.08]]) tone(c, a, now + 0.02 + k * 0.17, hz, 'sine', volume * g * Math.sqrt(near), 0.004, 0.4, true);
  }
}

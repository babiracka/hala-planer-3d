import { createAudioBus, getAudioContext } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings, subscribeCarAudioSettings } from '../utils/carAudioSettings';

/** The beat of the helicopter's rotor. Goes with the car sounds, like the siren */
const HEARD = 320;
let out: GainNode | null = null;
let volume = 0;
let last = 0;
let watchdog: number | null = null;

function build(): GainNode | null {
  const ctx = getAudioContext();
  const bus = createAudioBus(carAudioBusGain(getCarAudioSettings()));
  if (!ctx || !bus) return null;
  subscribeCarAudioSettings((s) => bus.gain.setTargetAtTime(carAudioBusGain(s), ctx.currentTime, 0.05));
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const noise = ctx.createBufferSource();
  noise.buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noise.buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noise.loop = true;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 260;
  // Every blade that comes by is a thud
  const beat = ctx.createGain();
  beat.gain.value = 0.5;
  const blades = ctx.createOscillator();
  const depth = ctx.createGain();
  blades.type = 'sawtooth';
  blades.frequency.value = 13;
  depth.gain.value = 0.5;
  blades.connect(depth).connect(beat.gain);
  noise.connect(low).connect(beat).connect(gain).connect(bus);
  noise.start();
  blades.start();
  return gain;
}

/** Every frame: metres to the helicopter, Infinity = there is none */
export function setRotor(distance: number): void {
  last = performance.now();
  const next = distance < HEARD ? Math.round(24 * (1 - distance / HEARD) ** 1.5) / 24 : 0;
  if (next === volume) return;
  const ctx = getAudioContext();
  if (next) out ??= build();
  if (!out || !ctx) return;
  volume = next;
  out.gain.setTargetAtTime(next * 0.55, ctx.currentTime, 0.2);
  // Frames stop in a hidden tab, timers don't
  if (next && watchdog === null) watchdog = window.setInterval(() => { if (performance.now() - last > 500) setRotor(Infinity); }, 400);
  else if (!next && watchdog !== null) { window.clearInterval(watchdog); watchdog = null; }
}

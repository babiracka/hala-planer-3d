import { createAudioBus, getAudioContext } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings, subscribeCarAudioSettings } from '../utils/carAudioSettings';

/** One siren, of the closest car that has it on. Goes with the car sounds: their volume, and off with `O` */
const HEARD = 260;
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
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1100;
  filter.Q.value = 0.7;
  filter.connect(gain).connect(bus);
  const tone = ctx.createOscillator();
  tone.type = 'sawtooth';
  tone.frequency.value = 950;
  // Up and down, a little over once in three seconds
  const wail = ctx.createOscillator();
  const depth = ctx.createGain();
  wail.type = 'triangle';
  wail.frequency.value = 0.38;
  depth.gain.value = 360;
  wail.connect(depth).connect(tone.frequency);
  tone.connect(filter);
  tone.start();
  wail.start();
  return gain;
}

/** Every frame: metres to the closest siren, Infinity = there is none */
export function setSiren(distance: number): void {
  last = performance.now();
  const next = distance < HEARD ? Math.round(16 * (1 - distance / HEARD) ** 2) / 16 : 0;
  if (next === volume) return;
  const ctx = getAudioContext();
  if (next) out ??= build();
  if (!out || !ctx) return;
  volume = next;
  out.gain.setTargetAtTime(next * 0.12, ctx.currentTime, 0.15);
  // Frames stop in a hidden tab, timers don't
  if (next && watchdog === null) watchdog = window.setInterval(() => { if (performance.now() - last > 500) setSiren(Infinity); }, 400);
  else if (!next && watchdog !== null) { window.clearInterval(watchdog); watchdog = null; }
}

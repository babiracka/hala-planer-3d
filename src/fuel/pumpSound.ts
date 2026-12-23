import { createAudioBus, getAudioContext } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings, subscribeCarAudioSettings } from '../utils/carAudioSettings';

/** The pump's motor while filling. Goes with the car sounds: their volume, and off with `O` */
let gain: GainNode | null = null;
let on = false;
let last = 0;
let watchdog: number | null = null;

function build(): GainNode | null {
  const ctx = getAudioContext();
  const bus = createAudioBus(carAudioBusGain(getCarAudioSettings()));
  if (!ctx || !bus) return null;
  subscribeCarAudioSettings((s) => bus.gain.setTargetAtTime(carAudioBusGain(s), ctx.currentTime, 0.05));
  const out = ctx.createGain();
  out.gain.value = 0;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 520;
  filter.connect(out).connect(bus);
  for (const [type, hz] of [['sawtooth', 74], ['triangle', 149]] as const) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = hz;
    osc.connect(filter);
    osc.start();
  }
  // Fuel running through the hose: the hum pulses
  const pulse = ctx.createOscillator();
  const depth = ctx.createGain();
  pulse.frequency.value = 9;
  depth.gain.value = 160;
  pulse.connect(depth).connect(filter.frequency);
  pulse.start();
  return out;
}

/** Called every frame while filling */
export function setPumpSound(run: boolean): void {
  last = performance.now();
  if (run === on) return;
  const ctx = getAudioContext();
  if (run) gain ??= build();
  if (!gain || !ctx) return;
  on = run;
  gain.gain.setTargetAtTime(run ? 0.13 : 0, ctx.currentTime, 0.06);
  if (watchdog !== null) window.clearInterval(watchdog);
  // Frames stop in a hidden tab, timers don't
  watchdog = run ? window.setInterval(() => { if (performance.now() - last > 400) setPumpSound(false); }, 300) : null;
}

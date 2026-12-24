import { createAudioBus, getAudioContext } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings, subscribeCarAudioSettings } from '../utils/carAudioSettings';

/** Two endless sounds, the grinder and the alarm: silent until they are given a level. Volume as of the cars */
class Loop {
  private out: GainNode | null = null;
  private level = 0;
  private last = 0;
  private watchdog: number | null = null;
  constructor(private readonly volume: number, private readonly build: (ctx: AudioContext, to: AudioNode) => void) {}

  /** Every frame, 0..1 */
  set(level: number): void {
    this.last = performance.now();
    const next = Math.round(level * level * 20) / 20;
    if (next === this.level) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    if (!this.out) {
      const bus = createAudioBus(carAudioBusGain(getCarAudioSettings()));
      if (!bus) return;
      subscribeCarAudioSettings((s) => bus.gain.setTargetAtTime(carAudioBusGain(s), ctx.currentTime, 0.05));
      this.out = ctx.createGain();
      this.out.gain.value = 0;
      this.out.connect(bus);
      this.build(ctx, this.out);
    }
    this.level = next;
    this.out.gain.setTargetAtTime(next * this.volume, ctx.currentTime, 0.06);
    // Frames stop in a hidden tab, timers don't
    if (next && this.watchdog === null) this.watchdog = window.setInterval(() => { if (performance.now() - this.last > 500) this.set(0); }, 400);
    else if (!next && this.watchdog !== null) { window.clearInterval(this.watchdog); this.watchdog = null; }
  }
}

function tone(ctx: AudioContext, type: OscillatorType, hz: number, to: AudioNode | AudioParam, volume = 1): OscillatorNode {
  const [osc, gain] = [ctx.createOscillator(), ctx.createGain()];
  osc.type = type;
  osc.frequency.value = hz;
  gain.gain.value = volume;
  osc.connect(gain);
  if (to instanceof AudioParam) gain.connect(to);
  else gain.connect(to);
  osc.start();
  return osc;
}

const grinder = new Loop(0.1, (ctx, to) => {
  const noise = ctx.createBufferSource();
  noise.buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noise.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 4200;
  band.Q.value = 1.4;
  noise.connect(band).connect(to);
  noise.start();
  const whine = tone(ctx, 'sawtooth', 620, to, 0.22);
  tone(ctx, 'sine', 5, whine.frequency, 35);
});

/** Two notes in turn, three times a second */
const alarm = new Loop(0.13, (ctx, to) => {
  const horn = tone(ctx, 'square', 760, to, 0.6);
  tone(ctx, 'square', 3, horn.frequency, 170);
});

export const setGrinderSound = (level: number): void => grinder.set(level);
export const setAlarmSound = (level: number): void => alarm.set(level);

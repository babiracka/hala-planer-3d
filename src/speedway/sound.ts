import { createAudioBus, getAudioContext } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';
import { HELMETS } from './heat';

/** Single-cylinder engines on methanol: one harsh oscillator each, at the volume of the car sounds */
interface Voice { osc: OscillatorNode; gain: GainNode; filter: BiquadFilterNode }

export function createSpeedwaySound() {
  let bus: GainNode | null = null;
  let voices: Voice[] = [];
  const begin = (ctx: AudioContext): void => {
    bus = createAudioBus(0);
    if (!bus) return;
    const out = bus;
    voices = HELMETS.map(() => {
      const [osc, filter, gain] = [ctx.createOscillator(), ctx.createBiquadFilter(), ctx.createGain()];
      osc.type = 'sawtooth';
      filter.type = 'lowpass';
      gain.gain.value = 0;
      osc.connect(filter).connect(gain).connect(out);
      osc.start();
      return { osc, filter, gain };
    });
  };
  return {
    set(i: number, distance: number, pace: number, running: boolean): void {
      const ctx = getAudioContext();
      if (!ctx || ctx.state !== 'running') return;
      if (!bus) { if (running) begin(ctx); }
      const v = voices[i];
      if (!bus || !v) return;
      bus.gain.value = carAudioBusGain(getCarAudioSettings());
      const now = ctx.currentTime;
      v.osc.frequency.setTargetAtTime(48 + 95 * pace + i * 3, now, 0.08);
      v.filter.frequency.setTargetAtTime(400 + 1500 * pace, now, 0.08);
      const loud = running ? (0.05 + 0.13 * pace) / (1 + (distance / 18) ** 1.4) : 0;
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setTargetAtTime(loud, now, 0.06);
      // Frames stop in a hidden tab and out of sight: silence by itself
      v.gain.gain.setTargetAtTime(0, now + 0.4, 0.1);
    },
    dispose(): void {
      voices.forEach((v) => { v.osc.stop(); v.gain.disconnect(); });
      bus?.disconnect();
      voices = [];
      bus = null;
    },
  };
}

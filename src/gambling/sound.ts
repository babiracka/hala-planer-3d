import { createAudioBus, getAudioContext } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';

/** Short beeps, at the volume of the car sounds and off with them */
let bus: GainNode | null = null;
export function beep(hz: number, after: number, length: number, volume: number): void {
  const ctx = getAudioContext();
  bus ??= createAudioBus(0);
  if (!ctx || !bus) return;
  bus.gain.value = carAudioBusGain(getCarAudioSettings());
  const at = ctx.currentTime + after;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + length);
  osc.connect(gain).connect(bus);
  osc.start(at);
  osc.stop(at + length);
}
export const clickSound = (): void => beep(900, 0, 0.05, 0.12);
export const loseSound = (): void => { beep(220, 0, 0.18, 0.14); beep(165, 0.14, 0.3, 0.14); };
/** The more times the stake, the longer the tune */
export function winSound(factor: number): void {
  const notes = [523, 659, 784, 1047, 1319, 1568].slice(0, factor >= 25 ? 6 : factor >= 5 ? 4 : 3);
  notes.forEach((hz, i) => beep(hz, i * 0.09, 0.3, 0.16));
}

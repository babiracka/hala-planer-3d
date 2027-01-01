import { createAudioBus, getAudioContext, isAudioRunning } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';

/** Noises of the workbench, synthesised. They follow the car sound switch and volume */
let bus: GainNode | null = null;

function tone(type: OscillatorType, from: number, to: number, gain: number, seconds: number, after = 0): void {
  const level = carAudioBusGain(getCarAudioSettings());
  const c = getAudioContext();
  if (level <= 0 || !c || !isAudioRunning()) return;
  bus ??= createAudioBus(1);
  if (!bus) return;
  const [osc, g, t] = [c.createOscillator(), c.createGain(), c.currentTime + 0.005 + after];
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
  g.gain.setValueAtTime(gain * level, t);
  g.gain.exponentialRampToValueAtTime(0.0005, t + seconds);
  osc.connect(g).connect(bus);
  osc.start(t);
  osc.stop(t + seconds + 0.01);
}

/** The ratchet, higher the more bolts are in: `done` from 0 to 1 */
export function playRatchet(done: number): void {
  for (let i = 0; i < 5; i++) tone('square', 1500 + done * 700, 900, 0.09, 0.018, i * 0.035);
}
/** The last bolt: the torque wrench clicks */
export function playTorque(): void {
  playRatchet(1);
  tone('square', 2600, 1800, 0.16, 0.03, 0.21);
  tone('triangle', 420, 300, 0.2, 0.12, 0.21);
}
export const playSlip = (): void => tone('sawtooth', 220, 90, 0.12, 0.14);
/** Metal on metal: a part goes on, comes off or is put down */
export function playClank(): void {
  tone('triangle', 190, 70, 0.4, 0.14);
  tone('square', 1240, 1180, 0.05, 0.16);
  tone('sine', 2310, 2240, 0.07, 0.25);
}
/** The whole engine is together */
export const playDone = (): void => [392, 523, 659, 784].forEach((f, i) => tone('triangle', f, f, 0.22, 0.3, i * 0.11));
/** A folding roof sets off: the latch lets go, then cloth, or the motors of a hard top */
export function playRoof(hard: boolean): void {
  tone('square', 900, 500, 0.08, 0.05);
  tone('triangle', 240, 110, 0.25, 0.09, 0.03);
  if (!hard) return;
  for (let i = 0; i < 11; i++) tone('sawtooth', 150, 138, 0.035, 0.6, 0.15 + i * 0.38);
}

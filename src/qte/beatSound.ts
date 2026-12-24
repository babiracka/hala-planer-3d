import { createAudioBus, getAudioContext } from '../utils/audioContext';

let bus: GainNode | null = null;

function blip(type: OscillatorType, from: number, to: number, volume: number, seconds: number): void {
  const c = getAudioContext();
  bus ??= createAudioBus(0.5);
  if (!c || !bus || c.state !== 'running') return;
  const [osc, gain, t] = [c.createOscillator(), c.createGain(), c.currentTime];
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
  osc.connect(gain).connect(bus);
  osc.start(t);
  osc.stop(t + seconds);
}

const BASS = [55, 55, 82, 65];

/** A drum on every beat, with a bass line over four of them */
export function playBeat(beat: number): void {
  blip('sine', 140, 45, 0.9, 0.16);
  blip('sawtooth', BASS[((beat % 4) + 4) % 4], BASS[((beat % 4) + 4) % 4] * 0.98, 0.16, 0.3);
  if (beat & 1) blip('square', 1900, 700, 0.1, 0.05);
}

/** `combo`: hits in a row, each a bit higher */
export const playHit = (good: boolean, combo = 0): void => (good ? blip('triangle', 660 * 2 ** (Math.min(combo, 12) / 12), 990 * 2 ** (Math.min(combo, 12) / 12), 0.35, 0.12) : blip('square', 130, 70, 0.2, 0.18));

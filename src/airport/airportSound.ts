import { createAudioBus, getAudioContext, isAudioRunning } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';
import type { Plane } from './flights';

/** Roar of the loudest jet around, synthesised: a low rumble that carries far and the whistle of the fans up close. Follows the volume of the car sounds */
interface Voice { rumble: GainNode; low: BiquadFilterNode; whistle: GainNode; osc: OscillatorNode }
let voice: Voice | null = null;
let playing = false;
let lastCall = 0;
let watchdog = 0;

function getVoice(): Voice | null {
  if (voice) return voice;
  const c = getAudioContext();
  const bus = createAudioBus(1);
  if (!c || !bus) return null;
  const noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const low = c.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 200;
  const [rumble, whistle] = [c.createGain(), c.createGain()];
  rumble.gain.value = whistle.gain.value = 0;
  src.connect(low).connect(rumble).connect(bus);
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.connect(whistle).connect(bus);
  src.start();
  osc.start();
  voice = { rumble, low, whistle, osc };
  return voice;
}

export function silenceJets(): void {
  playing = false;
  window.clearInterval(watchdog);
  watchdog = 0;
  const c = getAudioContext();
  if (!voice || !c) return;
  voice.rumble.gain.setTargetAtTime(0, c.currentTime, 0.15);
  voice.whistle.gain.setTargetAtTime(0, c.currentTime, 0.15);
}

/** Once per frame; null: the world stands still */
export function playJets(planes: readonly Plane[] | null, ear: { x: number; y: number; z: number }, ground: number): void {
  let best = 0.004;
  let p: Plane | null = null;
  let dist = 0;
  for (const o of planes ?? []) {
    const d = Math.hypot(o.x - ear.x, o.z - ear.z, ground + o.h - ear.y);
    const level = (o.thrust * (1 - Math.min(1, d / 1900))) / (1 + (d / 170) ** 2);
    if (level > best) { best = level; p = o; dist = d; }
  }
  const volume = carAudioBusGain(getCarAudioSettings());
  const c = getAudioContext();
  const a = p && volume > 0 && c && isAudioRunning() ? getVoice() : null;
  if (!p || !a || !c) { if (playing) silenceJets(); return; }
  lastCall = performance.now();
  // Frames stop in a hidden tab, timers don't
  if (!playing) { playing = true; watchdog = window.setInterval(() => { if (performance.now() - lastCall > 400) silenceJets(); }, 300); }
  const now = c.currentTime;
  a.rumble.gain.setTargetAtTime(volume * best * 1.1, now, 0.25);
  a.low.frequency.setTargetAtTime(140 + 900 * p.thrust * (1 - Math.min(0.9, dist / 900)), now, 0.25);
  a.whistle.gain.setTargetAtTime((volume * best * 0.05) / (1 + (dist / 90) ** 2), now, 0.25);
  a.osc.frequency.setTargetAtTime(900 + 1500 * p.thrust, now, 0.4);
}

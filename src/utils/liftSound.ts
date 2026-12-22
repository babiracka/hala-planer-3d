import { createAudioBus, getAudioContext } from './audioContext';
import { carAudioBusGain, getCarAudioSettings, subscribeCarAudioSettings } from './carAudioSettings';
import { getLiftMotion } from './liftMotion';

/**
 * Hum of the lift's electric motor: two detuned oscillators through a low-pass filter. Built on the
 * first motion, follows the car sound volume. One voice: of several moving lifts the loudest is heard.
 */

const LEVEL = 0.16;
const FADE_S = 0.06;

let voice: { gain: GainNode; oscillators: OscillatorNode[]; hz: number } | null = null;
let playingFor: string | null = null;
let playingLevel = 0;
let watchdog: number | null = null;

function getVoice() {
  if (voice) return voice;
  const ctx = getAudioContext();
  const bus = createAudioBus(carAudioBusGain(getCarAudioSettings()));
  if (!ctx || !bus) return null;
  subscribeCarAudioSettings((s) => bus.gain.setTargetAtTime(carAudioBusGain(s), ctx.currentTime, 0.05));
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  filter.connect(gain).connect(bus);
  const oscillators = [1, 2.02].map((ratio) => {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 98 * ratio;
    osc.connect(filter);
    osc.start();
    return osc;
  });
  voice = { gain, oscillators, hz: 0 };
  return voice;
}

function silence(): void {
  playingFor = null;
  if (watchdog !== null) window.clearInterval(watchdog);
  watchdog = null;
  const ctx = getAudioContext();
  if (voice && ctx) voice.gain.gain.setTargetAtTime(0, ctx.currentTime, FADE_S);
}

/** Called every frame by each lift; `level` 0..1 falls with the distance, 0 = not moving */
export function setLiftSound(liftId: string, level: number): void {
  if (level <= 0) {
    if (playingFor === liftId) silence();
    return;
  }
  if (playingFor !== null && playingFor !== liftId && level <= playingLevel) return;
  const v = getVoice();
  const ctx = getAudioContext();
  if (!v || !ctx) return;
  if (playingFor === null) {
    // Frames stop in a hidden tab, timers don't: never leave the motor humming there
    watchdog = window.setInterval(() => {
      if (playingFor === null || !getLiftMotion(playingFor)) silence();
    }, 300);
  }
  playingFor = liftId;
  playingLevel = level;
  v.gain.gain.setTargetAtTime(LEVEL * level, ctx.currentTime, FADE_S);
  // The motor strains going up and only lets oil out going down
  const hz = (getLiftMotion(liftId)?.dir ?? 1) > 0 ? 98 : 72;
  if (hz !== v.hz) {
    v.hz = hz;
    v.oscillators.forEach((osc, i) => osc.frequency.setTargetAtTime(hz * (i ? 2.02 : 1), ctx.currentTime, 0.08));
  }
}

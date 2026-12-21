/**
 * One AudioContext for the whole page (voice chat, engine and tyre sounds, …).
 *
 *   sources → <bus GainNode per feature> → master GainNode → destination
 *
 * Browsers start audio suspended until a user gesture; `resumeOnGesture()` resumes it on the
 * first click / key / touch. Never close or suspend the shared context from a feature module.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let gestureHooked = false;
const stateListeners = new Set<(state: AudioContextState) => void>();

/** The shared context, created on first use (null where Web Audio is unavailable) */
export function getAudioContext(): AudioContext | null {
  if (ctx && ctx.state !== 'closed') return ctx;
  if (typeof window === 'undefined') return null;
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  const created = new Ctor();
  ctx = created;
  master = created.createGain();
  master.gain.value = 1;
  master.connect(created.destination);
  created.addEventListener('statechange', () => {
    for (const fn of stateListeners) fn(created.state);
  });
  resumeOnGesture();
  return created;
}

/** Everything audible goes through this (connect buses to it, not to `destination`) */
export function getMasterGain(): GainNode | null {
  getAudioContext();
  return master;
}

export function setMasterVolume(volume: number): void {
  const m = getMasterGain();
  if (m && ctx) m.gain.setTargetAtTime(Math.max(0, volume), ctx.currentTime, 0.02);
}

/** A feature's own volume control, connected under the master gain */
export function createAudioBus(volume = 1): GainNode | null {
  const c = getAudioContext();
  const m = master;
  if (!c || !m) return null;
  const bus = c.createGain();
  bus.gain.value = volume;
  bus.connect(m);
  return bus;
}

/** Resume now (call from a click handler or other user gesture) */
export function resumeAudio(): void {
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => undefined);
}

/** Resume the context on every user gesture from now on (idempotent) */
export function resumeOnGesture(): void {
  if (gestureHooked || typeof window === 'undefined') return;
  gestureHooked = true;
  const resume = () => resumeAudio();
  window.addEventListener('pointerdown', resume, true);
  window.addEventListener('keydown', resume, true);
  window.addEventListener('touchend', resume, true);
}

export function isAudioRunning(): boolean {
  return ctx?.state === 'running';
}

export function onAudioStateChange(fn: (state: AudioContextState) => void): () => void {
  stateListeners.add(fn);
  return () => stateListeners.delete(fn);
}

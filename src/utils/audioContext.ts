/**
 * One shared Web Audio context for the whole page (car sounds, voice chat, future SFX).
 *
 * Browsers cap the number of AudioContexts and start them suspended until a user gesture, so
 * everything that makes sound goes through here:
 *  - `getAudioContext()`   lazily creates the context (null when Web Audio is unavailable),
 *  - `getMasterGain()`     page-wide output gain, everything connects into it (or into a bus),
 *  - `getAudioBus(name)`   named sub-mix (e.g. 'cars', 'voice') -> master, each with its own volume,
 *  - `resumeOnGesture()`   resumes the context on the first pointer / key / touch event,
 *  - `setListenerPose()`   moves the single `AudioListener` (with the Firefox fallback).
 */

type AudioCtor = typeof AudioContext;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const buses = new Map<string, GainNode>();
const stateListeners = new Set<(running: boolean) => void>();
let gestureInstalled = false;

function audioCtor(): AudioCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext
  );
}

/** The page's AudioContext, created on first use. Null when the browser has no Web Audio. */
export function getAudioContext(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = audioCtor();
  if (!Ctor) return null;
  try {
    ctx = new Ctor({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
  master = ctx.createGain();
  master.gain.value = 1;
  master.connect(ctx.destination);
  ctx.addEventListener('statechange', () => {
    const running = ctx?.state === 'running';
    for (const fn of stateListeners) fn(running);
  });
  return ctx;
}

/** Page-wide master gain (null without Web Audio). */
export function getMasterGain(): GainNode | null {
  getAudioContext();
  return master;
}

/** Named sub-mix bus connected to the master gain; created once per name. */
export function getAudioBus(name: string): GainNode | null {
  const c = getAudioContext();
  if (!c || !master) return null;
  let bus = buses.get(name);
  if (!bus) {
    bus = c.createGain();
    bus.gain.value = 1;
    bus.connect(master);
    buses.set(name, bus);
  }
  return bus;
}

export function isAudioRunning(): boolean {
  return ctx?.state === 'running';
}

/** Try to resume now (call from inside a click / key handler). */
export function resumeAudio(): void {
  const c = getAudioContext();
  if (c && c.state !== 'running' && c.state !== 'closed') {
    c.resume().catch(() => {
      /* still blocked: the next gesture tries again */
    });
  }
}

/**
 * Resume the context on the first user gesture (autoplay policy). Safe to call many times;
 * listeners stay installed so a context suspended later (e.g. iOS interruption) recovers too.
 */
export function resumeOnGesture(): void {
  if (gestureInstalled || typeof window === 'undefined') return;
  gestureInstalled = true;
  const handler = () => {
    if (ctx && ctx.state === 'running') return;
    resumeAudio();
  };
  window.addEventListener('pointerdown', handler, true);
  window.addEventListener('keydown', handler, true);
  window.addEventListener('touchstart', handler, true);
}

/** Subscribe to running / suspended changes. Returns the unsubscribe function. */
export function onAudioStateChange(fn: (running: boolean) => void): () => void {
  stateListeners.add(fn);
  return () => {
    stateListeners.delete(fn);
  };
}

/**
 * Place the listener (ears) in the world: position + forward + up vectors.
 * Uses AudioParams where available (Chrome / Safari), `setPosition` / `setOrientation` in Firefox.
 */
export function setListenerPose(
  px: number,
  py: number,
  pz: number,
  fx: number,
  fy: number,
  fz: number,
  ux: number,
  uy: number,
  uz: number
): void {
  const c = ctx;
  if (!c) return;
  const l = c.listener;
  if (l.positionX) {
    const t = c.currentTime;
    const k = 0.02; // ~1 frame smoothing: no zipper noise on fast camera turns
    l.positionX.setTargetAtTime(px, t, k);
    l.positionY.setTargetAtTime(py, t, k);
    l.positionZ.setTargetAtTime(pz, t, k);
    l.forwardX.setTargetAtTime(fx, t, k);
    l.forwardY.setTargetAtTime(fy, t, k);
    l.forwardZ.setTargetAtTime(fz, t, k);
    l.upX.setTargetAtTime(ux, t, k);
    l.upY.setTargetAtTime(uy, t, k);
    l.upZ.setTargetAtTime(uz, t, k);
  } else {
    l.setPosition(px, py, pz);
    l.setOrientation(fx, fy, fz, ux, uy, uz);
  }
}

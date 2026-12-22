import { useSyncExternalStore } from 'react';
import { LIFT_SPECS } from '../types';
import { isUiModalOpen } from './uiModal';

/**
 * Moving the lift with the buttons on its column (dead-man control: it only moves while held).
 *
 * React's `liftHeight` is the height at rest. While the lift moves its height lives here, outside
 * React, and is committed once when it stops: read it with getLiftHeight() / useLiftHeight().
 *
 * Multiplayer: whoever holds a button runs the motion and sends its height ~8x/s (`lift_motion`).
 * The host decides who that is and tells everybody (`lift_state`); the others move the lift
 * at the same speed between packets. First come, first served; the red button works for anyone.
 * A hold can only take the lift over with its first packet (`start`), so somebody who was refused
 * or stopped has to release the button and press it again.
 */

export type LiftDir = -1 | 1;
export type LiftButton = 'up' | 'down' | 'stop';

/** m/s: the full 2 m takes about 17 s */
export const LIFT_SPEED = 0.12;

const TICK_MS = 50;
const SEND_MS = 120;
/** Host: a player who holds a button but went silent (crashed tab, dead connection) is stopped */
const OWNER_SILENT_MS = 1000;
/** Nobody extrapolates somebody else's motion further than this past their last packet */
const EXTRAPOLATE_MS = 350;
/** Guest: no word from the host for this long ends the motion locally */
const HOST_SILENT_MS = 2500;
const SMOOTH_MS = 120;

/** Holder -> host. Untrusted on receipt. */
export interface LiftMotionPacket {
  type: 'lift_motion';
  action: 'start' | 'move' | 'end' | 'stop';
  liftId: string;
  holdId: number;
  dir: LiftDir;
  height: number;
}

/** Host -> guests: who moves the lift; `ended` = that motion is over and `height` is final */
export interface LiftStatePacket {
  type: 'lift_state';
  ownerId: string;
  ended: boolean;
  liftId: string;
  holdId: number;
  dir: LiftDir;
  height: number;
}

/** What the motion needs from the app */
export interface LiftMotionHost {
  /** `wait`: joining / reconnecting, the lift can't be operated */
  role: () => 'offline' | 'host' | 'guest' | 'wait';
  selfId: () => string;
  sendToHost: (packet: LiftMotionPacket) => void;
  broadcast: (packet: LiftStatePacket) => void;
  /** Highest safe height for the cars standing on lifts now */
  maxHeight: () => number;
  /** The lift stopped: put the height into the layout */
  commit: (height: number) => void;
  onBusy: (ownerId: string) => void;
  onCeiling: () => void;
}

interface Motion {
  own: boolean;
  ownerId: string;
  holdId: number;
  liftId: string;
  dir: LiftDir;
  height: number;
  /** When `height` was true (performance.now) */
  at: number;
  sentAt: number;
}

type HoldSource = 'pointer' | 'key';
interface Hold {
  liftId: string;
  button: LiftButton;
  source: HoldSource;
}

const clampHeight = (h: number) => Math.max(0, Math.min(LIFT_SPECS.MAX_LIFT_HEIGHT, h));
const roundCm = (h: number) => Math.round(h * 100) / 100;

let app: LiftMotionHost | null = null;
let rest = 0;
let motion: Motion | null = null;
let hold: Hold | null = null;
let holdSeq = 0;
/** The pointer gesture in progress pressed a button: the click it ends with is nobody else's */
let swallowClick = false;
/** Leftover difference after a correction from the network, faded out instead of jumping */
let offset = 0;
let offsetAt = 0;
let timer: number | null = null;
const listeners = new Set<() => void>();
const releaseListeners = new Set<() => void>();

/** Height rounded down to a centimetre: what React renders. The rest is applied per frame. */
let step = 0;

function notify(): void {
  step = Math.floor(getLiftHeight() * 100 + 1e-6) / 100;
  listeners.forEach((fn) => fn());
}

function upperLimit(m: Motion): number {
  // Already above the limit (taller car or an old save): can't go up, but isn't pulled down either
  return Math.max(m.height, app?.maxHeight() ?? LIFT_SPECS.MAX_LIFT_HEIGHT);
}

function logicalHeight(now: number): number {
  if (!motion) return rest;
  const elapsed = Math.min(now - motion.at, motion.own ? Infinity : EXTRAPOLATE_MS);
  const h = motion.height + (motion.dir * LIFT_SPEED * Math.max(0, elapsed)) / 1000;
  return clampHeight(motion.dir > 0 ? Math.min(h, upperLimit(motion)) : h);
}

/** Current height, also while the lift is moving (m) */
export function getLiftHeight(): number {
  const now = performance.now();
  const h = logicalHeight(now);
  return offset === 0 ? h : clampHeight(h + offset * Math.exp(-(now - offsetAt) / SMOOTH_MS));
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const getStep = () => step;
const zero = () => 0;

/** Live height in whole centimetres; `active: false` never re-renders */
export function useLiftHeight(active = true): number {
  return useSyncExternalStore(subscribe, active ? getStep : zero);
}

export function getLiftMotion(): Readonly<Pick<Motion, 'liftId' | 'dir' | 'ownerId' | 'own'>> | null {
  return motion;
}

/** Player moving the lift now, if it is somebody else */
export function useLiftBusyWith(): string | null {
  return useSyncExternalStore(subscribe, () => (motion && !motion.own ? motion.ownerId : null));
}

export function getLiftHold(): Readonly<Hold> | null {
  return hold;
}

export function onLiftRelease(fn: () => void): () => void {
  releaseListeners.add(fn);
  return () => {
    releaseListeners.delete(fn);
  };
}

/** Runs `change` and fades out whatever jump in the visible height it causes */
function withoutJump(change: () => void): void {
  const before = getLiftHeight();
  change();
  const now = performance.now();
  offset = before - logicalHeight(now);
  offsetAt = now;
  if (Math.abs(offset) < 1e-4) offset = 0;
  startTimer();
  notify();
}

function startTimer(): void {
  if (timer === null) timer = window.setInterval(tick, TICK_MS);
}

function tick(): void {
  const now = performance.now();
  if (hold && isUiModalOpen()) releaseLiftButton();

  if (motion?.own) {
    const h = logicalHeight(now);
    const atTop = motion.dir > 0 && h >= upperLimit(motion) - 1e-6;
    if (atTop || (motion.dir < 0 && h <= 0)) {
      endOwnMotion();
      if (atTop && h < LIFT_SPECS.MAX_LIFT_HEIGHT - 1e-6) app?.onCeiling();
    } else if (now - motion.sentAt >= SEND_MS) {
      motion.sentAt = now;
      publish('move', motion, h);
    }
  } else if (motion) {
    const silence = now - motion.at;
    if (app?.role() === 'host' ? silence > OWNER_SILENT_MS : silence > HOST_SILENT_MS) {
      finish(logicalHeight(now));
    }
  }

  if (offset !== 0 && now - offsetAt > SMOOTH_MS * 4) offset = 0;
  notify();
  if (!motion && !hold && offset === 0 && timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
}

function state(m: Motion, height: number, ended: boolean): LiftStatePacket {
  return {
    type: 'lift_state',
    ownerId: m.ownerId,
    ended,
    liftId: m.liftId,
    holdId: m.holdId,
    dir: m.dir,
    height,
  };
}

function publish(action: LiftMotionPacket['action'], m: Motion, height: number): void {
  const role = app?.role();
  if (role === 'host') app?.broadcast(state(m, height, false));
  else if (role === 'guest') {
    const { liftId, holdId, dir } = m;
    app?.sendToHost({ type: 'lift_motion', action, liftId, holdId, dir, height });
  }
}

/** Ends the current motion at `height` and stores it; the host also tells everybody */
function finish(height: number): void {
  const ended = motion;
  if (!ended) return;
  const final = roundCm(clampHeight(height));
  withoutJump(() => {
    motion = null;
    rest = final;
  });
  if (app?.role() === 'host') app.broadcast(state(ended, final, true));
  app?.commit(final);
}

function endOwnMotion(): void {
  const m = motion;
  if (!m?.own) return;
  const final = roundCm(logicalHeight(performance.now()));
  if (app?.role() === 'guest') publish('end', m, final);
  finish(final);
}

/** A button is pressed; it stays pressed until releaseLiftButton() or one of the global stops */
export function pressLiftButton(liftId: string, button: LiftButton, source: HoldSource): boolean {
  if (!app || hold) return false;
  hold = { liftId, button, source };
  if (source === 'pointer') swallowClick = true;
  startTimer();
  notify();
  if (app.role() === 'wait') return true;

  if (button === 'stop') {
    if (motion?.own) endOwnMotion();
    else if (motion) {
      if (app.role() === 'guest') publish('stop', motion, getLiftHeight());
      else finish(getLiftHeight());
    }
    return true;
  }

  if (motion && !motion.own) {
    app.onBusy(motion.ownerId);
    return true;
  }
  const dir: LiftDir = button === 'up' ? 1 : -1;
  const height = getLiftHeight();
  if (dir > 0 && height >= Math.min(LIFT_SPECS.MAX_LIFT_HEIGHT, app.maxHeight()) - 1e-6) {
    if (height < LIFT_SPECS.MAX_LIFT_HEIGHT - 1e-6) app.onCeiling();
    return true;
  }
  if (dir < 0 && height <= 0) return true;

  const now = performance.now();
  holdSeq += 1;
  offset = 0;
  motion = { own: true, ownerId: app.selfId(), holdId: holdSeq, liftId, dir, height, at: now, sentAt: now };
  publish('start', motion, height);
  notify();
  return true;
}

export function releaseLiftButton(): void {
  if (!hold) return;
  hold = null;
  endOwnMotion();
  releaseListeners.forEach((fn) => fn());
  notify();
}

/** Load / import / reset / a layout from the room with another height: the lift is simply there */
export function setLiftRestHeight(height: number): void {
  const ended = motion;
  motion = null;
  rest = clampHeight(height);
  offset = 0;
  if (ended && app?.role() === 'host') app.broadcast(state(ended, rest, true));
  notify();
}

/** We entered or left a room, or lost it: whatever was moving stops here */
export function resetLiftMotion(): void {
  releaseLiftButton();
  finish(getLiftHeight());
}

/** Host: these are the players in the room; a motion of somebody who left ends */
export function dropLiftOwnerNotIn(peerIds: string[]): void {
  if (motion && !motion.own && !peerIds.includes(motion.ownerId)) finish(getLiftHeight());
}

const isDir = (v: unknown): v is LiftDir => v === 1 || v === -1;

/** Host: a guest holds, released or stopped */
export function receiveLiftMotion(peerId: string, p: LiftMotionPacket): void {
  if (!app || typeof p.height !== 'number' || !Number.isFinite(p.height) || !isDir(p.dir)) return;
  const height = clampHeight(p.height);
  const now = performance.now();

  if (p.action === 'stop') {
    // An own motion ends but its button may still be down: it needs a new press to go on
    finish(getLiftHeight());
    return;
  }
  if (p.action === 'start') {
    if (motion) {
      // Taken. Tell the room again who has it, so the late one lets go.
      app.broadcast(state(motion, logicalHeight(now), false));
      return;
    }
    withoutJump(() => {
      motion = {
        own: false,
        ownerId: peerId,
        holdId: Number(p.holdId) || 0,
        liftId: String(p.liftId),
        dir: p.dir,
        height,
        at: now,
        sentAt: now,
      };
    });
    app.broadcast(state(motion!, height, false));
    return;
  }
  const m = motion;
  if (!m || m.own || m.ownerId !== peerId || m.holdId !== p.holdId) return;
  if (p.action === 'end') {
    finish(height);
    return;
  }
  withoutJump(() => {
    m.height = height;
    m.at = now;
  });
  app.broadcast(state(m, height, false));
}

/** Guest: the host says who moves the lift, or where it stopped */
export function receiveLiftState(p: LiftStatePacket): void {
  if (!app || typeof p.height !== 'number' || !Number.isFinite(p.height) || !isDir(p.dir)) return;
  const height = clampHeight(p.height);
  const mine = p.ownerId === app.selfId();

  if (p.ended) {
    // Ours: only the hold it is about (we may have pressed again since). Others': never while we hold.
    if (motion?.own && !(mine && motion.holdId === p.holdId)) return;
    withoutJump(() => {
      motion = null;
      rest = height;
    });
    app.commit(height);
    return;
  }
  if (mine) return;
  if (motion?.own) app.onBusy(p.ownerId);
  const now = performance.now();
  withoutJump(() => {
    motion = {
      own: false,
      ownerId: String(p.ownerId),
      holdId: p.holdId,
      liftId: String(p.liftId),
      dir: p.dir,
      height,
      at: now,
      sentAt: now,
    };
  });
}

/** Connects the motion to the app and to everything that lets go of a held button */
export function attachLiftMotion(host: LiftMotionHost): () => void {
  app = host;
  const release = () => releaseLiftButton();
  const onPointerEnd = () => {
    if (hold?.source === 'pointer') releaseLiftButton();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (hold?.source === 'key' && (e.code === 'KeyE' || e.code === 'KeyF')) releaseLiftButton();
  };
  const onVisibility = () => {
    if (document.hidden) releaseLiftButton();
  };
  const onLockChange = () => {
    if (!document.pointerLockElement) releaseLiftButton();
  };
  // Let go off the button, the click would land on whatever was behind it when the press began:
  // select the lift, clear the selection or open a car door
  const onPointerStart = () => {
    swallowClick = false;
  };
  const onClick = (e: Event) => {
    // Only in the 3D view: a touch hold often ends without a click, the next one may be a button's
    if (swallowClick && e.target instanceof HTMLCanvasElement) e.stopPropagation();
    swallowClick = false;
  };
  // Long press on a phone must not open the browser's menu over the button
  const onContextMenu = (e: Event) => {
    if (hold) e.preventDefault();
  };
  // Capture: runs before OrbitControls' own pointerup, which must see the controls enabled again
  window.addEventListener('pointerdown', onPointerStart, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('pointerup', onPointerEnd, true);
  window.addEventListener('pointercancel', onPointerEnd, true);
  window.addEventListener('mouseup', onPointerEnd, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', release);
  window.addEventListener('pagehide', release);
  window.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('pointerlockchange', onLockChange);
  return () => {
    releaseLiftButton();
    window.removeEventListener('pointerdown', onPointerStart, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('pointerup', onPointerEnd, true);
    window.removeEventListener('pointercancel', onPointerEnd, true);
    window.removeEventListener('mouseup', onPointerEnd, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', release);
    window.removeEventListener('pagehide', release);
    window.removeEventListener('contextmenu', onContextMenu, true);
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('pointerlockchange', onLockChange);
    app = null;
  };
}

// === Button aimed at in the walkthrough (crosshair) ===

export interface LiftAim {
  liftId: string;
  button: LiftButton;
}
let aim: LiftAim | null = null;
const aimListeners = new Set<() => void>();
const subscribeAim = (fn: () => void) => {
  aimListeners.add(fn);
  return () => {
    aimListeners.delete(fn);
  };
};

/** Each lift reports only for itself; `null` clears the aim only if it was on this lift */
export function setLiftAim(liftId: string, button: LiftButton | null): void {
  if (button ? aim?.liftId === liftId && aim.button === button : aim?.liftId !== liftId) return;
  aim = button ? { liftId, button } : null;
  aimListeners.forEach((fn) => fn());
}

export function useLiftAim(): LiftAim | null {
  return useSyncExternalStore(subscribeAim, () => aim);
}

/** E / click in the walkthrough: presses the aimed button. False = nothing aimed at. */
export function pressAimedLiftButton(source: HoldSource): boolean {
  if (!aim) return false;
  pressLiftButton(aim.liftId, aim.button, source);
  return true;
}

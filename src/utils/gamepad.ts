import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getBogdanShuttleSnapshot, skipBogdanDriveToTrack } from './bogdanShuttle';
import { isCarDamaged, repairCar } from './carDamage';
import { clearShiftRequests, requestShift } from './gearboxSettings';
import { getGestureEye } from './gestureView';
import { closeWheel, getWheel, pointWheel } from './gestureWheel';
import { getPaintBayCarId } from './paintContainer';
import { getPoznanTravel } from './poznanTravel';
import { getTrackTimerSnapshot } from './trackTimer';
import { isUiModalOpen } from './uiModal';

/**
 * Xbox pad (Gamepad API, `standard` mapping).
 *
 * Sticks and triggers land in `pad`, which the walkthrough controller reads every frame. Buttons press
 * the same keys the game already listens to, so every prompt works with them. The polling loop only
 * runs while a pad is connected.
 */

const A = 0;
const B = 1;
const X = 2;
const Y = 3;
const LB = 4;
const RB = 5;
const LT = 6;
const RT = 7;
const VIEW = 8;
const MENU = 9;
const L3 = 10;
const UP = 12;
const DOWN = 13;
const LEFT = 14;
const RIGHT = 15;
const BUTTON_COUNT = 16;

/** Live analogue input; everything is 0 / false while the pad is away or muted */
export const pad = {
  /** -1 left .. +1 right */
  steer: 0,
  throttle: 0,
  brake: 0,
  handbrake: false,
  clutchKick: false,
  /** Walking: +x right, +y forward, length up to 1 */
  moveX: 0,
  moveY: 0,
  run: false,
  /** Looking around: +x right, +y down */
  lookX: 0,
  lookY: 0,
};

interface PadContext {
  walkthrough: boolean;
  drivingCarId: string | null;
  sitting: boolean;
  enterWalkthrough: () => void;
  onConnected: () => void;
}

let ctx: PadContext | null = null;

// === Last used device (for the on-screen hints) ===

let hintsForPad = false;
const hintListeners = new Set<() => void>();

function setHintsForPad(next: boolean): void {
  if (next === hintsForPad) return;
  hintsForPad = next;
  hintListeners.forEach((fn) => fn());
}

function subscribeHints(fn: () => void): () => void {
  hintListeners.add(fn);
  return () => {
    hintListeners.delete(fn);
  };
}

/** True when the pad was used last: show its buttons instead of keys */
export function usePadHints(): boolean {
  return useSyncExternalStore(subscribeHints, () => hintsForPad);
}

const onKeyUsed = (e: KeyboardEvent) => {
  // Our own key presses are not trusted events
  if (e.isTrusted) setHintsForPad(false);
};
const onPointerUsed = () => setHintsForPad(false);
const onMouseMoved = (e: MouseEvent) => {
  // A pad rumbling on the desk nudges the mouse
  if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3) setHintsForPad(false);
};

// === Reading the pad ===

const STICK_DEAD = 0.15;
const STICK_FULL = 0.95;
const TRIGGER_DEAD = 0.05;

/** Dead zone and a soft curve: precise near the centre, full at the edge */
function shape(v: number, dead: number, full: number, power: number): number {
  const a = Math.abs(v);
  if (a <= dead) return 0;
  return Math.sign(v) * Math.min(1, (a - dead) / (full - dead)) ** power;
}

let index = -1;
let raf = 0;
let blurred = false;
let muted = false;
const down: boolean[] = new Array(BUTTON_COUNT).fill(false);
/** Key each button is holding, released as that same key even if the situation has changed since */
const heldKey: (string | null)[] = new Array(BUTTON_COUNT).fill(null);
let repeatAt = 0;

function findPad(): Gamepad | null {
  const pads = navigator.getGamepads();
  const current = index >= 0 ? pads[index] : null;
  if (current?.connected && current.mapping === 'standard') return current;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (p?.connected && p.mapping === 'standard') return p;
  }
  return null;
}

function sendKey(type: 'keydown' | 'keyup', code: string): void {
  document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
}

const NOT_TEXT = ['range', 'checkbox', 'radio', 'button', 'color', 'file', 'submit'];

function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return false;
  if (el.tagName === 'INPUT') return !NOT_TEXT.includes((el as HTMLInputElement).type);
  return el.tagName === 'TEXTAREA' || el.isContentEditable;
}

function clearAnalog(): void {
  pad.steer = pad.throttle = pad.brake = 0;
  pad.moveX = pad.moveY = pad.lookX = pad.lookY = 0;
  pad.handbrake = pad.clutchKick = pad.run = false;
}

function releaseAll(): void {
  clearAnalog();
  // Letting go of the wheel's button would play the gesture
  if (heldKey[LB] === 'KeyG') closeWheel(false);
  for (let b = 0; b < BUTTON_COUNT; b++) {
    const code = heldKey[b];
    heldKey[b] = null;
    if (code) sendKey('keyup', code);
  }
}

/** What a button does right now: a key to press, or null when it has been dealt with here */
function keyFor(b: number, c: PadContext): string | null {
  if (isUiModalOpen()) {
    switch (b) {
      case A: return 'Enter';
      case B: return 'Escape';
      case X: return 'Backspace';
      case LB: return 'KeyQ';
      case RB: return 'KeyE';
      case UP: return 'ArrowUp';
      case DOWN: return 'ArrowDown';
      case LEFT: return 'ArrowLeft';
      case RIGHT: return 'ArrowRight';
      default: return null;
    }
  }
  if (!c.walkthrough) {
    if (b === MENU) c.enterWalkthrough();
    return null;
  }
  if (b === Y) return 'KeyE';
  if (b === VIEW) return 'KeyH';

  if (c.drivingCarId) {
    const bogdan = getBogdanShuttleSnapshot().phase;
    const asked = bogdan === 'prompt' || getTrackTimerSnapshot().phase === 'prompt' || getPoznanTravel().roadPrompt;
    const inPaintBay = getPaintBayCarId() === c.drivingCarId;
    switch (b) {
      case X: return 'KeyC';
      case MENU: return 'KeyL';
      case RB: requestShift(1); return null;
      case LB: requestShift(-1); return null;
      case UP:
        if (asked) return 'Enter';
        if (bogdan !== 'driving_to_track') return 'KeyB';
        skipBogdanDriveToTrack();
        return null;
      case DOWN:
        if (asked) return 'KeyN';
        if (isCarDamaged(c.drivingCarId)) repairCar(c.drivingCarId);
        return null;
      case LEFT: return inPaintBay ? 'KeyZ' : null;
      case RIGHT: return bogdan === 'prompt' ? 'KeyP' : inPaintBay ? 'KeyX' : null;
      default: return null;
    }
  }

  switch (b) {
    case A: return 'Space';
    case B:
      if (!getWheel().open) return 'KeyC';
      closeWheel(false);
      return null;
    case X: return c.sitting ? 'KeyK' : null;
    case LB: return 'KeyG';
    case L3: pad.run = true; return null;
    case UP: return 'KeyB';
    case MENU: return 'KeyU';
    default: return null;
  }
}

function press(b: number, c: PadContext): void {
  const code = keyFor(b, c);
  if (!code) return;
  heldKey[b] = code;
  sendKey('keydown', code);
  // In the paint bay Z picks a colour; as a key it would also change down
  if (code === 'KeyZ') clearShiftRequests();
}

function poll(): void {
  raf = requestAnimationFrame(poll);
  const gp = findPad();
  if (!gp) {
    stop();
    return;
  }
  // Another pad: what it holds already is not a new press
  const switched = gp.index !== index;
  index = gp.index;
  const c = ctx;
  const mute = !c || blurred || document.hidden || isTyping();
  if ((mute && !muted) || switched) releaseAll();
  muted = mute;

  const { axes, buttons } = gp;
  let used = false;
  for (let b = 0; b < BUTTON_COUNT; b++) {
    const btn = buttons[b];
    const now = btn ? (b === LT || b === RT ? btn.value > 0.3 : btn.pressed) : false;
    used ||= now;
    if (now === down[b]) continue;
    down[b] = now;
    if (mute || switched || !c) continue;
    if (now) {
      press(b, c);
      repeatAt = performance.now() + 380;
    } else {
      const code = heldKey[b];
      heldKey[b] = null;
      if (code) sendKey('keyup', code);
    }
  }
  for (let i = 0; i < 4 && !used; i++) used = Math.abs(axes[i] ?? 0) > 0.4;
  if (mute || !c) return;
  if (used) setHintsForPad(true);

  if (isUiModalOpen()) {
    clearAnalog();
    // Held arrows keep moving a slider
    const now = performance.now();
    for (let b = UP; b <= RIGHT; b++) {
      const code = heldKey[b];
      if (!code || !code.startsWith('Arrow') || now < repeatAt) continue;
      repeatAt = now + 90;
      sendKey('keydown', code);
    }
    return;
  }

  const lx = axes[0] ?? 0;
  const ly = axes[1] ?? 0;
  const rx = axes[2] ?? 0;
  const ry = axes[3] ?? 0;

  const look = Math.hypot(rx, ry);
  const lookGain = look > 0 ? shape(look, STICK_DEAD, STICK_FULL, 1.7) / look : 0;
  pad.lookX = rx * lookGain;
  pad.lookY = ry * lookGain;

  if (c.drivingCarId) {
    pad.moveX = pad.moveY = 0;
    pad.run = false;
    pad.steer = shape(lx, STICK_DEAD, STICK_FULL, 1.5);
    const gas = shape(buttons[RT]?.value ?? 0, TRIGGER_DEAD, 0.98, 1.25);
    pad.brake = shape(buttons[LT]?.value ?? 0, TRIGGER_DEAD, 0.98, 1.25);
    // The physics takes gas over brake: a finger resting on RT must not switch the brakes off
    pad.throttle = pad.brake > gas ? 0 : gas;
    pad.handbrake = down[A];
    pad.clutchKick = down[B];
    return;
  }

  pad.steer = pad.throttle = pad.brake = 0;
  pad.handbrake = pad.clutchKick = false;
  const move = Math.hypot(lx, ly);
  const moveGain = move > 0 ? shape(move, STICK_DEAD, STICK_FULL, 1.3) / move : 0;
  pad.moveX = lx * moveGain;
  pad.moveY = -ly * moveGain;
  if (moveGain === 0) pad.run = false;

  // Only while the stick is out: when it springs back, the chosen gesture stays chosen
  if (getWheel().open && heldKey[LB] === 'KeyG') {
    pad.lookX = pad.lookY = 0;
    if (look > 0.5) pointWheel(window.innerWidth / 2 + rx * 80, window.innerHeight / 2 + ry * 80);
  }
}

// === Looking around (called by the walkthrough controller) ===

interface AngleRef {
  current: number;
}

export function padLookOnFoot(yaw: AngleRef, pitch: AngleRef, dt: number): void {
  // While a gesture plays the camera is outside, and the view we come back to must not turn
  if ((!pad.lookX && !pad.lookY) || getGestureEye()) return;
  yaw.current -= pad.lookX * 3.1 * dt;
  pitch.current = Math.max(-1.25, Math.min(1.25, pitch.current - pad.lookY * 2.1 * dt));
}

const DRIVER_PITCH = -0.06;
let headTurned = false;

/** Head follows the stick and returns with it; without the stick the mouse keeps its own view */
export function padLookInCar(yawOffset: AngleRef, pitch: AngleRef, dt: number): void {
  if (pad.lookX || pad.lookY) headTurned = true;
  if (!headTurned) return;
  const k = 1 - Math.exp(-9 * dt);
  const dYaw = -pad.lookX * 1.85 - yawOffset.current;
  const dPitch = DRIVER_PITCH - pad.lookY * 0.5 - pitch.current;
  yawOffset.current += dYaw * k;
  pitch.current += dPitch * k;
  if (!pad.lookX && !pad.lookY && Math.abs(dYaw) + Math.abs(dPitch) < 0.005) headTurned = false;
}

// === Rumble ===

const rumble = { startDelay: 0, duration: 0, strongMagnitude: 0, weakMagnitude: 0 };
const ignore = () => undefined;
let hitUntil = 0;
let slideAt = 0;

function playRumble(duration: number, strong: number, weak: number): void {
  const motor = navigator.getGamepads()[index]?.vibrationActuator;
  if (!motor?.playEffect) return;
  rumble.duration = duration;
  rumble.strongMagnitude = strong;
  rumble.weakMagnitude = weak;
  motor.playEffect('dual-rumble', rumble).catch(ignore);
}

/** Every driving frame: a kick for a hit (m/s), a light buzz while the tyres slide (slip 0..1) */
export function padDriveRumble(impact: number, slip: number, speed: number): void {
  if (!raf || !hintsForPad) return;
  const now = performance.now();
  if (impact > 1.5 && now >= hitUntil) {
    const force = Math.min(1, 0.25 + impact / 12);
    const ms = 120 + force * 180;
    hitUntil = now + ms;
    playRumble(ms, force, force * 0.7);
  } else if (slip > 0.5 && speed > 2.5 && now >= hitUntil && now >= slideAt) {
    slideAt = now + 100;
    playRumble(130, 0, (slip - 0.35) * 0.55);
  }
}

// === Lifecycle ===

const onBlur = () => {
  blurred = true;
  releaseAll();
};
const onFocus = () => {
  blurred = false;
};
const onHidden = () => {
  if (document.hidden) releaseAll();
};

function start(): void {
  if (raf || !ctx) return;
  const gp = findPad();
  if (!gp) return;
  index = gp.index;
  // The press that woke the pad up is not a command
  for (let b = 0; b < BUTTON_COUNT; b++) down[b] = gp.buttons[b]?.pressed ?? false;
  blurred = false;
  muted = false;
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onHidden);
  window.addEventListener('keydown', onKeyUsed, true);
  window.addEventListener('pointerdown', onPointerUsed, true);
  window.addEventListener('mousemove', onMouseMoved);
  raf = requestAnimationFrame(poll);
  setHintsForPad(true);
  ctx.onConnected();
}

function stop(): void {
  if (!raf) return;
  cancelAnimationFrame(raf);
  raf = 0;
  index = -1;
  window.removeEventListener('blur', onBlur);
  window.removeEventListener('focus', onFocus);
  document.removeEventListener('visibilitychange', onHidden);
  window.removeEventListener('keydown', onKeyUsed, true);
  window.removeEventListener('pointerdown', onPointerUsed, true);
  window.removeEventListener('mousemove', onMouseMoved);
  releaseAll();
  setHintsForPad(false);
}

const onDisconnected = () => {
  if (raf && !findPad()) stop();
};

/** Turns the pad on for the whole app: plug it in (or press a button) and play */
export function useGamepad(context: PadContext): void {
  const latest = useRef(context);
  latest.current = context;
  if (ctx) ctx = context;
  useEffect(() => {
    ctx = latest.current;
    window.addEventListener('gamepadconnected', start);
    window.addEventListener('gamepaddisconnected', onDisconnected);
    start();
    return () => {
      window.removeEventListener('gamepadconnected', start);
      window.removeEventListener('gamepaddisconnected', onDisconnected);
      stop();
      ctx = null;
    };
  }, []);
}

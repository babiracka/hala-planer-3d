import { ROOF_KEY } from '../roof/roof';
import { getExamView, isExaminer } from '../licence/exam';
import { getPoliceView } from '../police/policeStore';
import { getInspectionView, isInInspection } from '../qte/inspection';
import { isBarnNear } from '../barn/barnKey';
import { isCourierNear } from '../courier/key';
import { isKukirinNear } from '../kukirin/key';
import { getChameleonKey } from '../chameleon/key';
import { getMoneyKey } from '../economy/moneyKey';
import { getFuelPrompt } from '../fuel/refuel';
import { eventPadKey } from '../events/offerKey';
import { ghostPadKey } from '../ghost/ghostStore';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getBogdanShuttleSnapshot, skipBogdanDriveToTrack } from './bogdanShuttle';
import { TILT_MAX, TILT_MIN } from './chaseCamera';
import { toggleCruise } from './cruise';
import { isCarDamaged } from './carDamage';
import { canRepairTire, isStranded, repairDrivenCar } from './tireOff';
import { getRescueView, isCarStuck, isInRescue } from '../qte/carRescue';
import { getTheftView, isInTheft } from '../qte/catTheft';
import { getMovingView } from '../moving/moving';
import { requestShift } from './gearboxSettings';
import { getGestureEye } from './gestureView';
import { closeWheel, getWheel, pointWheel } from './gestureWheel';
import { getPaintBayCarId } from './paintContainer';
import { getTrackTimerSnapshot } from './trackTimer';
import { isUiModalOpen } from './uiModal';
import { getTandemKey } from '../tandem/key';
import { canOpenTravel } from '../travel/travel';
import { canRaceTram } from '../tramrace/tramStore';
import { isWheelDevice, looksLikeWheel, refresh, releaseWheel, stepWheels, type WheelPress } from './wheel';

/**
 * Xbox pad (Gamepad API, `standard` mapping).
 *
 * Sticks and triggers land in `pad`, which the walkthrough controller reads every frame. Buttons press
 * the same keys the game already listens to, so every prompt works with them. The polling loop only
 * runs while a pad or a calibrated steering wheel (wheel.ts) is connected; each is read on its own.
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
const R3 = 11;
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

/** At the wheel these do something else when held: X moves the camera away, Menu is the cruise control, right is the roof */
const HOLD_MS = 400;
/** Pressed since then and not held long enough yet, 0 = no */
const holdSince: number[] = new Array(BUTTON_COUNT).fill(0);
const ZOOM_STEPS = [1, 1.5, 2.2];
let zoomAsked = false;
let zoomTo: number | null = null;

interface PadContext {
  walkthrough: boolean;
  drivingCarId: string | null;
  /** Sitting in a car as a passenger */
  riding: boolean;
  sitting: boolean;
  enterWalkthrough: () => void;
  onConnected: (device: 'pad' | 'wheel' | 'new-wheel') => void;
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

/** A device calibrated as a wheel is no longer a pad, whatever its mapping says */
const isPad = (gp: Gamepad | null | undefined): gp is Gamepad =>
  Boolean(gp?.connected && gp.mapping === 'standard' && !isWheelDevice(gp.id));

function findPad(pads: readonly (Gamepad | null)[]): Gamepad | null {
  const current = index >= 0 ? pads[index] : null;
  if (isPad(current)) return current;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (isPad(p)) return p;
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
  holdSince.fill(0);
  for (let b = 0; b < BUTTON_COUNT; b++) {
    const code = heldKey[b];
    heldKey[b] = null;
    if (code) sendKey('keyup', code);
  }
}

/** What a button does right now: a key to press, or null when it has been dealt with here */
function keyFor(b: number, c: PadContext): string | null {
  // The phone, out of the pocket and back into it
  if (b === R3) return c.walkthrough ? 'Tab' : null;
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
  // What to say to the police; not A or B, somebody who has just stopped still holds them
  if (getPoliceView().talk) {
    switch (b) {
      case UP: return 'Digit1';
      case RIGHT: return 'Digit2';
      case DOWN: return 'Digit3';
      case LEFT: return 'Digit4';
    }
  }
  if (isInRescue() || isInTheft() || isInInspection()) {
    switch (b) {
      case UP: return 'ArrowUp';
      case DOWN: return 'ArrowDown';
      case LEFT: return 'ArrowLeft';
      case RIGHT: return 'ArrowRight';
      case B: return 'Escape';
    }
  }
  if (isExaminer()) {
    switch (b) {
      case LT: return 'Space';
      case UP: return 'Digit1';
      case RIGHT: return 'Digit2';
      case DOWN: return 'Digit3';
      case LEFT: return 'Digit4';
      case RB: return 'Digit5';
      case B: return 'Digit0';
    }
  } else if (b === RIGHT && (getExamView().sheet || getExamView().offer)) return 'Digit4';
  if (b === Y) return 'KeyF';
  if (b === VIEW) return 'KeyH';

  const ghostKey = b === UP || b === DOWN ? ghostPadKey(b === UP) : null;
  if (c.drivingCarId && ghostKey) return ghostKey;
  const asking = getBogdanShuttleSnapshot().phase === 'prompt' || getTrackTimerSnapshot().phase === 'prompt';
  const eventKey = (b === UP || b === DOWN) && !asking && !(c.drivingCarId && getPaintBayCarId() === c.drivingCarId) ? eventPadKey(b === UP) : null;
  if (eventKey) return eventKey;

  if (c.drivingCarId) {
    const bogdan = getBogdanShuttleSnapshot().phase;
    const asked = bogdan === 'prompt' || getTrackTimerSnapshot().phase === 'prompt';
    const inPaintBay = getPaintBayCarId() === c.drivingCarId;
    if (b === RIGHT && !inPaintBay && getChameleonKey()) return getChameleonKey();
    if (b === RIGHT && !asked && !inPaintBay && getTandemKey()) return getTandemKey();
    if (b === RIGHT && !asked && !inPaintBay && getMovingView().action?.near) return 'Digit5';
    if (b === RIGHT && !asked && !inPaintBay && isBarnNear()) return 'Digit7';
    if (b === RIGHT && !asked && !inPaintBay && (isKukirinNear() || isCourierNear())) return 'Digit6';
    if (b === RIGHT && !asked && !inPaintBay && getMoneyKey()) return getMoneyKey();
    if (b === RIGHT && !asked && !inPaintBay && getInspectionView().offer) return 'Digit4';
    if (b === RIGHT && !asked && !inPaintBay && canOpenTravel()) return 'KeyT';
    if (b === RIGHT && !asked && !inPaintBay && getMovingView().action) return 'Digit5';
    switch (b) {
      case X: return 'KeyC';
      case MENU: return 'KeyL';
      case L3: return canRaceTram() ? 'Digit5' : 'KeyR'; // or flash the headlights
      case RB: requestShift(1); return null;
      case LB: requestShift(-1); return null;
      case UP:
        if (asked) return 'Enter';
        if (inPaintBay) return 'KeyI';
        if (bogdan !== 'driving_to_track') return 'KeyB';
        skipBogdanDriveToTrack();
        return null;
      case DOWN:
        if (asked) return 'KeyN';
        if (inPaintBay) return 'Enter';
        // On reserve a repair comes before the way to a station; at a pump the fuel does
        if (getFuelPrompt() === 'pump' || getFuelPrompt() === 'can') return 'KeyX';
        if (isCarStuck() || (isStranded() && !canRepairTire())) return 'KeyX';
        if (isCarDamaged(c.drivingCarId, !canRepairTire())) repairDrivenCar(c.drivingCarId);
        else if (getFuelPrompt() === 'gps') return 'KeyX';
        return null;
      case LEFT: return inPaintBay ? 'KeyZ' : 'KeyK'; // trailer: hitch, unhitch, strap
      case RIGHT: return inPaintBay ? 'KeyX' : 'Digit1'; // pop-up headlights
      default: return null;
    }
  }

  if (c.riding) return b === X ? 'KeyC' : b === A ? 'KeyR' : null;

  switch (b) {
    case A: return 'Space';
    case B:
      if (!getWheel().open) return 'KeyC';
      closeWheel(false);
      return null;
    case X: return c.sitting ? 'KeyK' : getRescueView().offer || getTheftView().offer || getTheftView().canCut ? 'KeyX' : null;
    case LB: return 'KeyG';
    case RB: return 'KeyE';
    case L3: pad.run = true; return null;
    case UP: return 'KeyB';
    case LEFT: return 'Digit7'; // clues of the barns
    case RIGHT:
      if (getChameleonKey()) return getChameleonKey();
      if (getMovingView().action?.near) return 'Digit5';
      if (isBarnNear()) return 'Digit7';
      if (isKukirinNear() || isCourierNear()) return 'Digit6';
      return getMoneyKey() ?? (canOpenTravel() ? 'KeyT' : getMovingView().action ? 'Digit5' : null);
    case MENU: return 'KeyU';
    default: return null;
  }
}

function press(b: number, c: PadContext): void {
  if ((b === X || b === MENU) && c.walkthrough && c.drivingCarId && !isUiModalOpen()) {
    holdSince[b] = performance.now();
    return;
  }
  const code = keyFor(b, c);
  if (!code) return;
  if (b === RIGHT && code === 'Digit1' && c.drivingCarId) {
    holdSince[b] = performance.now();
    return;
  }
  heldKey[b] = code;
  sendKey('keydown', code);
}

function onWheelPress(control: WheelPress): void {
  const driving = Boolean(ctx?.drivingCarId);
  switch (control) {
    case 'shiftUp': requestShift(1); return;
    case 'shiftDown': requestShift(-1); return;
    case 'exit': tapKey('KeyF'); return;
    // On foot the same key crouches
    case 'camera': if (driving) tapKey('KeyC'); return;
  }
}

function tapKey(code: string): void {
  sendKey('keydown', code);
  sendKey('keyup', code);
}

let capturing = false;
/** While a wheel is being calibrated, no button may act on the interface */
export function setCalibrating(on: boolean): void {
  capturing = on;
}

function poll(): void {
  raf = requestAnimationFrame(poll);
  const pads = navigator.getGamepads();
  const c = ctx;
  const mute = !c || capturing || blurred || document.hidden || isTyping();
  const hasWheel = stepWheels(pads, Boolean(c?.drivingCarId), mute || !c?.walkthrough || isUiModalOpen(), onWheelPress);
  const gp = findPad(pads);
  if (gp) pollPad(gp, c, mute);
  else if (!hasWheel) stop();
  else if (index >= 0) {
    // The pad is gone, the wheel stays
    index = -1;
    releaseAll();
    setHintsForPad(false);
  }
}

function pollPad(gp: Gamepad, c: PadContext | null, mute: boolean): void {
  // Another pad: what it holds already is not a new press
  const switched = gp.index !== index;
  index = gp.index;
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
      if (holdSince[b]) {
        holdSince[b] = 0;
        const short = keyFor(b, c);
        if (short) tapKey(short);
      }
    }
  }
  for (const b of [X, MENU, RIGHT]) {
    if (!holdSince[b] || performance.now() - holdSince[b] < HOLD_MS) continue;
    holdSince[b] = 0;
    if (!c?.drivingCarId) continue;
    if (b === X) zoomAsked = true;
    else if (b === RIGHT) tapKey(ROOF_KEY);
    else toggleCruise();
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
    // A finger resting on RT must not weaken the brakes or keep the car out of reverse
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
/** The view from behind stays where the stick left it for a moment, then swings back slowly */
const ORBIT_REST_S = 2;
let restedFor = 0;

function stepZoom(cam: { zoom: number } | null, dt: number): void {
  if (zoomAsked && cam) zoomTo = ZOOM_STEPS.find((z) => z > cam.zoom + 0.05) ?? ZOOM_STEPS[0];
  zoomAsked = false;
  if (!cam || zoomTo === null) return;
  cam.zoom += (zoomTo - cam.zoom) * (1 - Math.exp(-7 * dt));
  if (Math.abs(zoomTo - cam.zoom) < 0.01) zoomTo = null;
}

/**
 * Head follows the stick and returns with it; without the stick the mouse keeps its own view.
 * Outside the car (`orbit`) the stick turns the camera round and round; a moment after letting go it
 * comes back behind the car the short way.
 */
export function padLookInCar(
  yawOffset: AngleRef, pitch: AngleRef, dt: number, orbit: { tilt: number; zoom: number } | null, headMax: number
): void {
  stepZoom(orbit, dt);
  const held = Boolean(pad.lookX || pad.lookY);
  if (held) { headTurned = true; restedFor = 0; }
  if (!headTurned) return;
  const k = 1 - Math.exp(-(orbit ? 2.5 : 9) * dt);
  if (orbit && !held && (restedFor += dt) < ORBIT_REST_S) return;
  if (orbit && held) {
    const next = yawOffset.current - pad.lookX * 3.1 * dt;
    yawOffset.current = Math.atan2(Math.sin(next), Math.cos(next));
    orbit.tilt = Math.max(TILT_MIN, Math.min(TILT_MAX, orbit.tilt + pad.lookY * 1.4 * dt));
    return;
  }
  const dYaw = (orbit ? 0 : -pad.lookX * headMax) - yawOffset.current;
  const dPitch = orbit ? -orbit.tilt : DRIVER_PITCH - pad.lookY * 0.5 - pitch.current;
  yawOffset.current += dYaw * k;
  if (orbit) orbit.tilt += dPitch * k;
  else pitch.current += dPitch * k;
  if (!held && Math.abs(dYaw) + Math.abs(dPitch) < 0.005) headTurned = false;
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
  releaseWheel();
};
const onFocus = () => {
  blurred = false;
};
const onHidden = () => {
  if (!document.hidden) return;
  releaseAll();
  releaseWheel();
};

/** Starts polling if there is something to poll (also after a calibration) */
export function startPolling(): void {
  if (raf || !ctx) return;
  const pads = navigator.getGamepads();
  if (!findPad(pads) && !pads.some((gp) => gp?.connected && isWheelDevice(gp.id))) return;
  // The first poll sees a new pad and takes what it already holds (the press that woke it up) as no command
  index = -1;
  blurred = false;
  muted = false;
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onHidden);
  window.addEventListener('keydown', onKeyUsed, true);
  window.addEventListener('pointerdown', onPointerUsed, true);
  window.addEventListener('mousemove', onMouseMoved);
  raf = requestAnimationFrame(poll);
}

function welcome(gp: Gamepad): void {
  if (isPad(gp)) setHintsForPad(true);
  ctx?.onConnected(isWheelDevice(gp.id) ? 'wheel' : looksLikeWheel(gp) ? 'new-wheel' : 'pad');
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
  releaseWheel();
  setHintsForPad(false);
}

const onConnected = (e: GamepadEvent) => {
  refresh();
  startPolling();
  if (e.gamepad) welcome(e.gamepad);
};

const onDisconnected = () => {
  refresh();
  // The loop notices what is missing and stops by itself when nothing is left
  if (raf) {
    cancelAnimationFrame(raf);
    poll();
  }
};

/** Turns pads and wheels on for the whole app: plug it in (or press a button) and play */
export function useGamepad(context: PadContext): void {
  const latest = useRef(context);
  latest.current = context;
  if (ctx) ctx = context;
  useEffect(() => {
    ctx = latest.current;
    window.addEventListener('gamepadconnected', onConnected);
    window.addEventListener('gamepaddisconnected', onDisconnected);
    refresh();
    startPolling();
    for (const gp of navigator.getGamepads()) if (gp?.connected) welcome(gp);
    return () => {
      window.removeEventListener('gamepadconnected', onConnected);
      window.removeEventListener('gamepaddisconnected', onDisconnected);
      stop();
      ctx = null;
    };
  }, []);
}

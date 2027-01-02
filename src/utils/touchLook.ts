import { onMobileDriveReset } from './mobileControls';

const TOUCH_SPEED = 0.005; // rad/px

/** A finger put down in this lower left part of the picture takes the stick */
const STICK_ZONE = { width: 0.45, top: 0.35 };
/** How far the knob goes from the middle (px) */
export const STICK_RADIUS = 56;
const STICK_DEAD = 0.12;
const STICK_FULL = 0.94;

/** The stick in a hand: where its middle stands on the screen (px), and how far it is pushed (-1..1, +y up) */
export interface StickAt { left: number; top: number; x: number; y: number; full: boolean }
type StickListener = (at: StickAt | null) => void;

let listener: StickListener | null = null;
let letGo: (() => void) | null = null;
/** One stick on the screen at a time; without any, the whole picture turns the view. null = nobody holds it */
export function mountStick(onStick: StickListener): () => void {
  listener = onStick;
  return () => {
    if (listener !== onStick) return;
    letGo?.();
    onStick(null);
    listener = null;
  };
}

/** Push of a stick without its dead zone: 0..1 for 0..1 */
export const pastDead = (push: number): number => Math.min(1, Math.max(0, (push - STICK_DEAD) / (STICK_FULL - STICK_DEAD)));

let lastTouch = -Infinity;
/** After a tap browsers also report a mouse that is not there */
export const isMouseFromTouch = (): boolean => performance.now() - lastTouch < 1000;

interface TouchLook {
  /** May a finger turn the view? `onLook` gets the turn (rad, + = right / down) */
  canLook: () => boolean;
  onLook: (dx: number, dy: number) => void;
  canStick: () => boolean;
}

/** Fingers over `dom`: one holds the stick on the screen, if there is any, and another looks around */
export function attachTouchLook(dom: HTMLElement, { canLook, onLook, canStick }: TouchLook): () => void {
  let look: { id: number; x: number; y: number } | null = null;
  let stick: { id: number; x: number; y: number } | null = null;

  const dropStick = () => {
    if (!stick) return;
    stick = null;
    listener?.(null);
  };
  const release = () => {
    look = null;
    dropStick();
  };
  letGo = release;

  const onStart = (e: TouchEvent) => {
    lastTouch = performance.now();
    for (const t of Array.from(e.changedTouches)) {
      const at = { id: t.identifier, x: t.clientX, y: t.clientY };
      const rect = dom.getBoundingClientRect();
      const inZone = t.clientX - rect.left < rect.width * STICK_ZONE.width && t.clientY - rect.top > rect.height * STICK_ZONE.top;
      if (!stick && inZone && listener && canStick()) {
        stick = at;
        listener({ left: at.x, top: at.y, x: 0, y: 0, full: false });
      } else if (!look && canLook()) look = at;
    }
  };
  const moveStick = (from: { x: number; y: number }, t: Touch) => {
    // A panel has opened meanwhile
    if (!canStick()) return dropStick();
    let dx = t.clientX - from.x;
    let dy = t.clientY - from.y;
    const far = Math.hypot(dx, dy);
    if (far > STICK_RADIUS) {
      // The ring comes along with the thumb, so that turning back answers at once
      const k = STICK_RADIUS / far;
      from.x += dx * (1 - k);
      from.y += dy * (1 - k);
      dx *= k;
      dy *= k;
    }
    listener?.({ left: from.x, top: from.y, x: dx / STICK_RADIUS, y: -dy / STICK_RADIUS, full: far >= STICK_RADIUS * STICK_FULL });
  };
  const onMove = (e: TouchEvent) => {
    lastTouch = performance.now();
    if (look || stick) e.preventDefault(); // no page scroll or zoom
    for (const t of Array.from(e.changedTouches)) {
      if (stick?.id === t.identifier) moveStick(stick, t);
      else if (look?.id === t.identifier) {
        // The view follows the finger, like dragging with the mouse
        if (canLook()) onLook((t.clientX - look.x) * TOUCH_SPEED, (t.clientY - look.y) * TOUCH_SPEED);
        look.x = t.clientX;
        look.y = t.clientY;
      }
    }
  };
  const onEnd = (e: TouchEvent) => {
    lastTouch = performance.now();
    for (const t of Array.from(e.changedTouches)) {
      if (stick?.id === t.identifier) dropStick();
      else if (look?.id === t.identifier) look = null;
    }
  };
  dom.addEventListener('touchstart', onStart, { passive: true });
  dom.addEventListener('touchmove', onMove, { passive: false });
  dom.addEventListener('touchend', onEnd);
  dom.addEventListener('touchcancel', onEnd);
  // Switching apps may swallow the end of a touch
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  const stopListening = onMobileDriveReset(release);
  return () => {
    release();
    if (letGo === release) letGo = null;
    stopListening();
    dom.removeEventListener('touchstart', onStart);
    dom.removeEventListener('touchmove', onMove);
    dom.removeEventListener('touchend', onEnd);
    dom.removeEventListener('touchcancel', onEnd);
    window.removeEventListener('blur', release);
    document.removeEventListener('visibilitychange', release);
  };
}

/**
 * Chromium now and then reports one bogus movementX/Y of hundreds of pixels under pointer lock, most often
 * right after locking, on coming back to the window and after a dropped frame: the view would jump.
 * Ordinary movement passes through untouched.
 */

/** Ignored after locking the cursor or coming back to the window (ms) */
const SETTLE_MS = 100;
/** A single event this long (px)... */
const SPIKE_PX = 150;
/** ...and this many times the one before is suspicious */
const JUMP = 4;
/** How soon the next event has to back it up (ms): generous, the game may run at a few frames a second */
const CONFIRM_MS = 400;

export interface Movement {
  dx: number;
  dy: number;
}

export function createMouseFilter() {
  let quietUntil = 0;
  let lastSize = 0;
  let lastAt = -Infinity;
  let held: (Movement & { size: number; at: number }) | null = null;

  return {
    settle(now: number): void {
      quietUntil = now + SETTLE_MS;
      held = null;
      lastSize = 0;
    },
    /** The movement to apply, or null. A suspicious one waits for the next: a real flick goes on, then both count */
    push(dx: number, dy: number, now: number): Movement | null {
      if (now < quietUntil) return null;
      const size = Math.hypot(dx, dy);
      const waiting = held;
      held = null;
      const flick =
        waiting && now - waiting.at <= CONFIRM_MS && size >= waiting.size / JUMP && dx * waiting.dx + dy * waiting.dy > 0;
      if (!flick) {
        const before = now - lastAt <= CONFIRM_MS ? lastSize : 0;
        if (size > SPIKE_PX && size > before * JUMP) {
          held = { dx, dy, size, at: now };
          return null;
        }
      }
      lastSize = size;
      lastAt = now;
      return flick ? { dx: dx + waiting.dx, dy: dy + waiting.dy } : { dx, dy };
    },
  };
}

const filter = createMouseFilter();

/** For every mouse movement that turns a view or picks on the wheel */
export function filterMouse(dx: number, dy: number): Movement | null {
  return filter.push(dx, dy, performance.now());
}

if (typeof document !== 'undefined') {
  const settle = () => filter.settle(performance.now());
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement) settle();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) settle();
  });
  window.addEventListener('focus', settle);
}

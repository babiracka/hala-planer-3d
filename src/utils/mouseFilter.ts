/**
 * Chromium now and then reports one bogus movementX/Y of hundreds of pixels under pointer lock, most often
 * right after locking, on coming back to the window and after a dropped frame: the view would jump.
 * Ordinary movement passes through untouched.
 */

/** Ignored after locking the cursor or coming back to the window (ms) */
const SETTLE_MS = 100;
/** A single event this long (px)... */
const SPIKE_PX = 120;
/** ...and this many times longer than the turn so far, or against it, is suspicious */
const JUMP = 2;
/** The next event confirms it with at least this part of its length, the same way */
const CONFIRM_PART = 0.5;
/** How soon the next event has to back it up (ms): generous, the game may run at a few frames a second */
const CONFIRM_MS = 400;
/** After a dropped frame one event carries the movement of several: at most this many */
const MAX_MERGED = 3;

export interface Movement {
  dx: number;
  dy: number;
}

export function createMouseFilter() {
  let quietUntil = 0;
  let last = { dx: 0, dy: 0, size: 0, at: -Infinity, gap: 0 };
  let held: (Movement & { size: number; at: number }) | null = null;

  return {
    settle(now: number): void {
      quietUntil = now + SETTLE_MS;
      held = null;
      last = { dx: 0, dy: 0, size: 0, at: -Infinity, gap: 0 };
    },
    /**
     * The movement to apply, or null. A suspicious one waits for the next: a real flick goes on, then both count.
     * Otherwise it is cut to the pace of the turn so far, or dropped if it went against it
     */
    push(dx: number, dy: number, now: number): Movement | null {
      if (now < quietUntil) return null;
      const size = Math.hypot(dx, dy);
      const waiting = held;
      held = null;
      let extraX = 0;
      let extraY = 0;
      let confirmed = false;
      if (waiting && now - waiting.at <= CONFIRM_MS) {
        confirmed = size >= waiting.size * CONFIRM_PART && dx * waiting.dx + dy * waiting.dy > 0;
        const along = waiting.dx * last.dx + waiting.dy * last.dy > 0;
        const keep = confirmed ? 1 : along ? Math.min(1, last.size / waiting.size) : 0;
        extraX = waiting.dx * keep;
        extraY = waiting.dy * keep;
      }
      const gap = now - last.at;
      if (!confirmed && size > SPIKE_PX) {
        const turning = gap <= CONFIRM_MS;
        const merged = last.gap > 0 ? Math.max(1, Math.min(MAX_MERGED, gap / last.gap)) : 1;
        const against = dx * last.dx + dy * last.dy < 0;
        if (!turning || against || size > last.size * merged * JUMP) {
          held = { dx, dy, size, at: now };
          if (!turning) last = { dx: 0, dy: 0, size: 0, at: -Infinity, gap: 0 };
          return extraX || extraY ? { dx: extraX, dy: extraY } : null;
        }
      }
      last = { dx, dy, size, at: now, gap: gap <= CONFIRM_MS ? gap : 0 };
      return { dx: dx + extraX, dy: dy + extraY };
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

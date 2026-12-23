import { WHEEL_GESTURES, startGesture } from './playerMoves';

/**
 * State of the gesture wheel, shared by the walkthrough controller (key + mouse) and the
 * overlay (drawing + touch). `selected` = index into WHEEL_GESTURES, -1 = nothing (cancels).
 */

export interface WheelState {
  open: boolean;
  /** Opened with a tap: stays open until a segment is tapped */
  touch: boolean;
  selected: number;
}

const CLOSED: WheelState = { open: false, touch: false, selected: -1 };
/** Mouse travel (px) that selects a segment, and the farthest the virtual pointer goes */
const DEAD_ZONE = 28;
const REACH = 80;

let state = CLOSED;
let vx = 0;
let vy = 0;
const listeners = new Set<() => void>();

function set(next: WheelState): void {
  state = next;
  listeners.forEach((fn) => fn());
}

export function getWheel(): WheelState {
  return state;
}

export function subscribeWheel(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function openWheel(touch = false): void {
  vx = 0;
  vy = 0;
  set({ open: true, touch, selected: -1 });
}

function select(): void {
  let selected = -1;
  if (Math.hypot(vx, vy) >= DEAD_ZONE) {
    const n = WHEEL_GESTURES.length;
    selected = ((Math.round((Math.atan2(vx, -vy) / (Math.PI * 2)) * n) % n) + n) % n;
  }
  if (selected !== state.selected) set({ ...state, selected });
}

/** Pointer lock: only relative movement is known */
export function nudgeWheel(dx: number, dy: number): void {
  vx += dx;
  vy += dy;
  const d = Math.hypot(vx, vy);
  if (d > REACH) {
    vx *= REACH / d;
    vy *= REACH / d;
  }
  select();
}

/** Free cursor or finger: relative to the middle of the screen */
export function pointWheel(clientX: number, clientY: number): void {
  vx = clientX - window.innerWidth / 2;
  vy = clientY - window.innerHeight / 2;
  select();
}

export function closeWheel(commit: boolean): void {
  if (!state.open) return;
  const { selected } = state;
  set(CLOSED);
  if (commit && selected >= 0) startGesture(WHEEL_GESTURES[selected].id);
}

import { isLocalKnockedDown } from './playerKnockdown';
import { canStandAt, headroomAt } from './walkCollision';

/**
 * What somebody on foot can do besides walking: gestures, jumping and crouching.
 *
 * `localMoves` is our own state, advanced once per frame by the walkthrough controller. Other
 * players learn about it from optional fields of `player_pose` (see `writeMoves` / `readMoves`)
 * and play the same gesture / jump arc themselves. Poses live in components/objects/avatarMoves.ts.
 */

export type GestureId = 'wave' | 'thumb' | 'clap' | 'dance' | 'squat' | 'facepalm' | 'point' | 'come' | 'push' | 'cut';

export interface GestureDef {
  id: GestureId;
  label: string;
  icon: string;
  /** How long it plays (s) */
  duration: number;
  /** Outside camera: angle from the player's front (rad), distance (m), height looked at (m) */
  camAngle: number;
  camDist: number;
  lookY: number;
  /** Not in the wheel: the game itself starts it */
  hidden?: boolean;
}

/** In wheel order: clockwise, the first one at the top */
export const GESTURES: readonly GestureDef[] = [
  { id: 'wave', label: 'Machanie', icon: '👋', duration: 3, camAngle: 0.45, camDist: 2.4, lookY: 1.1 },
  { id: 'thumb', label: 'Kciuk w górę', icon: '👍', duration: 2.8, camAngle: 0.5, camDist: 2.1, lookY: 1.15 },
  { id: 'clap', label: 'Brawa', icon: '👏', duration: 3.6, camAngle: 0.5, camDist: 2.4, lookY: 1.1 },
  { id: 'dance', label: 'Taniec', icon: '🕺', duration: 9, camAngle: 0.35, camDist: 3, lookY: 1 },
  { id: 'squat', label: 'Przysiad słowiański', icon: '🌻', duration: 10, camAngle: 0.6, camDist: 2.4, lookY: 0.65 },
  { id: 'facepalm', label: 'Facepalm', icon: '🤦', duration: 3.4, camAngle: 0.5, camDist: 2.1, lookY: 1.15 },
  // From behind the shoulder: one has to see what is being pointed at
  { id: 'point', label: 'O, tam!', icon: '👉', duration: 3.2, camAngle: 2.6, camDist: 2.4, lookY: 1.3 },
  { id: 'come', label: 'Chodź tu', icon: '🫴', duration: 3.4, camAngle: 0.5, camDist: 2.3, lookY: 1.1 },
  // Stuck cars (qte/carRescue.ts). The order goes over the wire: new ones at the end
  { id: 'push', label: 'Pchanie', icon: '💪', duration: 60, camAngle: 2.2, camDist: 4.2, lookY: 1, hidden: true },
  // A catalytic converter (qte/catTheft.ts)
  { id: 'cut', label: 'Cięcie', icon: '🪚', duration: 60, camAngle: 2.3, camDist: 3.8, lookY: -0.1, hidden: true },
];
export const WHEEL_GESTURES = GESTURES.filter((g) => !g.hidden);

const BY_ID = new Map<string, GestureDef>(GESTURES.map((g) => [g.id, g]));

export function gestureDef(id: GestureId): GestureDef {
  return BY_ID.get(id)!;
}

// --- jump -----------------------------------------------------------------------------------

const GRAVITY = 11;
const JUMP_SPEED = 3.4; // ~0.53 m high, ~0.62 s long
const LAND_S = 0.22;

export interface JumpArc {
  /** Feet above the ground (m) and vertical speed (m/s) */
  h: number;
  v: number;
  airborne: boolean;
  /** Knees giving way after landing: seconds left */
  landT: number;
}

export function createJumpArc(): JumpArc {
  return { h: 0, v: 0, airborne: false, landT: 0 };
}

export function startJump(arc: JumpArc): boolean {
  if (arc.airborne) return false;
  arc.airborne = true;
  arc.v = JUMP_SPEED;
  arc.landT = 0;
  return true;
}

/** `maxH` = how high the feet may go before the head touches something */
export function stepJump(arc: JumpArc, dt: number, maxH: number): void {
  arc.landT = Math.max(0, arc.landT - dt);
  if (!arc.airborne) return;
  arc.v -= GRAVITY * dt;
  const next = arc.h + arc.v * dt;
  if (next > maxH) {
    // Bumped the head; when a low lintel came up in mid-air, come down quickly instead of snapping
    arc.v = Math.min(arc.v, 0);
    arc.h = Math.max(maxH, Math.min(next, arc.h - 3 * dt));
  } else {
    arc.h = next;
  }
  if (arc.h <= 0) {
    arc.h = 0;
    arc.v = 0;
    arc.airborne = false;
    arc.landT = LAND_S;
  }
}

/** 0..1..0 while the knees absorb a landing */
export function landingDip(arc: JumpArc): number {
  return arc.landT > 0 ? Math.sin((arc.landT / LAND_S) * Math.PI) : 0;
}

// --- local player ---------------------------------------------------------------------------

export const STAND_EYE = 1.7;
const CROUCH_EYE = 1.1;
/** Top of the head above the eyes, with a little air (m) */
const HEAD_ROOM = 0.1;
export const CROUCH_SPEED = 1.6;

export const localMoves = {
  /** 0 = standing, 1 = crouched (smoothed) */
  crouch: 0,
  /** Wants to be (or has to stay) down */
  crouching: false,
  jump: createJumpArc(),
  /** Number of jumps so far: others play one when it changes */
  jumps: 0,
  gesture: null as GestureId | null,
  gestureStartMs: 0,
  /** Touch button, toggled */
  touchCrouch: false,
};
export type PlayerMovesView = typeof localMoves;
let jumpAsked = false;

/** The gesture going on right now. By the clock, so it also ends in a background tab */
export function currentGesture(): GestureId | null {
  const m = localMoves;
  if (m.gesture && performance.now() - m.gestureStartMs > gestureDef(m.gesture).duration * 1000) m.gesture = null;
  return m.gesture;
}

export function startGesture(id: GestureId): void {
  if (isLocalKnockedDown() || localMoves.jump.airborne) return;
  localMoves.gesture = id;
  localMoves.gestureStartMs = performance.now();
}

export function cancelGesture(): void {
  localMoves.gesture = null;
}

export function askJump(): void {
  jumpAsked = true;
}

/** Not on foot any more (car, sofa, knocked down, planner) */
export function resetLocalMoves(): void {
  localMoves.crouch = 0;
  localMoves.crouching = false;
  localMoves.gesture = null;
  localMoves.jump.h = 0;
  localMoves.jump.v = 0;
  localMoves.jump.airborne = false;
  localMoves.jump.landT = 0;
  jumpAsked = false;
}

/** May we walk under a car that is only high enough for somebody crouching? */
export function isLow(): boolean {
  return localMoves.crouching && localMoves.crouch > 0.7;
}

/** Before the walking step. `moving` = a movement key is held */
export function stepLocalMoves(dt: number, crouchHeld: boolean, moving: boolean, x: number, z: number): void {
  const m = localMoves;
  const wasDown = m.crouching;
  m.crouching = crouchHeld || m.touchCrouch || (wasDown && !canStandAt(x, z));
  if (moving || (m.crouching && !wasDown)) m.gesture = null;
  m.crouch += ((m.crouching ? 1 : 0) - m.crouch) * (1 - Math.exp(-13 * dt));

  const jump = jumpAsked;
  jumpAsked = false;
  const maxH = Math.max(0, headroomAt(x, z) - STAND_EYE - HEAD_ROOM);
  if (jump && !m.crouching && m.crouch < 0.3 && maxH > 0.05 && startJump(m.jump)) {
    m.jumps++;
    m.gesture = null;
  }
  stepJump(m.jump, dt, maxH);
}

/** Eyes above the ground (m) */
export function localEyeHeight(): number {
  const m = localMoves;
  return STAND_EYE + (CROUCH_EYE - STAND_EYE) * m.crouch + m.jump.h - 0.07 * landingDip(m.jump);
}

// --- wire (optional fields of `player_pose`; older builds ignore and relay them) ------------

export interface MovesOnWire {
  crouch?: boolean;
  /** Jump counter */
  jump?: number;
  emote?: GestureId;
  /** Time since the gesture started (ms) */
  emoteT?: number;
}

export function writeMoves(out: MovesOnWire): void {
  const m = localMoves;
  if (m.crouching) out.crouch = true;
  if (m.jumps > 0) out.jump = m.jumps;
  const g = currentGesture();
  if (g) {
    out.emote = g;
    out.emoteT = Math.round(performance.now() - m.gestureStartMs);
  }
}

export function sanitizeMoves(raw: Record<string, unknown>, out: MovesOnWire): void {
  if (raw.crouch === true) out.crouch = true;
  if (typeof raw.jump === 'number' && Number.isFinite(raw.jump)) out.jump = raw.jump;
  const def = typeof raw.emote === 'string' ? BY_ID.get(raw.emote) : undefined;
  if (def) {
    out.emote = def.id;
    const t = typeof raw.emoteT === 'number' && Number.isFinite(raw.emoteT) ? raw.emoteT : 0;
    out.emoteT = Math.max(0, Math.min(def.duration * 1000, t));
  }
}

/**
 * Player presence: where every player in the multiplayer room is (`player_pose` packets).
 *
 * Owner of the `player_pose` wire message. Consumers (voice chat, avatars, …) read:
 *   - `localPlayerPose`         – our own pose, written every frame by <PlayerPresenceProbe>
 *   - `remotePlayerPosesRef`    – peerId → latest pose + smoothed (interpolated) pose
 *
 * Sending: 30 Hz while walking, less while sitting in a car (SEND_HZ in netTiers.ts); the host passes it on
 * less often to whoever is far away. When the local player switches to the planner ('plan') a few last packets
 * say so, then nothing until they're back.
 * Interpolation runs every frame from the probe (`stepRemotePlayerPoses`).
 * Cleanup: poses of players who left the roster are dropped; leaving the room clears all.
 */

import type { SampleTiming } from './netCodec';
import { Playback } from './netPlayback';
import { sanitizeMoves, writeMoves, type MovesOnWire } from './playerMoves';

export type PlayerMode = 'walk' | 'drive' | 'plan';

/** One player's pose as sent over the wire (`type: 'player_pose'` is added by the manager) */
export interface PlayerPose extends MovesOnWire {
  peerId: string;
  /** World position of the player's head / camera (m) */
  x: number;
  y?: number;
  z: number;
  /** Heading (rad), three.js convention: rotation about +Y, 0 = looking towards -Z */
  rotY: number;
  /** Look up (+) / down (−) (rad) */
  pitch?: number;
  mode: PlayerMode;
  /** Horizontal speed (m/s) */
  speed?: number;
  /** Sender's clock (ms, performance.now()) – only for ordering packets from the same sender */
  t: number;
}

/** A remote player as kept on our side */
export interface RemotePlayerPoseState {
  peerId: string;
  /** Latest pose received */
  target: PlayerPose;
  playback: Playback;
  /** Smoothed values, updated every frame: use these for rendering */
  x: number;
  y: number;
  z: number;
  rotY: number;
  pitch: number;
  mode: PlayerMode;
  speed: number;
  /** performance.now() on our side when `target` arrived */
  lastUpdateMs: number;
}

/** Our own pose (camera = eyes), written every frame by PlayerPresenceProbe */
export interface LocalPlayerPose {
  x: number;
  y: number;
  z: number;
  /** Forward (unit) */
  fx: number;
  fy: number;
  fz: number;
  /** Up (unit) */
  ux: number;
  uy: number;
  uz: number;
  mode: PlayerMode;
  /** Horizontal speed (m/s), smoothed */
  speed: number;
  /** At least one frame has been written */
  valid: boolean;
  /** Dev/test only: the probe stops following the camera so a test can place us by hand */
  frozen: boolean;
}

export const DEFAULT_EYE_HEIGHT = 1.7;
/** Silent for this long (crashed tab, lost link): consumers may treat the pose as stale */
export const POSE_STALE_MS = 3000;

export const localPlayerPose: LocalPlayerPose = {
  x: 0,
  y: DEFAULT_EYE_HEIGHT,
  z: 0,
  fx: 0,
  fy: 0,
  fz: -1,
  ux: 0,
  uy: 1,
  uz: 0,
  mode: 'plan',
  speed: 0,
  valid: false,
  frozen: false,
};

export const remotePlayerPosesRef: { current: Map<string, RemotePlayerPoseState> } = {
  current: new Map(),
};

export function localHeading(p: LocalPlayerPose = localPlayerPose): number {
  return Math.atan2(-p.fx, -p.fz);
}

export function localPitch(p: LocalPlayerPose = localPlayerPose): number {
  return Math.asin(Math.max(-1, Math.min(1, p.fy)));
}

/** Packet to send now, or null when nothing should go out (planner, already reported) */
export function buildLocalPose(peerId: string): Omit<PlayerPose, 'peerId'> | null {
  const p = localPlayerPose;
  if (!p.valid || !peerId) return null;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const pose: Omit<PlayerPose, 'peerId'> = {
    x: r2(p.x),
    y: r2(p.y),
    z: r2(p.z),
    rotY: r3(localHeading(p)),
    pitch: r3(localPitch(p)),
    mode: p.mode,
    speed: r2(p.speed),
    t: Math.round(performance.now()),
  };
  if (p.mode === 'walk') writeMoves(pose);
  return pose;
}

function finite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

const MODES: readonly PlayerMode[] = ['walk', 'drive', 'plan'];

/** Validate an untrusted packet into a PlayerPose (null = drop it) */
export function sanitizePlayerPose(raw: unknown, peerId: string): PlayerPose | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (!finite(m.x) || !finite(m.z)) return null;
  const mode = MODES.includes(m.mode as PlayerMode) ? (m.mode as PlayerMode) : 'walk';
  const pose: PlayerPose = {
    peerId,
    x: m.x,
    y: finite(m.y) ? m.y : undefined,
    z: m.z,
    rotY: finite(m.rotY) ? m.rotY : 0,
    pitch: finite(m.pitch) ? m.pitch : undefined,
    mode,
    speed: finite(m.speed) ? Math.max(0, m.speed) : undefined,
    t: finite(m.t) ? m.t : 0,
  };
  sanitizeMoves(m, pose);
  return pose;
}

/** Store a received pose; packets overtaken by a newer one from the same sender are dropped */
export function applyRemotePlayerPose(
  pose: PlayerPose, timing: SampleTiming = { t: Math.round(pose.t) & 0xffff, jump: 0, tier: 0 }
): void {
  const map = remotePlayerPosesRef.current;
  const existing = map.get(pose.peerId);
  const now = performance.now();
  const y = pose.y ?? DEFAULT_EYE_HEIGHT;
  const playback = existing?.playback ?? new Playback();
  const motion = { x: pose.x, y, z: pose.z, rotY: pose.rotY, aux: pose.pitch ?? 0, vx: 0, vz: 0 };
  if (!playback.push(motion, timing, now, false)) return;
  if (existing) {
    existing.target = pose;
    existing.mode = pose.mode;
    existing.speed = pose.speed ?? 0;
    existing.lastUpdateMs = now;
  } else {
    map.set(pose.peerId, {
      peerId: pose.peerId,
      target: pose,
      playback,
      x: pose.x,
      y,
      z: pose.z,
      rotY: pose.rotY,
      pitch: pose.pitch ?? 0,
      mode: pose.mode,
      speed: pose.speed ?? 0,
      lastUpdateMs: now,
    });
  }
}

/** Move every remote pose on (called once per frame) */
export function stepRemotePlayerPoses(deltaSec: number): void {
  const now = performance.now();
  for (const s of remotePlayerPosesRef.current.values()) {
    s.playback.step(now, deltaSec);
    const { x, y, z, rotY, aux } = s.playback.out;
    s.x = x;
    s.y = y;
    s.z = z;
    s.rotY = rotY;
    s.pitch = aux;
  }
}

/** Keep only players still in the room */
export function pruneRemotePlayerPoses(rosterPeerIds: Iterable<string>): void {
  const keep = new Set(rosterPeerIds);
  for (const id of Array.from(remotePlayerPosesRef.current.keys())) {
    if (!keep.has(id)) remotePlayerPosesRef.current.delete(id);
  }
}

export function clearRemotePlayerPoses(): void {
  remotePlayerPosesRef.current.clear();
}

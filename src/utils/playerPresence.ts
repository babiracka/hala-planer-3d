/**
 * Where the other players are standing: the `player_pose` stream (~10 Hz) turned into poses the
 * avatars can follow smoothly. The wire packet lives in multiplayer.ts; this module owns the
 * receiving side (`ingestPlayerPose`) and what renderers read (`getRemotePlayerPoses`).
 */
import type { MultiplayerPlayer, PlayerPosePacket } from './multiplayer';

/** walk = on foot in the walkthrough, drive = seated in a car, plan = in the 3D/2D planner */
export type PlayerPoseMode = 'walk' | 'drive' | 'plan';

export interface RemotePlayerPose {
  peerId: string;
  mode: PlayerPoseMode;
  /** Newest position from the wire (feet / camera ground point, world units) */
  x: number;
  z: number;
  /** Facing angle: forward = (sin rotY, cos rotY), same convention as cars */
  rotY: number;
  /** Velocity estimated from the last two samples (m/s), for extrapolating between packets */
  vx: number;
  vz: number;
  /** performance.now() of the newest sample */
  lastUpdateMs: number;
}

/** Interval between local pose packets while walking (10 Hz) and while planning / driving */
export const POSE_SEND_INTERVAL_MS = 100;
export const POSE_IDLE_SEND_INTERVAL_MS = 1000;
/** A pose older than this is hidden (tab crashed, player left without the host noticing yet) */
export const POSE_STALE_MS = 5000;

const remotePoses = new Map<string, RemotePlayerPose>();

/** Interface the renderer reads: every known remote player's latest pose */
export function getRemotePlayerPoses(): Iterable<RemotePlayerPose> {
  return remotePoses.values();
}

export function getRemotePlayerPose(peerId: string): RemotePlayerPose | undefined {
  return remotePoses.get(peerId);
}

function toMode(raw: unknown): PlayerPoseMode {
  // 'world' is what the voice chat branch sends for "standing in the world"
  if (raw === 'drive') return 'drive';
  if (raw === 'plan') return 'plan';
  return 'walk';
}

function finite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

/** Feed one received packet (already relayed / filtered by MultiplayerManager) */
export function ingestPlayerPose(packet: PlayerPosePacket): void {
  if (!packet || typeof packet.peerId !== 'string') return;
  if (!finite(packet.x) || !finite(packet.z) || !finite(packet.rotY)) return;
  const now = performance.now();
  const mode = toMode(packet.mode);
  const prev = remotePoses.get(packet.peerId);
  if (!prev) {
    remotePoses.set(packet.peerId, {
      peerId: packet.peerId,
      mode,
      x: packet.x,
      z: packet.z,
      rotY: packet.rotY,
      vx: 0,
      vz: 0,
      lastUpdateMs: now,
    });
    return;
  }
  const dt = (now - prev.lastUpdateMs) / 1000;
  if (dt > 0.02 && dt < 1.5 && prev.mode === 'walk' && mode === 'walk') {
    // Smooth the estimate a bit: packets arrive with jitter
    const nvx = (packet.x - prev.x) / dt;
    const nvz = (packet.z - prev.z) / dt;
    prev.vx = prev.vx * 0.3 + nvx * 0.7;
    prev.vz = prev.vz * 0.3 + nvz * 0.7;
  } else {
    prev.vx = 0;
    prev.vz = 0;
  }
  prev.mode = mode;
  prev.x = packet.x;
  prev.z = packet.z;
  prev.rotY = packet.rotY;
  prev.lastUpdateMs = now;
}

/** Drop poses of players no longer in the room (and our own, should it ever come back to us) */
export function prunePlayerPoses(players: MultiplayerPlayer[], localPeerId: string | null): void {
  const ids = new Set(players.map((p) => p.peerId));
  for (const id of Array.from(remotePoses.keys())) {
    if (!ids.has(id) || id === localPeerId) remotePoses.delete(id);
  }
}

export function clearPlayerPoses(): void {
  remotePoses.clear();
}

// ---------------------------------------------------------------------------------------------
// Player colours. The roster carries none, so every client derives the same colour per player:
// hash of the peerId, then the next free palette slot in roster order (roster order is the same
// on every client, so collisions resolve identically everywhere).

export const PLAYER_PALETTE = [
  '#e4572e', // vermilion
  '#2e86de', // blue
  '#f4c20d', // yellow
  '#17a589', // teal
  '#8e44ad', // purple
  '#ef6fa8', // pink
  '#6ab04c', // green
  '#ff8f1f', // orange
  '#1b2a6b', // navy
  '#9b5d3a', // brown
] as const;

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function assignPlayerColors(players: MultiplayerPlayer[]): Record<string, string> {
  const taken = new Set<number>();
  const out: Record<string, string> = {};
  for (const p of players) {
    let slot = hashString(p.peerId) % PLAYER_PALETTE.length;
    for (let i = 0; i < PLAYER_PALETTE.length && taken.has(slot); i++) {
      slot = (slot + 1) % PLAYER_PALETTE.length;
    }
    taken.add(slot);
    out[p.peerId] = PLAYER_PALETTE[slot];
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Dev-only stand-in for other players: `?poseBot=N` walks N fake players around the hall.
// Driven by Date.now() + setInterval, so it keeps moving even when its tab is in the background.

const BOT_PATHS: Array<Array<[number, number]>> = [
  // Up and down the central corridor (Z 5.75..8.75), with a detour into bay 3
  [
    [2, 7.25],
    [21.3, 7.25],
    [21.3, 2.5],
    [21.3, 7.25],
  ],
  // Out through the gate onto the yard and back
  [
    [5, 7.25],
    [-6, 7.25],
    [-6, 16],
    [-6, 7.25],
  ],
  // Into bay 1 and along the corridor
  [
    [9.7, 7.25],
    [9.7, 2.2],
    [9.7, 7.25],
    [16, 7.25],
  ],
];

function samplePath(path: Array<[number, number]>, distance: number): { x: number; z: number; rotY: number } {
  let total = 0;
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  let d = ((distance % total) + total) % total;
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= len) {
      const t = len > 0 ? d / len : 0;
      return {
        x: a[0] + (b[0] - a[0]) * t,
        z: a[1] + (b[1] - a[1]) * t,
        rotY: Math.atan2(b[0] - a[0], b[1] - a[1]),
      };
    }
    d -= len;
  }
  return { x: path[0][0], z: path[0][1], rotY: 0 };
}

/**
 * Scripted walk along one of the bot paths at `speed` m/s, pausing 3 s out of every 12 s
 * (to show idle). `t` = seconds since start.
 */
export function scriptedWalkPose(
  t: number,
  pathIndex: number,
  speed: number
): { x: number; z: number; rotY: number } {
  const path = BOT_PATHS[pathIndex % BOT_PATHS.length];
  const cycle = t % 12;
  const moving = cycle < 9;
  const walked = Math.floor(t / 12) * 9 * speed + Math.min(cycle, 9) * speed;
  const p = samplePath(path, walked + pathIndex * 7);
  if (!moving) p.rotY += Math.sin(t * 0.8) * 0.6; // looking around while standing
  return p;
}

export interface PoseBot {
  player: MultiplayerPlayer;
  stop: () => void;
}

/** Fake remote players fed through the same ingest path as real packets (dev testing only) */
export function startPoseBots(count: number): PoseBot[] {
  const bots: PoseBot[] = [];
  for (let i = 0; i < Math.min(count, 7); i++) {
    const peerId = `pose-bot-${i}`;
    // Alternate a stroll (1.6 m/s) and a run (5.5 m/s)
    const speed = i % 2 === 0 ? 1.6 : 5.5;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const p = scriptedWalkPose((Date.now() - start) / 1000, i, speed);
      ingestPlayerPose({ type: 'player_pose', peerId, x: p.x, y: 0, z: p.z, rotY: p.rotY, mode: 'walk' });
    }, POSE_SEND_INTERVAL_MS);
    bots.push({
      player: { peerId, nickname: `Bot ${i + 1}`, carId: null, isHost: false },
      stop: () => {
        window.clearInterval(timer);
        remotePoses.delete(peerId);
      },
    });
  }
  return bots;
}

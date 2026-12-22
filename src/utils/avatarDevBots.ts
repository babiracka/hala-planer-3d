/**
 * Dev-only stand-ins for testing player avatars (never active in production builds):
 * - `?poseBot=N`: N fake remote players walking around the hall, fed into `remotePlayerPosesRef`
 *   exactly like received `player_pose` packets.
 * - `?gestureBots=1`: a row of still figures in the corridor, each repeating one gesture.
 * - `?walkBot=1`: our own pose walks a scripted corridor loop and is sent to the room as usual.
 *   Lets a two-tab test show a moving figure while the sending tab is in the background
 *   (background tabs get no animation frames, so real WASD walking stops there).
 * Driven by Date.now() + setInterval, so they keep running in background tabs.
 */
import { getGroundY } from './geometry';
import { isLocalKnockedDown } from './playerKnockdown';
import { GESTURES } from './playerMoves';
import {
  applyRemotePlayerPose,
  DEFAULT_EYE_HEIGHT,
  localPlayerPose,
  remotePlayerPosesRef,
  type PlayerMode,
} from './playerPresence';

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

const TICK_MS = 100;

/** Point at `distance` along a closed polyline; `heading` = three.js rotY (0 = towards -Z) */
function samplePath(path: Array<[number, number]>, distance: number): { x: number; z: number; heading: number } {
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
        heading: Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])),
      };
    }
    d -= len;
  }
  return { x: path[0][0], z: path[0][1], heading: 0 };
}

/** Walk at `speed` m/s for 9 s, then stand and look around for 3 s (to show idle) */
function scriptedWalk(t: number, pathIndex: number, speed: number) {
  const cycle = t % 12;
  const moving = cycle < 9;
  const walked = Math.floor(t / 12) * 9 * speed + Math.min(cycle, 9) * speed;
  const p = samplePath(BOT_PATHS[pathIndex % BOT_PATHS.length], walked + pathIndex * 7);
  return {
    x: p.x,
    z: p.z,
    heading: moving ? p.heading : p.heading + Math.sin(t * 0.8) * 0.6,
    speed: moving ? speed : 0,
  };
}

export interface PoseBot {
  peerId: string;
  nickname: string;
  stop: () => void;
}

export function startPoseBots(count: number): PoseBot[] {
  const bots: PoseBot[] = [];
  for (let i = 0; i < Math.min(count, 15); i++) {
    const peerId = `pose-bot-${i}`;
    const speed = i % 2 === 0 ? 1.6 : 5.5; // stroll / run
    const start = Date.now();
    const timer = window.setInterval(() => {
      const w = scriptedWalk((Date.now() - start) / 1000, i, speed);
      applyRemotePlayerPose({
        peerId,
        x: w.x,
        y: getGroundY(w.x, w.z) + DEFAULT_EYE_HEIGHT,
        z: w.z,
        rotY: w.heading,
        mode: 'walk',
        speed: w.speed,
        t: performance.now(),
      });
    }, TICK_MS);
    bots.push({
      peerId,
      nickname: `Bot ${i + 1}`,
      stop: () => {
        window.clearInterval(timer);
        remotePlayerPosesRef.current.delete(peerId);
      },
    });
  }
  return bots;
}

/** One figure per gesture, in a row along the corridor, facing the gate */
export function startGestureBots(): PoseBot[] {
  return GESTURES.map((g, i) => {
    const peerId = `pose-bot-g-${g.id}`;
    const start = Date.now();
    const timer = window.setInterval(() => {
      const t = Date.now() - start;
      applyRemotePlayerPose({
        peerId, x: 3, y: DEFAULT_EYE_HEIGHT, z: 2.6 + i * 1.05, rotY: Math.PI / 2,
        mode: 'walk', speed: 0, t: performance.now(), emote: g.id, emoteT: t % (g.duration * 1000),
      });
    }, TICK_MS);
    return {
      peerId,
      nickname: g.label,
      stop: () => {
        window.clearInterval(timer);
        remotePlayerPosesRef.current.delete(peerId);
      },
    };
  });
}

/**
 * Our own pose walks the corridor loop while we're on foot (the camera stays where it is).
 * `getMode` = what the player is doing right now; outside 'walk' the probe follows the camera.
 */
export function startWalkBot(getMode: () => PlayerMode): () => void {
  const start = Date.now();
  const timer = window.setInterval(() => {
    const p = localPlayerPose;
    if (getMode() !== 'walk') {
      p.frozen = false;
      return;
    }
    if (isLocalKnockedDown()) return;
    const w = scriptedWalk((Date.now() - start) / 1000, 0, 1.6);
    p.frozen = true;
    p.mode = 'walk';
    p.valid = true;
    p.x = w.x;
    p.y = getGroundY(w.x, w.z) + DEFAULT_EYE_HEIGHT;
    p.z = w.z;
    p.fx = -Math.sin(w.heading);
    p.fy = 0;
    p.fz = -Math.cos(w.heading);
    p.speed = w.speed;
  }, TICK_MS);
  return () => {
    window.clearInterval(timer);
    localPlayerPose.frozen = false;
  };
}

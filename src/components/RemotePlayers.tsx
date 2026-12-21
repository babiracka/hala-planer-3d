import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { CameraMode } from '../types';
import { clampWalkthroughPosition, getGroundY } from '../utils/geometry';
import type { MultiplayerPlayer, PlayerPosePacket } from '../utils/multiplayer';
import {
  assignPlayerColors,
  getRemotePlayerPose,
  POSE_IDLE_SEND_INTERVAL_MS,
  POSE_SEND_INTERVAL_MS,
  POSE_STALE_MS,
  scriptedWalkPose,
  startPoseBots,
  type PoseBot,
} from '../utils/playerPresence';
import { markReflectorDirty, requestShadowMapUpdate } from '../utils/renderControl';
import { SpriteLabel } from './ui/SpriteLabel';
import {
  animateAvatar,
  createAvatarAnimState,
  PlayerAvatar,
  type AvatarRig,
} from './objects/PlayerAvatar';

/** Nick badges further than this from the camera are hidden (m) */
const LABEL_MAX_DISTANCE = 28;
/** Beyond this jump the avatar teleports instead of sliding (respawn, joined mid-walk) */
const SNAP_DISTANCE = 8;
/** How far past the newest packet a walker is extrapolated (s) */
const MAX_EXTRAPOLATION_S = 0.3;
const BODY_RADIUS = 0.3;

const camPos = new THREE.Vector3();
const camDir = new THREE.Vector3();
const clamped: [number, number] = [0, 0];
let lastShadowTick = 0;

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export interface PlayerAvatarsProps {
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  /** Local player's pose, ~10 Hz while walking (send it to the room) */
  onLocalPose?: (pose: Omit<PlayerPosePacket, 'type' | 'peerId'>) => void;
}

interface RemotePlayersProps extends PlayerAvatarsProps {
  cameraMode: CameraMode;
  drivingCarId: string | null;
}

/**
 * Other players as walking figures (plus the local pose broadcaster). Reads poses through
 * playerPresence's `getRemotePlayerPose`, so it does not care whether they came from the wire
 * or from the dev pose bots (`?poseBot=N`).
 */
export const RemotePlayers: React.FC<RemotePlayersProps> = ({
  players,
  localPeerId,
  onLocalPose,
  cameraMode,
  drivingCarId,
}) => {
  const bots = usePoseBots();
  const everyone = useMemo(
    () => (bots.length ? [...players, ...bots.map((b) => b.player)] : players),
    [players, bots]
  );
  const colors = useMemo(() => assignPlayerColors(everyone), [everyone]);

  return (
    <>
      {onLocalPose && (
        <LocalPoseBroadcaster cameraMode={cameraMode} drivingCarId={drivingCarId} onLocalPose={onLocalPose} />
      )}
      {everyone
        .filter((p) => p.peerId !== localPeerId)
        .map((p) => (
          <RemotePlayerAvatar
            key={p.peerId}
            player={p}
            color={colors[p.peerId]}
          />
        ))}
    </>
  );
};

const RemotePlayerAvatar: React.FC<{
  player: MultiplayerPlayer;
  color: string;
}> = ({ player, color }) => {
  const rig = useRef<AvatarRig>(null);
  const label = useRef<THREE.Group>(null);
  const anim = useMemo(() => createAvatarAnimState(), []);
  const st = useRef({ ready: false, x: 0, z: 0, bodyYaw: 0 });
  const playerRef = useRef(player);
  playerRef.current = player;
  const { camera } = useThree();

  useFrame((_, delta) => {
    const r = rig.current;
    if (!r) return;
    const s = st.current;
    const pose = getRemotePlayerPose(player.peerId);
    const now = performance.now();
    // Seated in a car (roster carId): the car itself carries the nick badge, the figure hides
    const driving = Boolean(playerRef.current.carId);
    const visible = Boolean(pose && pose.mode === 'world' && !driving && now - pose.lastUpdateMs < POSE_STALE_MS);
    r.root.visible = visible;
    if (!visible || !pose) {
      s.ready = false;
      return;
    }

    const dt = Math.min(delta, 0.05);
    const ahead = Math.min((now - pose.lastUpdateMs) / 1000, MAX_EXTRAPOLATION_S);
    const tx = pose.x + pose.vx * ahead;
    const tz = pose.z + pose.vz * ahead;

    const prevX = s.x;
    const prevZ = s.z;
    if (!s.ready || Math.hypot(tx - s.x, tz - s.z) > SNAP_DISTANCE) {
      s.x = tx;
      s.z = tz;
      s.bodyYaw = pose.rotY;
      s.ready = true;
    } else {
      const k = 1 - Math.exp(-12 * dt);
      s.x += (tx - s.x) * k;
      s.z += (tz - s.z) * k;
    }
    // Interpolation may cut a corner through a door jamb: keep the body out of walls. The gate
    // counts as open: its state is per player, and the sender already respected their own.
    clampWalkthroughPosition(s.x, s.z, BODY_RADIUS, true, clamped);
    s.x = clamped[0];
    s.z = clamped[1];

    const mx = s.x - prevX;
    const mz = s.z - prevZ;
    const groundSpeed = dt > 0 ? Math.hypot(mx, mz) / dt : 0;

    // Face where we walk; when backing up or standing, face where the player looks
    let targetYaw = pose.rotY;
    if (groundSpeed > 0.6) {
      const moveYaw = Math.atan2(mx, mz);
      if (Math.abs(wrapAngle(moveYaw - pose.rotY)) < 1.9) targetYaw = moveYaw;
    }
    s.bodyYaw = wrapAngle(s.bodyYaw + wrapAngle(targetYaw - s.bodyYaw) * (1 - Math.exp(-9 * dt)));
    const headYaw = Math.max(-1.1, Math.min(1.1, wrapAngle(pose.rotY - s.bodyYaw)));

    r.root.position.set(s.x, getGroundY(s.x, s.z), s.z);
    r.root.rotation.y = s.bodyYaw;
    animateAvatar(r, anim, groundSpeed, headYaw, dt);

    if (label.current) {
      camPos.copy(camera.position);
      label.current.visible = camPos.distanceToSquared(r.root.position) < LABEL_MAX_DISTANCE * LABEL_MAX_DISTANCE;
    }

    if (groundSpeed > 0.05) {
      const t = now / 1000;
      if (t - lastShadowTick > 0.05) {
        lastShadowTick = t;
        requestShadowMapUpdate(1);
        markReflectorDirty();
      }
    }
  });

  return (
    <PlayerAvatar ref={rig} color={color}>
      <group ref={label}>
        <SpriteLabel position={[0, 2.12, 0]} text={player.nickname} variant="object" height={0.34} />
      </group>
    </PlayerAvatar>
  );
};

/**
 * Reports the local player's pose: 10 Hz in the world (walking or driving), 1 Hz in the planner.
 * Runs on a timer reading the camera as of the last rendered frame, so a player whose tab is in
 * the background (no animation frames) keeps being seen where they stand instead of timing out.
 * Dev: `?walkBot=1` walks the local pose along a scripted path instead (two-tab testing).
 */
const LocalPoseBroadcaster: React.FC<{
  cameraMode: CameraMode;
  drivingCarId: string | null;
  onLocalPose: (pose: Omit<PlayerPosePacket, 'type' | 'peerId'>) => void;
}> = ({ cameraMode, drivingCarId, onLocalPose }) => {
  const { camera } = useThree();
  const stateRef = useRef({ cameraMode, drivingCarId, onLocalPose });
  stateRef.current = { cameraMode, drivingCarId, onLocalPose };

  useEffect(() => {
    const walkBot =
      import.meta.env.DEV && new URLSearchParams(window.location.search).get('walkBot') === '1';
    const start = Date.now();
    let tick = 0;
    const timer = window.setInterval(() => {
      tick++;
      const st = stateRef.current;
      const mode: PlayerPosePacket['mode'] = st.cameraMode === 'walkthrough' ? 'world' : 'plan';
      const every = mode === 'world' ? 1 : POSE_IDLE_SEND_INTERVAL_MS / POSE_SEND_INTERVAL_MS;
      if (tick % every !== 0) return;
      camera.getWorldDirection(camDir);
      let { x, y, z } = camera.position;
      let rotY = Math.atan2(camDir.x, camDir.z);
      if (walkBot && mode === 'world' && !st.drivingCarId) {
        const p = scriptedWalkPose((Date.now() - start) / 1000, 0, 1.6);
        x = p.x;
        z = p.z;
        y = getGroundY(x, z) + 1.7;
        rotY = p.rotY;
      }
      st.onLocalPose({ x, y, z, rotY, mode });
    }, POSE_SEND_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [camera]);
  return null;
};

/** Dev only: `?poseBot=N` adds N fake walking players (see playerPresence.startPoseBots) */
function usePoseBots(): PoseBot[] {
  const [bots, setBots] = useState<PoseBot[]>([]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const n = Number(new URLSearchParams(window.location.search).get('poseBot'));
    if (!Number.isFinite(n) || n <= 0) return;
    const started = startPoseBots(n);
    setBots(started);
    return () => started.forEach((b) => b.stop());
  }, []);
  return bots;
}

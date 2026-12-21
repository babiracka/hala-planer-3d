import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { CameraMode } from '../types';
import { clampWalkthroughPosition, getGroundY } from '../utils/geometry';
import type { MultiplayerPlayer, PlayerPosePacket, RemoteCarLiveState } from '../utils/multiplayer';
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
  gateOpen: boolean;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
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
  gateOpen,
  remoteCarStatesRef,
}) => {
  const bots = usePoseBots();
  const everyone = useMemo(
    () => (bots.length ? [...players, ...bots.map((b) => b.player)] : players),
    [players, bots]
  );
  const colors = useMemo(() => assignPlayerColors(everyone), [everyone]);
  const gateOpenRef = useRef(gateOpen);
  gateOpenRef.current = gateOpen;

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
            gateOpenRef={gateOpenRef}
            remoteCarStatesRef={remoteCarStatesRef}
          />
        ))}
    </>
  );
};

const RemotePlayerAvatar: React.FC<{
  player: MultiplayerPlayer;
  color: string;
  gateOpenRef: React.MutableRefObject<boolean>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
}> = ({ player, color, gateOpenRef, remoteCarStatesRef }) => {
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
    const carId = playerRef.current.carId;
    // Seated in a car: the car itself carries the nick badge, the figure stays hidden
    const driving =
      pose?.mode === 'drive' || Boolean(carId && remoteCarStatesRef?.current.has(carId));
    const visible = Boolean(pose && pose.mode === 'walk' && !driving && now - pose.lastUpdateMs < POSE_STALE_MS);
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
    // Interpolation may cut a corner through a door jamb: keep the body out of walls
    const [cx, cz] = clampWalkthroughPosition(s.x, s.z, BODY_RADIUS, gateOpenRef.current);
    s.x = cx;
    s.z = cz;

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
 * Reports the local player's pose: 10 Hz on foot, 1 Hz in a car or the planner. The camera is
 * sampled every frame, but packets go out from a timer, so a player whose tab is in the
 * background (no animation frames) keeps being seen where they stand instead of timing out.
 * Dev: `?walkBot=1` walks the local pose along a scripted path instead (two-tab testing).
 */
const LocalPoseBroadcaster: React.FC<{
  cameraMode: CameraMode;
  drivingCarId: string | null;
  onLocalPose: (pose: Omit<PlayerPosePacket, 'type' | 'peerId'>) => void;
}> = ({ cameraMode, drivingCarId, onLocalPose }) => {
  const { camera } = useThree();
  const sample = useRef({ x: 1.5, y: 0, z: 7.25, rotY: Math.PI / 2 });
  const mode: PlayerPosePacket['mode'] =
    cameraMode !== 'walkthrough' ? 'plan' : drivingCarId ? 'drive' : 'walk';
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const dir = useMemo(() => new THREE.Vector3(), []);
  const onPoseRef = useRef(onLocalPose);
  onPoseRef.current = onLocalPose;

  useFrame(() => {
    if (modeRef.current !== 'walk') return;
    camera.getWorldDirection(dir);
    const s = sample.current;
    s.x = camera.position.x;
    s.y = camera.position.y - 1.7;
    s.z = camera.position.z;
    s.rotY = Math.atan2(dir.x, dir.z);
  });

  useEffect(() => {
    const walkBot =
      import.meta.env.DEV && new URLSearchParams(window.location.search).get('walkBot') === '1';
    const start = Date.now();
    let tick = 0;
    const timer = window.setInterval(() => {
      tick++;
      const m = modeRef.current;
      const s = sample.current;
      if (walkBot && m === 'walk') {
        const p = scriptedWalkPose((Date.now() - start) / 1000, 0, 1.6);
        s.x = p.x;
        s.z = p.z;
        s.rotY = p.rotY;
      }
      const every = m === 'walk' ? 1 : POSE_IDLE_SEND_INTERVAL_MS / POSE_SEND_INTERVAL_MS;
      if (tick % every !== 0) return;
      onPoseRef.current({ x: s.x, y: s.y, z: s.z, rotY: s.rotY, mode: m });
    }, POSE_SEND_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);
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

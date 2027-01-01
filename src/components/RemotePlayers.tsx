import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { isOnSite } from '../city/bounds';
import { useFrame, useThree } from '@react-three/fiber';
import { useIsChampion } from '../league/league';
import type { CameraMode } from '../types';
import { clampWalkthroughPosition, getGroundY } from '../utils/geometry';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { POSE_STALE_MS, remotePlayerPosesRef, type PlayerMode } from '../utils/playerPresence';
import { assignPlayerColors } from '../utils/playerColors';
import { startGestureBots, startPoseBots, startWalkBot, type PoseBot } from '../utils/avatarDevBots';
import {
  applyFlightPose,
  createFlightPose,
  dropRemoteKnockdown,
  resetFlightPose,
  sampleRemoteKnockdown,
} from '../utils/playerKnockdown';
import { markReflectorDirty, requestMovingShadow } from '../utils/renderControl';
import { voiceChat } from '../utils/voiceChat';
import {
  applyMoves,
  createAvatarMoves,
  followRemoteMoves,
  relaxMoves,
  resetAvatarMoves,
} from './objects/avatarMoves';
import { SpriteLabel } from './ui/SpriteLabel';
import {
  animateAvatar,
  createAvatarAnimState,
  PlayerAvatar,
  type AvatarRig,
} from './objects/PlayerAvatar';

/** Nick badges further than this from the camera are hidden (m) */
const LABEL_MAX_DISTANCE = 28;
const BODY_RADIUS = 0.3;
/** Further than this a figure slides along without moving its limbs, then is not drawn at all (m) */
const ANIMATE_DISTANCE = 90;
const DRAW_DISTANCE = 300;
/** Nearer than this (m) another player stands in our own head */
const INSIDE = 0.4;

const camPos = new THREE.Vector3();
const clamped: [number, number] = [0, 0];
const flight = createFlightPose();
let lastShadowTick = 0;

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export interface PlayerAvatarsProps {
  players: MultiplayerPlayer[];
  localPeerId: string | null;
}

interface RemotePlayersProps extends PlayerAvatarsProps {
  cameraMode: CameraMode;
  /** We sit in a car, at the wheel or as a passenger */
  seated: boolean;
}

/**
 * Other players as walking figures. Read-only consumer of player presence: poses arrive (and are
 * smoothed every frame by <PlayerPresenceProbe>) in `remotePlayerPosesRef`; sending our own pose
 * is usePlayerPresence's job. Dev: `?poseBot=N` adds fake walkers, `?walkBot=1` walks our own
 * sent pose along a scripted path (see avatarDevBots.ts).
 */
export const RemotePlayers: React.FC<RemotePlayersProps> = ({
  players,
  localPeerId,
  cameraMode,
  seated,
}) => {
  const bots = usePoseBots();
  const localMode: PlayerMode = cameraMode !== 'walkthrough' ? 'plan' : seated ? 'drive' : 'walk';
  useWalkBot(localMode);

  const everyone = useMemo(
    () =>
      bots.length
        ? [
            ...players,
            ...bots.map((b) => ({ peerId: b.peerId, nickname: b.nickname, carId: null, isHost: false })),
          ]
        : players,
    [players, bots]
  );
  const colors = useMemo(() => assignPlayerColors(everyone), [everyone]);

  return (
    <>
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
  const champion = useIsChampion(player.nickname);
  const rig = useRef<AvatarRig>(null);
  // Read here, so somebody talking does not render the whole scene again
  const speaking = useSyncExternalStore(voiceChat.subscribe, () => voiceChat.getState().speaking.has(player.peerId));
  const label = useRef<THREE.Group>(null);
  const anim = useMemo(() => createAvatarAnimState(), []);
  const moves = useMemo(createAvatarMoves, []);
  const st = useRef({ ready: false, x: 0, z: 0, bodyYaw: 0, flying: false });
  const playerRef = useRef(player);
  playerRef.current = player;
  const { camera } = useThree();

  useFrame((_, delta) => {
    const r = rig.current;
    if (!r) return;
    const s = st.current;
    const pose = remotePlayerPosesRef.current.get(player.peerId);
    const now = performance.now();
    const flat = (camera as THREE.OrthographicCamera).isOrthographicCamera;
    const distance = pose && !flat ? Math.hypot(pose.x - camera.position.x, pose.z - camera.position.z) : 0;
    // Seated in a car ('drive', or a place in one in the roster): the car carries the nick badge
    const visible = Boolean(
      pose &&
        pose.mode === 'walk' &&
        !playerRef.current.carId &&
        !playerRef.current.ride &&
        now - pose.lastUpdateMs < POSE_STALE_MS &&
        distance < DRAW_DISTANCE &&
        // Standing in the very same spot (everybody starts in one): their head would fill our view
        (flat || distance > INSIDE || Math.abs(pose.y - camera.position.y) > 1)
    );
    r.root.visible = visible;
    if (!visible || !pose) {
      s.ready = false;
      resetAvatarMoves(moves);
      dropRemoteKnockdown(player.peerId);
      if (s.flying) {
        s.flying = false;
        resetFlightPose(r);
      }
      return;
    }

    // Hit by a car: play the flight; getting up eases into the pose the player reports
    if (sampleRemoteKnockdown(player.peerId, pose.x, pose.z, pose.rotY + Math.PI, flight)) {
      s.flying = true;
      s.ready = false;
      resetAvatarMoves(moves);
      relaxMoves(r);
      applyFlightPose(r, flight);
      if (now / 1000 - lastShadowTick > 0.05) {
        lastShadowTick = now / 1000;
        requestMovingShadow();
        markReflectorDirty();
      }
      return;
    }
    if (s.flying) {
      s.flying = false;
      resetFlightPose(r);
    }

    const dt = Math.min(delta, 0.05);
    // Presence already smooths x/z every frame; only keep the body out of walls. The gate counts
    // as open: its state is per player, and the sender already respected their own.
    // Off the hall's own map walls depend on the level one is on, and that is known only for ourselves.
    if (isOnSite(pose.x, pose.z)) clampWalkthroughPosition(pose.x, pose.z, BODY_RADIUS, true, clamped);
    else { clamped[0] = pose.x; clamped[1] = pose.z; }
    // Eyes less a metre: above the feet whether standing or crouching, below any bridge overhead
    const nearY = pose.y - 1;
    const prevX = s.x;
    const prevZ = s.z;
    s.x = clamped[0];
    s.z = clamped[1];
    // Pose heading is three.js rotY (0 = looking at -Z); the avatar mesh faces +Z
    const lookYaw = pose.rotY + Math.PI;
    if (!s.ready) {
      s.ready = true;
      s.bodyYaw = lookYaw;
      anim.speed = pose.speed;
      r.root.position.set(s.x, getGroundY(s.x, s.z, nearY), s.z);
      return;
    }

    const mx = s.x - prevX;
    const mz = s.z - prevZ;
    const frameSpeed = dt > 0 ? Math.hypot(mx, mz) / dt : 0;
    // Gait from the sender's measured speed (steady between packets); facing from local motion
    const groundSpeed = Math.min(pose.speed, 9);

    // Face where we walk; when backing up or standing, face where the player looks
    let targetYaw = lookYaw;
    if (frameSpeed > 0.6) {
      const moveYaw = Math.atan2(mx, mz);
      if (Math.abs(wrapAngle(moveYaw - lookYaw)) < 1.9) targetYaw = moveYaw;
    }
    s.bodyYaw = wrapAngle(s.bodyYaw + wrapAngle(targetYaw - s.bodyYaw) * (1 - Math.exp(-9 * dt)));
    const headYaw = Math.max(-1.1, Math.min(1.1, wrapAngle(lookYaw - s.bodyYaw)));

    r.root.position.set(s.x, getGroundY(s.x, s.z, nearY), s.z);
    r.root.rotation.y = s.bodyYaw;
    if (distance > ANIMATE_DISTANCE) {
      if (label.current) label.current.visible = false;
      return;
    }
    animateAvatar(r, anim, groundSpeed, headYaw, dt);
    const busy = followRemoteMoves(moves, pose.target, pose.lastUpdateMs, s.x, s.z, dt);
    applyMoves(r, moves, anim, pose.pitch, dt);
    r.root.position.y += moves.jump.h;

    if (label.current) {
      camPos.copy(camera.position);
      label.current.visible =
        camPos.distanceToSquared(r.root.position) < LABEL_MAX_DISTANCE * LABEL_MAX_DISTANCE;
    }

    if (frameSpeed > 0.05 || busy) {
      const t = now / 1000;
      if (t - lastShadowTick > 0.05) {
        lastShadowTick = t;
        requestMovingShadow();
        markReflectorDirty();
      }
    }
  });

  return (
    <PlayerAvatar ref={rig} color={color} look={player.look}>
      <group ref={label}>
        <SpriteLabel
          position={[0, 2.12, 0]}
          text={player.nickname}
          subtext={speaking ? 'mówi' : undefined}
          variant={speaking ? 'object-selected' : champion ? 'champion' : 'object'}
          height={0.34}
        />
      </group>
    </PlayerAvatar>
  );
};

function devFlag(name: string): string | null {
  if (!import.meta.env.DEV) return null;
  return new URLSearchParams(window.location.search).get(name);
}

/** Dev only: `?poseBot=N` adds N fake walking players, `?gestureBots=1` one per gesture */
function usePoseBots(): PoseBot[] {
  const [bots, setBots] = useState<PoseBot[]>([]);
  useEffect(() => {
    const n = Number(devFlag('poseBot'));
    const gestures = devFlag('gestureBots') === '1';
    if (!gestures && (!Number.isFinite(n) || n <= 0)) return;
    const started = gestures ? startGestureBots() : startPoseBots(n);
    setBots(started);
    return () => started.forEach((b) => b.stop());
  }, []);
  return bots;
}

/** Dev only: `?walkBot=1` walks our own sent pose along a scripted path */
function useWalkBot(mode: PlayerMode): void {
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    if (devFlag('walkBot') !== '1') return;
    return startWalkBot(() => modeRef.current);
  }, []);
}

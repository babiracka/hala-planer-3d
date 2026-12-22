import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { HALL, type SceneObject } from '../types';
import { createCarContact, detectCarContact, freeDistance, updateCarThreats } from '../utils/carHitDetection';
import type { DriftFxFrameData } from '../utils/driftPhysics';
import { clampWalkthroughPosition, getGroundY } from '../utils/geometry';
import type { MultiplayerPlayer, RemoteCarLiveState } from '../utils/multiplayer';
import { assignPlayerColors, PLAYER_PALETTE } from '../utils/playerColors';
import {
  applyFlightPose,
  cancelLocalKnockdown,
  createFlightPose,
  createKnockdownEvent,
  finishLocalKnockdown,
  getLocalKnockdown,
  getLocalStandSpot,
  graceAfterEntering,
  isLocalImmune,
  isRemoteKnockedDown,
  knockdownTime,
  prepareStandSpot,
  sampleLocalKnockdown,
  startLocalKnockdown,
  startRemoteKnockdown,
  type ActiveKnockdown,
} from '../utils/playerKnockdown';
import { localHeading, localPlayerPose, remotePlayerPosesRef } from '../utils/playerPresence';
import { markReflectorDirty, requestShadowMapUpdate } from '../utils/renderControl';
import { getLiftHeight } from '../utils/liftMotion';
import { updateWalkObstacles } from '../utils/walkCollision';
import { relaxMoves } from './objects/avatarMoves';
import { PlayerAvatar, type AvatarRig } from './objects/PlayerAvatar';

const HIT_RADIUS = 0.3;
const EYE = 1.7;

const contact = createCarContact();
const pose = createFlightPose();
const pos: [number, number] = [0, 0];

interface KnockdownDirectorProps {
  objects: SceneObject[];
  gateOpen: boolean;
  /** Walking around in the walkthrough: not driving, not on the sofa, not in the planner */
  onFoot: boolean;
  drivingCarId: string | null;
  driftFxRef: React.MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
  players: MultiplayerPlayer[];
  localPeerId: string | null;
}

/**
 * Watches moving cars, decides when one hits the local player, and shows the player's own body
 * during the flight (it is otherwise never drawn: the walkthrough is first person).
 */
export const KnockdownDirector: React.FC<KnockdownDirectorProps> = ({
  objects, gateOpen, onFoot, drivingCarId, driftFxRef, remoteCarStatesRef, players, localPeerId,
}) => {
  const rig = useRef<AvatarRig>(null);
  const prev = useRef({ valid: false, x: 0, z: 0 });
  const lastShadow = useRef(0);
  const color = useMemo(
    () => (localPeerId && assignPlayerColors(players)[localPeerId]) || PLAYER_PALETTE[0],
    [players, localPeerId]
  );

  useEffect(() => {
    if (!onFoot) {
      cancelLocalKnockdown();
      return;
    }
    graceAfterEntering();
    return cancelLocalKnockdown;
  }, [onFoot]);

  useFrame(({ camera }, delta) => {
    const remoteCars = remoteCarStatesRef?.current;
    updateCarThreats(delta, objects, drivingCarId, driftFxRef.current, remoteCars);
    // The live height: React only knows where the lift last stood still
    updateWalkObstacles(objects, remoteCars, getLiftHeight());
    if (import.meta.env.DEV) hitPoseBots(gateOpen);

    const me = localPlayerPose;
    const p = prev.current;
    if (onFoot && me.valid && me.mode === 'walk' && !getLocalKnockdown()) {
      if (p.valid && Math.hypot(me.x - p.x, me.z - p.z) < 2) {
        detectCarContact(p.x, p.z, me.x, me.z, HIT_RADIUS, contact);
        if (contact.kind === 'hit' && !isLocalImmune()) {
          startLocalKnockdown(
            createKnockdownEvent(contact, me.x, me.z, localHeading() + Math.PI, gateOpen)
          );
        } else if (contact.kind === 'push' && !me.frozen) {
          clampWalkthroughPosition(
            camera.position.x + contact.dx, camera.position.z + contact.dz, 0.35, gateOpen, pos
          );
          camera.position.x = pos[0];
          camera.position.z = pos[1];
        }
      }
      p.valid = true;
      p.x = me.x;
      p.z = me.z;
    } else {
      p.valid = false;
    }

    const r = rig.current;
    if (!r) return;
    prepareStandSpot();
    const flying = sampleLocalKnockdown(view.yaw + Math.PI, pose);
    if (flying) {
      relaxMoves(r);
      applyFlightPose(r, pose);
      const now = performance.now();
      if (now - lastShadow.current > 50) {
        lastShadow.current = now;
        requestShadowMapUpdate(1);
        markReflectorDirty();
      }
    } else if (r.root.visible) {
      requestShadowMapUpdate(1);
    }
    // Not while the camera is still (or again) inside the head
    r.root.visible =
      flying && Math.hypot(camera.position.x - pose.x, camera.position.y - pose.y, camera.position.z - pose.z) > 1.15;
  });

  return (
    <PlayerAvatar ref={rig} color={color} hidden />
  );
};

/** Dev only: cars also hit the fake players of `?poseBot=N` (nobody else decides for them) */
function hitPoseBots(gateOpen: boolean): void {
  for (const s of remotePlayerPosesRef.current.values()) {
    if (!s.peerId.startsWith('pose-bot-') || isRemoteKnockedDown(s.peerId)) continue;
    detectCarContact(s.x, s.z, s.x, s.z, HIT_RADIUS, contact);
    if (contact.kind !== 'hit') continue;
    startRemoteKnockdown(s.peerId, createKnockdownEvent(contact, s.x, s.z, s.rotY + Math.PI, gateOpen));
  }
}

// --- camera ---------------------------------------------------------------------------------

const CAM_DIST = 4.4;
const CAM_BLEND_BACK_S = 0.5;
/** Angles from the flight direction, best first: from the side and slightly behind */
const CAM_ANGLES = [1.9, -1.9, 1.3, -1.3, 2.5, -2.5, Math.PI, 0.6, -0.6];

/** The view before the hit, given back afterwards, and the outside camera's smoothed state */
const view = {
  of: null as ActiveKnockdown | null,
  yaw: 0,
  pitch: 0,
  dirX: 0,
  dirZ: 1,
  pos: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
};
const camPose = createFlightPose();
const _want = new THREE.Vector3();
const _look = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _up = new THREE.Vector3(0, 1, 0);

function pickCameraSide(k: ActiveKnockdown): void {
  const { event, flight } = k;
  const travel = Math.atan2(event.vx, event.vz);
  let best = -1;
  for (const a of CAM_ANGLES) {
    const dx = Math.sin(travel + a);
    const dz = Math.cos(travel + a);
    const room = Math.min(
      freeDistance(event.x, event.z, dx, dz, CAM_DIST, 0.25, event.gate),
      freeDistance(flight.restX, flight.restZ, dx, dz, CAM_DIST, 0.25, event.gate)
    );
    if (room > best + 0.4) {
      best = room;
      view.dirX = dx;
      view.dirZ = dz;
    }
  }
}

/**
 * On-foot camera while knocked down: glides out to a calm side view of the body (never spins with
 * it) and back into the eyes when the player gets up. Returns true while it owns the camera.
 */
export function stepKnockdownCamera(
  camera: THREE.Camera, dt: number, yaw: { current: number }, pitch: { current: number }
): boolean {
  const k = getLocalKnockdown();
  if (!k) {
    view.of = null;
    return false;
  }
  if (view.of !== k) {
    view.of = k;
    view.yaw = yaw.current;
    view.pitch = pitch.current;
    view.pos.copy(camera.position);
    view.quat.copy(camera.quaternion);
    pickCameraSide(k);
  }
  // Mouse movement during the flight must not turn the view we come back to
  yaw.current = view.yaw;
  pitch.current = view.pitch;

  const t = knockdownTime(k);
  getLocalStandSpot(pos);
  const eyeY = getGroundY(pos[0], pos[1]) + EYE;
  if (t >= k.flight.duration) {
    finishLocalKnockdown();
    camera.position.set(pos[0], eyeY, pos[1]);
    camera.quaternion.setFromEuler(_euler.set(view.pitch, view.yaw, 0, 'YXZ'));
    return false;
  }

  sampleLocalKnockdown(view.yaw + Math.PI, camPose);
  const gate = k.event.gate;
  const dist = Math.max(0.6, freeDistance(camPose.x, camPose.z, view.dirX, view.dirZ, CAM_DIST, 0.25, gate));
  _want.set(camPose.x + view.dirX * dist, 0, camPose.z + view.dirZ * dist);
  _want.y = getGroundY(_want.x, _want.z) + 2.1;
  view.pos.lerp(_want, 1 - Math.exp(-5.5 * dt));
  // Smoothing may lag behind a wall the body has already passed: cut to the free side
  const bx = view.pos.x - camPose.x;
  const bz = view.pos.z - camPose.z;
  const bd = Math.hypot(bx, bz);
  if (bd > 0.6 && freeDistance(camPose.x, camPose.z, bx / bd, bz / bd, bd, 0.2, gate) < bd - 0.35) {
    view.pos.copy(_want);
  }
  const inHall = view.pos.x > 0 && view.pos.x < HALL.LENGTH && view.pos.z > 0 && view.pos.z < HALL.WIDTH;
  if (inHall) view.pos.y = Math.min(view.pos.y, HALL.HEIGHT - 0.5);
  _look.set(camPose.x, camPose.y, camPose.z);
  _mat.lookAt(view.pos, _look, _up);
  _quat.setFromRotationMatrix(_mat);
  view.quat.slerp(_quat, 1 - Math.exp(-8 * dt));

  camera.position.copy(view.pos);
  camera.quaternion.copy(view.quat);
  const back = (t - (k.flight.duration - CAM_BLEND_BACK_S)) / CAM_BLEND_BACK_S;
  if (back > 0) {
    const e = back * back * (3 - 2 * back);
    camera.position.lerp(_want.set(pos[0], eyeY, pos[1]), e);
    _quat.setFromEuler(_euler.set(view.pitch, view.yaw, 0, 'YXZ'));
    camera.quaternion.slerp(_quat, e);
  }
  return true;
}

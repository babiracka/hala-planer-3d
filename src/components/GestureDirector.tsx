import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getGestureEye } from '../utils/gestureView';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { assignPlayerColors, PLAYER_PALETTE } from '../utils/playerColors';
import { isLocalKnockedDown } from '../utils/playerKnockdown';
import { currentGesture, localEyeHeight, localMoves } from '../utils/playerMoves';
import { localPlayerPose } from '../utils/playerPresence';
import { markReflectorDirty, requestShadowMapUpdate } from '../utils/renderControl';
import { applyMoves, createAvatarMoves, followLocalMoves } from './objects/avatarMoves';
import { animateAvatar, createAvatarAnimState, PlayerAvatar, type AvatarRig } from './objects/PlayerAvatar';

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

/** Our own body seen from outside while we make a gesture (the walkthrough is first person otherwise) */
export const GestureDirector: React.FC<{ players: MultiplayerPlayer[]; localPeerId: string | null }> = ({
  players, localPeerId,
}) => {
  const rig = useRef<AvatarRig>(null);
  const moves = useMemo(createAvatarMoves, []);
  const anim = useMemo(createAvatarAnimState, []);
  const lastShadow = useRef(0);
  const color = useMemo(
    () => (localPeerId && assignPlayerColors(players)[localPeerId]) || PLAYER_PALETTE[0],
    [players, localPeerId]
  );

  useFrame(({ camera }, delta) => {
    const r = rig.current;
    if (!r) return;
    const seen = getGestureEye();
    if (!seen || isLocalKnockedDown()) {
      if (r.root.visible) requestShadowMapUpdate(1);
      r.root.visible = false;
      moves.w = 0;
      return;
    }
    const dt = Math.min(delta, 0.05);
    const { eye, quat } = seen;
    _euler.setFromQuaternion(quat, 'YXZ');
    currentGesture(); // drops one that has run out
    followLocalMoves(moves, localMoves, dt);
    animateAvatar(r, anim, localPlayerPose.speed, 0, dt);
    applyMoves(r, moves, anim, _euler.x, dt);
    r.root.position.set(eye.x, eye.y - localEyeHeight() + moves.jump.h, eye.z);
    r.root.rotation.y = _euler.y + Math.PI;
    // Not while the camera is still inside the head
    r.root.visible = camera.position.distanceToSquared(eye) > 0.75 * 0.75;
    const now = performance.now();
    if (now - lastShadow.current > 50) {
      lastShadow.current = now;
      requestShadowMapUpdate(1);
      markReflectorDirty();
    }
  });

  return <PlayerAvatar ref={rig} color={color} hidden />;
};

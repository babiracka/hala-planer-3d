import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PlayerAvatar, type AvatarRig } from '../components/objects/PlayerAvatar';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { assignPlayerColors, PLAYER_PALETTE } from '../utils/playerColors';
import { localEyeHeight } from '../utils/playerMoves';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { photo } from './photoState';

/** Our own body, standing where we left it, while the photo camera looks at it */
export const PhotoSelf: React.FC<{ onFoot: boolean; players: MultiplayerPlayer[]; localPeerId: string | null }> = ({
  onFoot, players, localPeerId,
}) => {
  const rig = useRef<AvatarRig>(null);
  const euler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);
  const color = useMemo(
    () => (localPeerId && assignPlayerColors(players)[localPeerId]) || PLAYER_PALETTE[0],
    [players, localPeerId]
  );

  useFrame(() => {
    const r = rig.current;
    if (!r) return;
    // Not while the camera is still inside the head
    const visible = photo.active && onFoot && photo.away;
    if (r.root.visible !== visible) requestShadowMapUpdate(2);
    r.root.visible = visible;
    if (!visible) return;
    r.root.position.set(photo.eye.x, photo.eye.y - localEyeHeight(), photo.eye.z);
    r.root.rotation.y = euler.setFromQuaternion(photo.quat, 'YXZ').y + Math.PI;
  });

  return <PlayerAvatar ref={rig} color={color} hidden />;
};

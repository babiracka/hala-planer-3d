import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { localListenerPose } from '../utils/voiceChat';

const _pos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();

/**
 * Lives inside the Canvas: copies the camera (= the player's ears while walking or driving)
 * into the voice chat's listener pose every frame. Renders nothing.
 */
export function VoiceListenerProbe({ inWorld }: { inWorld: boolean }) {
  useFrame(({ camera }) => {
    if (localListenerPose.frozen) return;
    camera.getWorldPosition(_pos);
    camera.getWorldDirection(_fwd);
    _up.copy(camera.up).applyQuaternion(camera.quaternion).normalize();
    const p = localListenerPose;
    p.x = _pos.x;
    p.y = _pos.y;
    p.z = _pos.z;
    p.fx = _fwd.x;
    p.fy = _fwd.y;
    p.fz = _fwd.z;
    p.ux = _up.x;
    p.uy = _up.y;
    p.uz = _up.z;
    p.mode = inWorld ? 'world' : 'plan';
    p.valid = true;
  });
  return null;
}

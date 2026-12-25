import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getArrestEye } from '../police/ArrestScene';
import { getIntroEye } from '../intro/introStore';
import { getVisitEye } from '../sights/visit';
import { getGestureEye } from '../utils/gestureView';
import { createFlightPose, sampleLocalKnockdown } from '../utils/playerKnockdown';
import { localPlayerPose, PlayerMode, stepRemotePlayerPoses } from '../utils/playerPresence';

const _pos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _body = createFlightPose();

/**
 * Lives inside the Canvas. Every frame: copies the camera (= the player's eyes while walking or
 * driving) into `localPlayerPose` and smooths the remote players' poses. Renders nothing.
 */
export function PlayerPresenceProbe({ mode }: { mode: PlayerMode }) {
  useFrame(({ camera }, delta) => {
    stepRemotePlayerPoses(delta);
    const p = localPlayerPose;
    // Hit by a car: the camera is outside, we are where our body is (looking the way we did)
    if (mode === 'walk' && sampleLocalKnockdown(0, _body)) {
      p.x = _body.x;
      p.y = _body.y + 0.6;
      p.z = _body.z;
      p.speed = 0;
      return;
    }
    if (p.frozen) return;
    camera.getWorldPosition(_pos);
    camera.getWorldDirection(_fwd);
    _up.copy(camera.up).applyQuaternion(camera.quaternion).normalize();
    // Making a gesture, or being arrested: the camera is outside, our eyes are where they were
    const outside = getArrestEye() ?? getIntroEye() ?? getVisitEye() ?? getGestureEye();
    if (outside) {
      _pos.copy(outside.eye);
      _fwd.set(0, 0, -1).applyQuaternion(outside.quat);
      _up.set(0, 1, 0).applyQuaternion(outside.quat);
    }
    if (p.valid && delta > 0) {
      const v = Math.hypot(_pos.x - p.x, _pos.z - p.z) / delta;
      p.speed += (Math.min(v, 80) - p.speed) * Math.min(1, delta * 8);
    }
    p.x = _pos.x;
    p.y = _pos.y;
    p.z = _pos.z;
    p.fx = _fwd.x;
    p.fy = _fwd.y;
    p.fz = _fwd.z;
    p.ux = _up.x;
    p.uy = _up.y;
    p.uz = _up.z;
    p.mode = mode;
    p.valid = true;
  });
  return null;
}

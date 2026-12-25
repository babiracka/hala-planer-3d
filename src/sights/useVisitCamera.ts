import { useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getGroundY } from '../utils/geometry';
import { markReflectorDirty, requestShadowMapUpdate } from '../utils/renderControl';
import { clock, CLOSE, eye, getVisit, LENGTH } from './visit';

const FOV = 55;
/** Further away the haze takes the sight */
const FAR = 240;
/** A tower this high does not fit between the bars from `FAR`: seen from lower down, through a wider lens (m) */
const TOWER = 150;
const TOWER_FOV = 68;
const SHADOW_MS = 100;
const _look = new THREE.Vector3();
let shadowAt = 0;

/** Call right after the walkthrough's own `useFrame`, like `useIntroCamera`. Flies above the roofs, so that nothing gets in the way */
export function useVisitCamera(): void {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const giveBack = (): void => {
    if (!eye.applied) return;
    eye.applied = false;
    camera.position.copy(eye.eye);
    camera.quaternion.copy(eye.quat);
    camera.fov = eye.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  useFrame(giveBack, -1000);

  useFrame((_, delta) => {
    const visit = getVisit();
    if (!visit) return;
    eye.eye.copy(camera.position);
    eye.quat.copy(camera.quaternion);
    eye.fov = camera.fov;
    eye.applied = true;

    clock.t += Math.min(delta, 0.5);
    const { sight: { x, z, r, h }, from } = visit;
    const close = clock.t < CLOSE;
    const k = close ? clock.t / CLOSE : Math.min(1, (clock.t - CLOSE) / (LENGTH - CLOSE));
    const whole = Math.min(FAR, Math.hypot(r, h / 2) * 1.95);
    const d = close ? whole * (0.62 - 0.08 * k) : whole * (0.92 + 0.1 * k);
    const turn = from + (close ? 0.3 * k : 0.7 + 0.75 * k);
    const tower = !close && h > TOWER;
    const up = close ? h * 0.85 + d * 0.22 : h * 0.55 + d * (tower ? 0.2 : 0.42 - 0.12 * k);
    const ground = getGroundY(x, z);
    const [ex, ez] = [x + Math.cos(turn) * d, z + Math.sin(turn) * d];
    camera.position.set(ex, Math.max(ground + up, getGroundY(ex, ez) + 3), ez);
    camera.lookAt(_look.set(x, ground + h * (close ? 0.7 : tower ? 0.5 : 0.42), z));
    camera.fov = tower ? TOWER_FOV : FOV;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const now = performance.now();
    if (now - shadowAt > SHADOW_MS) {
      shadowAt = now;
      requestShadowMapUpdate(1);
      markReflectorDirty();
    }
  });

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => giveBack, []);
}

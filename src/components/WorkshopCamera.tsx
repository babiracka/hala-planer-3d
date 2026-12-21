import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';

/** Where the workshop camera looks: a car on the lift and the view preset of the open category */
export interface WorkshopFocus {
  x: number;
  z: number;
  rotY: number;
  /** Car centre height (lift elevation + half the body) */
  y: number;
  /** Car length, so presets frame any car */
  length: number;
  view: 'overview' | 'wheel' | 'front';
}

/** Camera offsets in car-local space (+Z = front, +X = side) */
const PRESETS: Record<WorkshopFocus['view'], { eye: [number, number, number]; look: [number, number, number] }> = {
  overview: { eye: [4.4, 1.7, 4.8], look: [0, -0.15, 0] },
  wheel: { eye: [2.9, 0.45, 2.9], look: [0.6, -0.35, 1.15] },
  front: { eye: [1.6, 1.6, 5.6], look: [0, -0.1, 0.6] },
};

/**
 * Glides the orbit camera to a showroom angle of the car being tuned. After the glide the user
 * can orbit freely; changing category glides again. Renders nothing.
 */
export const WorkshopCamera: React.FC<{ focus: WorkshopFocus | null }> = ({ focus }) => {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  const goal = useRef<{ eye: THREE.Vector3; look: THREE.Vector3; t: number } | null>(null);

  const key = focus
    ? `${focus.x.toFixed(2)}|${focus.z.toFixed(2)}|${focus.rotY.toFixed(3)}|${focus.y.toFixed(2)}|${focus.view}`
    : '';

  useEffect(() => {
    if (!focus) {
      goal.current = null;
      return;
    }
    const preset = PRESETS[focus.view];
    const scale = Math.max(0.85, focus.length / 4.2);
    const toWorld = (v: [number, number, number], s: number) =>
      new THREE.Vector3(v[0] * s, v[1], v[2] * s)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), focus.rotY)
        .add(new THREE.Vector3(focus.x, focus.y, focus.z));
    const eye = toWorld(preset.eye, scale);
    const look = toWorld(preset.look, scale);
    // The menu covers the left part of the screen: slide the view left so the car sits right of it
    const viewDir = look.clone().sub(eye).setY(0).normalize();
    const screenLeft = new THREE.Vector3(viewDir.z, 0, -viewDir.x);
    const shift = screenLeft.multiplyScalar(eye.distanceTo(look) * 0.22);
    goal.current = { eye: eye.add(shift), look: look.add(shift), t: 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useFrame((_, delta) => {
    const g = goal.current;
    if (!g || !controls) return;
    // Frame-time capped so a slow frame (shader compile, GLB decode) can't end the glide early
    const dt = Math.min(delta, 0.05);
    g.t += dt;
    const a = 1 - Math.exp(-6 * dt);
    camera.position.lerp(g.eye, a);
    controls.target.lerp(g.look, a);
    controls.update();
    const arrived = camera.position.distanceToSquared(g.eye) < 1e-4 && controls.target.distanceToSquared(g.look) < 1e-4;
    if (arrived || g.t > 2.5) goal.current = null;
  });

  return null;
};

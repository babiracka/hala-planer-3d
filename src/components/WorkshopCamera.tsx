import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { HALL } from '../types';
import { getGroundY, HALL_WALL_BOXES, WallBox2D } from '../utils/geometry';
import { HALINA, HALINA_WALL_BOXES_CLOSED, isPositionInsideHalina, worldToHalina } from '../utils/halina';

/** Where the workshop camera looks: a car on the lift and the view preset of the open category */
export interface WorkshopFocus {
  x: number;
  z: number;
  rotY: number;
  /** Car centre height (lift elevation + half the body) */
  y: number;
  /** Car length, so presets frame any car */
  length: number;
  view: 'overview' | 'wheel' | 'front' | 'rear' | 'side';
}

/** Camera offsets in car-local space (+Z = front, +X = side) */
const PRESETS: Record<WorkshopFocus['view'], { eye: [number, number, number]; look: [number, number, number] }> = {
  // Lateral offsets stay small: lift bays are 5.4 m wide, walls on both sides
  overview: { eye: [2.1, 1.6, 5.0], look: [0, -0.15, 0.2] },
  wheel: { eye: [1.9, 0.5, 2.9], look: [0.6, -0.35, 1.15] },
  front: { eye: [0.9, 1.5, 5.4], look: [0, -0.1, 0.6] },
  // High enough to look over the racks behind the lift
  rear: { eye: [1.5, 2.1, -4.6], look: [0, 0, -1.0] },
  side: { eye: [1.95, 0.05, 2.1], look: [0.8, -0.5, 0.3] },
};

/** 2D segment vs. wall box (slab test), boxes slightly inflated so the lens never touches a wall */
function segmentHitsBox(ax: number, az: number, bx: number, bz: number, w: WallBox2D, pad = 0.15): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dz = bz - az;
  const slabs: Array<[number, number, number]> = [
    [dx, ax, 0],
    [dz, az, 1],
  ];
  for (const [d, a, axis] of slabs) {
    const min = (axis === 0 ? w.xMin : w.zMin) - pad;
    const max = (axis === 0 ? w.xMax : w.zMax) + pad;
    if (Math.abs(d) < 1e-9) {
      if (a < min || a > max) return false;
      continue;
    }
    let ta = (min - a) / d;
    let tb = (max - a) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

/** Ceiling above the car: ours, or the lower one at Halina's, whose floor is also lower */
function ceilingAt(x: number, z: number): number {
  return isPositionInsideHalina(x, z) ? getGroundY(x, z) + HALINA.HEIGHT : HALL.HEIGHT;
}

function viewBlocked(eye: THREE.Vector3, look: THREE.Vector3): boolean {
  if (isPositionInsideHalina(look.x, look.z)) {
    const [a, b] = [worldToHalina(look.x, look.z), worldToHalina(eye.x, eye.z)];
    return HALINA_WALL_BOXES_CLOSED.some((w) => segmentHitsBox(a.x, a.z, b.x, b.z, w));
  }
  return HALL_WALL_BOXES.some((w) => segmentHitsBox(look.x, look.z, eye.x, eye.z, w));
}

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
    const toWorld = (v: [number, number, number], s: number, mx: number, mz: number, near = 1) =>
      new THREE.Vector3(v[0] * s * mx, v[1], v[2] * s * mz * near)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), focus.rotY)
        .add(new THREE.Vector3(focus.x, focus.y, focus.z));
    // On a raised lift the lens stops under the ceiling and aims higher instead
    const eyeTop = ceilingAt(focus.x, focus.z) - 0.3;
    const aimUp = Math.min(0.5, Math.max(0, focus.y + preset.eye[1] - eyeTop) * 0.5);
    // Try the preset, then mirrored to the other side / the other end of the car, so the
    // camera never ends up behind a bay wall (e.g. a car reversed onto the lift)
    const candidates: Array<{ eye: THREE.Vector3; look: THREE.Vector3 }> = [];
    // The rear view shows parts the other end does not have: it moves closer before it changes ends
    const steps = focus.view === 'rear' ? [1, 0.85, 0.7] : [1];
    const ends = [1, -1].flatMap((mz) => steps.flatMap((near) => [1, -1].map((mx) => [mx, mz, near])));
    for (const [mx, mz, near] of ends) {
      const eye = toWorld(preset.eye, scale, mx, mz, near);
      eye.y = Math.min(eye.y, eyeTop);
      const look = toWorld(preset.look, scale, mx, mz);
      look.y += aimUp;
      // The menu covers the left part of the screen: slide the view left so the car sits right of it
      const viewDir = look.clone().sub(eye).setY(0).normalize();
      const screenLeft = new THREE.Vector3(viewDir.z, 0, -viewDir.x);
      const shift = screenLeft.multiplyScalar(eye.distanceTo(look) * 0.2);
      candidates.push({ eye: eye.clone().add(shift), look: look.clone().add(shift) });
      candidates.push({ eye, look });
    }
    const pick = candidates.find((c) => !viewBlocked(c.eye, c.look)) ?? candidates[1];
    goal.current = { eye: pick.eye, look: pick.look, t: 0 };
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

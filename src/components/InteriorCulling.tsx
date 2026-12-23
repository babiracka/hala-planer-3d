import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { CameraMode, HALL } from '../types';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { photo } from '../photo/photoState';

/** Name of the group in Hall.tsx holding everything that can only be seen from inside or through an opening */
export const HALL_INTERIOR_GROUP = 'hall-interior';

/** Body mesh in mechanic_kolory.glb */
const MECHANIC_MESH = 'Mechanic';

/** Openings in the X = 0 wall (gate, workshop window, office window); the other three walls are solid */
const OPENINGS: ReadonlyArray<readonly [number, number]> = [
  [HALL.GATE_Z_MIN, HALL.GATE_Z_MAX],
  [1.5, 3.5],
  [11.4, 13.2],
];
/** Slack for the mirror cameras, which sit up to ~1 m away from the main one */
const MARGIN = 1.1;
/** Closer than this to an outer wall nothing is culled, so walking through the gate never pops */
const WALL_CLEARANCE = 0.6;

/**
 * Can any part of the box (x0..x1, z0..z1), fully inside the hall, be seen from (cx, cz)?
 * 2D portal test: rays must enter through an opening in the X = 0 wall and, to get deeper, pass the
 * corridor gap of every partition in between. `u = dz/dx` is constant along a ray, so each gap is a
 * range of u and a chain of gaps is their intersection.
 */
function seenFromOutside(cx: number, cz: number, x0: number, x1: number, z0: number, z1: number): boolean {
  if (cx >= 0) return false; // beside or behind the hall: solid walls only
  for (const [oz0, oz1] of OPENINGS) {
    let lo = (oz0 - MARGIN - cz) / -cx;
    let hi = (oz1 + MARGIN - cz) / -cx;
    for (const p of HALL.PARTITIONS) {
      if (p.xMin >= x1) break;
      // The part of the box in front of this partition is reachable without crossing it
      if (x0 < p.xMin && hitsBox(cx, cz, lo, hi, x0, Math.min(x1, p.xMin), z0, z1)) return true;
      const px = p.xMin - cx;
      lo = Math.max(lo, (HALL.CORRIDOR_Z_MIN - MARGIN - cz) / px);
      hi = Math.min(hi, (HALL.CORRIDOR_Z_MAX + MARGIN - cz) / px);
      if (lo >= hi) break;
    }
    if (lo < hi && hitsBox(cx, cz, lo, hi, x0, x1, z0, z1)) return true;
  }
  return false;
}

function hitsBox(
  cx: number, cz: number, lo: number, hi: number,
  x0: number, x1: number, z0: number, z1: number
): boolean {
  const near = x0 - cx;
  const far = x1 - cx;
  const boxLo = Math.min((z0 - MARGIN - cz) / near, (z0 - MARGIN - cz) / far);
  const boxHi = Math.max((z1 + MARGIN - cz) / near, (z1 + MARGIN - cz) / far);
  return boxHi > lo && boxLo < hi;
}

interface CullEntry {
  box: THREE.Box3;
  x: number;
  z: number;
  /** Toggling a group with a light inside would change the light count and recompile every material */
  hasLight: boolean;
}

/**
 * Skips parked cars, furniture and interior walls while the player is outside and they are hidden
 * behind the hall's solid walls. The frustum alone cannot tell: from the yard all of it was still
 * drawn in the main pass, the mirrors and the shadow map. Only active in walkthrough / driving;
 * the planning views look into the hall from above.
 */
export const InteriorCulling: React.FC<{
  cameraMode: CameraMode;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}> = ({ cameraMode, carGroupRefs }) => {
  const scene = useThree((s) => s.scene);
  const entriesRef = useRef(new WeakMap<THREE.Object3D, CullEntry>());
  const hiddenRef = useRef(new Set<THREE.Object3D>());
  const interiorRef = useRef<THREE.Object3D | null>(null);
  const mechanicRef = useRef<THREE.Object3D | null>(null);
  const cursorRef = useRef(0);

  useEffect(() => {
    const hidden = hiddenRef.current;
    return () => {
      hidden.forEach((o) => (o.visible = true));
      if (hidden.size > 0) requestShadowMapUpdate(2);
      hidden.clear();
    };
  }, [cameraMode]);

  useFrame(({ camera }) => {
    if (cameraMode !== 'walkthrough') return;
    const hidden = hiddenRef.current;
    const cx = camera.position.x;
    const cz = camera.position.z;
    // The ceiling is one-sided, so a camera above the walls looks straight into the hall.
    // The photo camera may fly out of the hall the player stands in, or into it: then draw everything
    const outside =
      !photo.active &&
      camera.position.y < HALL.HEIGHT &&
      (cx < -WALL_CLEARANCE ||
        cx > HALL.LENGTH + WALL_CLEARANCE ||
        cz < -WALL_CLEARANCE ||
        cz > HALL.WIDTH + WALL_CLEARANCE);
    let changed = false;
    const apply = (o: THREE.Object3D, hide: boolean) => {
      if (hide === hidden.has(o)) return;
      if (hide) {
        if (!o.visible) return; // hidden by its owner: not ours to restore
        hidden.add(o);
      } else {
        hidden.delete(o);
      }
      o.visible = !hide;
      changed = true;
    };

    if (!outside) {
      if (hidden.size > 0) hidden.forEach((o) => apply(o, false));
    } else {
      if (!interiorRef.current?.parent) {
        interiorRef.current = scene.getObjectByName(HALL_INTERIOR_GROUP) ?? null;
      }
      const interior = interiorRef.current;
      if (interior) {
        apply(interior, !seenFromOutside(cx, cz, 0, HALL.LENGTH, 0, HALL.WIDTH));
      }
      // Pan Janek is a ~40k triangle skinned mesh that is never frustum culled
      if (!mechanicRef.current?.parent) {
        mechanicRef.current = scene.getObjectByName(MECHANIC_MESH) ?? null;
      }
      const mechanic = mechanicRef.current;
      if (mechanic) {
        // The bones carry the pose, so take the position from the scene-level group he walks in
        let holder: THREE.Object3D = mechanic;
        while (holder.parent && holder.parent !== scene) holder = holder.parent;
        const { x, z } = holder.position;
        const inHall = x > 1 && x < HALL.LENGTH - 1 && z > 1 && z < HALL.WIDTH - 1;
        apply(mechanic, inHall && !seenFromOutside(cx, cz, x - 1, x + 1, z - 1, z + 1));
      }
      // Every scene object is a direct child of the same parent as the cars
      let root: THREE.Object3D | null = null;
      for (const id in carGroupRefs.current) {
        root = carGroupRefs.current[id]?.parent ?? null;
        if (root) break;
      }
      if (root) {
        const list = root.children;
        // Models load late and get tuned: refresh one cached box per frame, plus any that moved
        cursorRef.current = (cursorRef.current + 1) % Math.max(1, list.length);
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          let e = entriesRef.current.get(o);
          const stale = !e || e.x !== o.position.x || e.z !== o.position.z;
          if (!e) {
            e = { box: new THREE.Box3(), x: 0, z: 0, hasLight: false };
            entriesRef.current.set(o, e);
          }
          if (stale || i === cursorRef.current) {
            e.x = o.position.x;
            e.z = o.position.z;
            e.box.setFromObject(o);
            const entry = e;
            entry.hasLight = false;
            o.traverse((c) => {
              if ((c as THREE.Light).isLight) entry.hasLight = true;
            });
          }
          const { min, max } = e.box;
          const inHall =
            !e.box.isEmpty() && min.x > 0 && max.x < HALL.LENGTH && min.z > 0 && max.z < HALL.WIDTH;
          apply(o, inHall && !e.hasLight && !seenFromOutside(cx, cz, min.x, max.x, min.z, max.z));
        }
      }
    }
    if (changed) requestShadowMapUpdate(2);
  });

  return null;
};

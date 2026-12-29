import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { CameraMode, HALL } from '../types';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { isNearHole } from '../installations/wallHoles';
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
      lo = Math.max(lo, (p.gapMin - MARGIN - cz) / px);
      hi = Math.min(hi, (p.gapMax + MARGIN - cz) / px);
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

/** Slack on foot, where the camera is the only eye */
const WALK_MARGIN = 0.15;

/**
 * The same test for a camera inside the hall: the partitions reach the ceiling, so another bay is seen only
 * through their corridor gaps. Works with distances along X towards the box, whichever way it lies.
 */
function seenFromInside(cx: number, cz: number, x0: number, x1: number, z0: number, z1: number, margin: number): boolean {
  if (x0 <= cx && x1 >= cx) return true;
  const ahead = x0 > cx;
  const near = ahead ? x0 - cx : cx - x1;
  const far = ahead ? x1 - cx : cx - x0;
  let lo = -Infinity;
  let hi = Infinity;
  const n = HALL.PARTITIONS.length;
  for (let i = 0; i < n; i++) {
    const p = HALL.PARTITIONS[ahead ? i : n - 1 - i];
    const wall = ahead ? p.xMin - cx : cx - p.xMax;
    if (wall <= 0) continue; // behind the camera, or it stands in this gap
    if (wall >= far) break;
    // The part of the box in front of this partition
    if (near < wall && hitsRange(cz, lo, hi, near, wall, z0, z1, margin)) return true;
    lo = Math.max(lo, (p.gapMin - margin - cz) / wall);
    hi = Math.min(hi, (p.gapMax + margin - cz) / wall);
    if (lo >= hi) return false;
  }
  return hitsRange(cz, lo, hi, near, far, z0, z1, margin);
}

function hitsRange(cz: number, lo: number, hi: number, near: number, far: number, z0: number, z1: number, margin: number): boolean {
  const a = z0 - margin - cz;
  const b = z1 + margin - cz;
  return Math.max(b / near, b / far) > lo && Math.min(a / near, a / far) < hi;
}

/** Nothing reaches the hall from further than this (m), whatever its size */
const FAR = 15;

interface CullEntry {
  box: THREE.Box3;
  x: number;
  z: number;
  /**
   * Never hidden: toggling a group with a light inside would change the light count and recompile every material,
   * and the nickname above a player's car shows through walls
   */
  keep: boolean;
}

/**
 * Skips parked cars, furniture and interior walls while the player is outside and they are hidden
 * behind the hall's solid walls, and those in the other bays while the player is inside. The frustum alone cannot tell: from the yard all of it was still
 * drawn in the main pass, the mirrors and the shadow map. Only active in walkthrough / driving;
 * the planning views look into the hall from above.
 */
export const InteriorCulling: React.FC<{
  cameraMode: CameraMode;
  /** In a car: its mirrors look from up to ~1 m beside the camera */
  inCar: boolean;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}> = ({ cameraMode, inCar, carGroupRefs }) => {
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
    const inside =
      !photo.active && camera.position.y < HALL.HEIGHT && cx > 0 && cx < HALL.LENGTH && cz > 0 && cz < HALL.WIDTH;
    const margin = inCar ? MARGIN : WALK_MARGIN;
    const seen = (x0: number, x1: number, z0: number, z1: number) =>
      inside ? seenFromInside(cx, cz, x0, x1, z0, z1, margin) : seenFromOutside(cx, cz, x0, x1, z0, z1);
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

    if ((!outside && !inside) || isNearHole(cx, cz)) {
      if (hidden.size > 0) hidden.forEach((o) => apply(o, false));
    } else {
      if (!interiorRef.current?.parent) {
        interiorRef.current = scene.getObjectByName(HALL_INTERIOR_GROUP) ?? null;
      }
      const interior = interiorRef.current;
      if (interior) {
        apply(interior, !inside && !seenFromOutside(cx, cz, 0, HALL.LENGTH, 0, HALL.WIDTH));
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
        apply(mechanic, inHall && !seen(x - 1, x + 1, z - 1, z + 1));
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
          // Cars out in the city: measuring them every frame they move is wasted, only what stands inside can be hidden
          const { x: ox, z: oz } = o.position;
          if (ox < -FAR || ox > HALL.LENGTH + FAR || oz < -FAR || oz > HALL.WIDTH + FAR) {
            apply(o, false);
            continue;
          }
          let e = entriesRef.current.get(o);
          const stale = !e || e.x !== o.position.x || e.z !== o.position.z;
          if (!e) {
            e = { box: new THREE.Box3(), x: 0, z: 0, keep: false };
            entriesRef.current.set(o, e);
          }
          if (stale || i === cursorRef.current) {
            e.x = o.position.x;
            e.z = o.position.z;
            e.box.setFromObject(o);
            const entry = e;
            entry.keep = false;
            o.traverse((c) => {
              if ((c as THREE.Light).isLight || (c as THREE.Sprite).isSprite) entry.keep = true;
            });
          }
          const { min, max } = e.box;
          const inHall =
            !e.box.isEmpty() && min.x > 0 && max.x < HALL.LENGTH && min.z > 0 && max.z < HALL.WIDTH;
          apply(o, inHall && !e.keep && !seen(min.x, max.x, min.z, max.z));
        }
      }
    }
    if (changed) requestShadowMapUpdate(2);
  });

  return null;
};

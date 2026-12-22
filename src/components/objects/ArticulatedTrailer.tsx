import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { IBL_HOLDER } from '../../utils/lighting';
import { trailerLights } from '../../utils/carLights';
import { bogdanRuntime } from '../../utils/bogdanShuttle';

const TRAILER_MODEL_URL = '/models/car_trailer.glb';
useGLTF.preload(TRAILER_MODEL_URL);

/** Tow ball offset behind BMW F11 Touring center (m) */
export const BMW_HITCH_LOCAL_Z = -2.52;
/** Hitch coupler Z in car_trailer.glb local coordinates (m) */
const TRAILER_COUPLER_LOCAL_Z = 4.2;
/** Distance from tow ball to trailer axle / deck center (m) */
const TRAILER_DRAWBAR_LEN = 4.15;
/** Max realistic articulation angle before jackknife stop (rad, ~68 deg) */
const MAX_HITCH_ANGLE = 1.18;

/** Thin parts whose shadow falls onto the trailer itself or is narrower than a shadow-map texel (~7 cm) */
const NO_SHADOW_PARTS = /^(Wiring|Safety_Chain|TieDowns|Hardware|Jack_Crank|Lights)/;

const _hitchWorld = new THREE.Vector3();
const _carWorldQuat = new THREE.Quaternion();
const _carForward = new THREE.Vector3();

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Articulated car trailer ("laweta") hitched to the rear tow ball of Bogdan's BMW F11.
 * Pivots smoothly around the hitch using 2D rigid-drawbar trailer kinematics whenever the
 * BMW F11 drives manually OR runs the autonomous shuttle to Tor Krzywa.
 */
export const ArticulatedTrailer: React.FC = React.memo(() => {
  const { scene } = useGLTF(TRAILER_MODEL_URL);
  const hitchRef = useRef<THREE.Group>(null);

  const { trailerClone, stdMats } = useMemo(() => {
    const clone = scene.clone(true);
    const mats: THREE.MeshStandardMaterial[] = [];
    clone.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = !NO_SHADOW_PARTS.test(mesh.name) && !NO_SHADOW_PARTS.test(mesh.parent?.name ?? '');
      mesh.receiveShadow = true;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of list) {
        const std = m as THREE.MeshStandardMaterial;
        if (std && std.isMeshStandardMaterial) {
          std.envMapIntensity = 0.55;
          mats.push(std);
        }
      }
    });
    return { trailerClone: clone, stdMats: mats };
  }, [scene]);

  const kinRef = useRef({
    initialized: false,
    prevHx: 0,
    prevHz: 0,
    axleX: 0,
    axleZ: 0,
    trailerYaw: 0,
  });
  const boundEnvRef = useRef<THREE.Texture | null>(null);

  useEffect(() => {
    kinRef.current.initialized = false;
  }, []);

  // Tail lights: repeated from the towing car by NightLights
  useEffect(() => {
    trailerLights.model = trailerClone;
    return () => {
      if (trailerLights.model === trailerClone) trailerLights.model = null;
    };
  }, [trailerClone]);

  useFrame(() => {
    const hitch = hitchRef.current;
    if (!hitch || !hitch.parent) return;

    // Bind scene IBL environment map for metallic trailer zinc/aluminium reflections
    const env = IBL_HOLDER.environment;
    if (env !== boundEnvRef.current) {
      boundEnvRef.current = env;
      for (const mat of stdMats) {
        if (mat.envMap === env) continue;
        const togglesDefine = (mat.envMap === null) !== (env === null);
        mat.envMap = env;
        if (togglesDefine) mat.needsUpdate = true;
      }
    }

    // Read current world position of the tow ball & world heading of the parent BMW F11
    hitch.parent.updateWorldMatrix(true, false);
    hitch.getWorldPosition(_hitchWorld);
    hitch.parent.getWorldQuaternion(_carWorldQuat);
    _carForward.set(0, 0, 1).applyQuaternion(_carWorldQuat);
    const carYaw = Math.atan2(_carForward.x, _carForward.z);

    const k = kinRef.current;
    const hx = _hitchWorld.x;
    const hz = _hitchWorld.z;

    if (!k.initialized) {
      k.initialized = true;
      k.prevHx = hx;
      k.prevHz = hz;
      k.trailerYaw = carYaw;
      k.axleX = hx - Math.sin(carYaw) * TRAILER_DRAWBAR_LEN;
      k.axleZ = hz - Math.cos(carYaw) * TRAILER_DRAWBAR_LEN;
    } else {
      const moved = Math.hypot(hx - k.prevHx, hz - k.prevHz);
      if (moved > 8.0) {
        // Teleported (e.g. skipped shuttle or layout reset): realign straight behind BMW
        k.trailerYaw = carYaw;
        k.axleX = hx - Math.sin(carYaw) * TRAILER_DRAWBAR_LEN;
        k.axleZ = hz - Math.cos(carYaw) * TRAILER_DRAWBAR_LEN;
      } else if (moved > 0.0005) {
        // Exact articulated drawbar follow: trailer axle trails the tow ball at fixed length L
        const dx = hx - k.axleX;
        const dz = hz - k.axleZ;
        const rawYaw = Math.atan2(dx, dz);
        const rel = Math.max(-MAX_HITCH_ANGLE, Math.min(MAX_HITCH_ANGLE, wrapAngle(rawYaw - carYaw)));
        k.trailerYaw = carYaw + rel;
        k.axleX = hx - Math.sin(k.trailerYaw) * TRAILER_DRAWBAR_LEN;
        k.axleZ = hz - Math.cos(k.trailerYaw) * TRAILER_DRAWBAR_LEN;
      }
      k.prevHx = hx;
      k.prevHz = hz;
    }

    const relYaw = wrapAngle(k.trailerYaw - carYaw);
    hitch.rotation.y = relYaw;

    // Publish live articulated trailer deck world pose for Bogdan's shuttle & carried car
    bogdanRuntime.trailerDeckX = k.axleX;
    bogdanRuntime.trailerDeckZ = k.axleZ;
    bogdanRuntime.trailerWorldYaw = k.trailerYaw;
  });

  return (
    <group ref={hitchRef} position={[0, 0, BMW_HITCH_LOCAL_Z]}>
      <primitive object={trailerClone} position={[0, 0, -TRAILER_COUPLER_LOCAL_Z]} />
    </group>
  );
});

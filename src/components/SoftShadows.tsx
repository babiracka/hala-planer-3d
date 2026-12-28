import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { addSoftShadow, softShadowEntries, softShadowStrength, type SoftShadowEntry } from '../utils/softShadows';

/**
 * Soft contact shadows: every registered <SoftShadow> becomes one soft dark ellipse on the ground, all
 * drawn in a single instanced mesh (one draw call, no textures). Works together with the car shadows in
 * CarModel: hall cars keep their own.
 */

/** Room for this many shadows at once */
const MAX_SHADOWS = 256;
/** A little above the ground so the quad does not fight the floor for depth */
const LIFT = 0.018;

const VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vStrength;
void main() {
  vUv = uv;
#ifdef USE_INSTANCING_COLOR
  vStrength = instanceColor.r;
#else
  vStrength = 1.0;
#endif
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vStrength;
void main() {
  // Round, with a wide soft penumbra: no hard edge anywhere
  float d = length(vUv * 2.0 - 1.0);
  float a = smoothstep(1.0, 0.0, d);
  a *= a;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * vStrength);
}
`;

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** Hidden together with any ancestor (a seated avatar, a photo-only body, the far-away NPC…) */
function isShown(object: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) {
    if (!o.visible) return false;
  }
  return true;
}

/** Draws every registered soft shadow. Mount once inside the Canvas (Scene.tsx) */
export const SoftShadows: React.FC = () => {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        toneMapped: false,
      }),
    []
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const strength = softShadowStrength();
    let n = 0;
    for (const entry of softShadowEntries()) {
      if (n >= MAX_SHADOWS) break;
      if (!entry.enabled) continue;
      const target = entry.target ?? entry.targetRef?.current ?? null;
      let x = entry.x;
      let y = entry.y;
      let z = entry.z;
      let rotY = entry.rotY;
      if (target) {
        if (!isShown(target)) continue;
        // Read the pose written this frame (physics moves driven cars in its own useFrame)
        target.updateWorldMatrix(true, false);
        const e = target.matrixWorld.elements;
        x = e[12];
        y = e[13];
        z = e[14];
        rotY = Math.atan2(e[8], e[0]);
      }
      _q.setFromAxisAngle(UP, rotY);
      _m.compose(_p.set(x, y + LIFT, z), _q, _s.set(entry.rx * 2, 1, entry.rz * 2));
      mesh.setMatrixAt(n, _m);
      mesh.setColorAt(n, _c.setScalar(entry.opacity * strength));
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, MAX_SHADOWS]}
      frustumCulled={false}
      renderOrder={1}
      raycast={() => undefined}
    />
  );
};

interface SoftShadowProps {
  /** Object the shadow follows in the world (hall car, NPC, avatar…); without it the shadow sits at the fixed pose */
  target?: THREE.Object3D | null;
  /** Same, as a ref — for components that get the object only after the first render */
  targetRef?: React.RefObject<THREE.Object3D | null>;
  x?: number;
  y?: number;
  z?: number;
  rotY?: number;
  /** Half-axes of the ellipse on the ground (m) */
  rx: number;
  rz: number;
  /** Darkening in the middle (0..1) */
  opacity?: number;
  enabled?: boolean;
}

/** Registers a soft contact shadow under an object. Renders nothing on its own */
export const SoftShadow: React.FC<SoftShadowProps> = ({
  target = null,
  targetRef,
  x = 0,
  y = 0,
  z = 0,
  rotY = 0,
  rx,
  rz,
  opacity = 0.5,
  enabled = true,
}) => {
  const entry = useMemo<SoftShadowEntry>(
    () => ({ target: null, targetRef: null, x: 0, y: 0, z: 0, rotY: 0, rx: 0, rz: 0, opacity: 0.5, enabled: true }),
    []
  );
  // The registry entry is a plain mutable record read every frame, not React state
  entry.target = target;
  entry.targetRef = targetRef ?? null;
  entry.x = x;
  entry.y = y;
  entry.z = z;
  entry.rotY = rotY;
  entry.rx = rx;
  entry.rz = rz;
  entry.opacity = opacity;
  entry.enabled = enabled;
  useEffect(() => addSoftShadow(entry), [entry]);
  return null;
};

import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { ObjectKind } from '../types';
import type { BakedParts } from '../utils/cockpitKit';
import { BuiltInterior, CockpitSpec, MirrorPlane, NeedlePose, buildInterior, getCockpitSpec } from '../utils/cockpitSpecs';
import { createCockpitAtlas } from '../utils/cockpitTextures';
import { useGraphics } from '../utils/graphicsSettings';
import { IBL_HOLDER } from '../utils/lighting';
import { isSceneWarm } from './SceneWarmup';

export interface MirrorRenderRig {
  centerRT: THREE.WebGLRenderTarget;
  leftRT: THREE.WebGLRenderTarget;
  rightRT: THREE.WebGLRenderTarget;
  centerCam: THREE.PerspectiveCamera;
  leftCam: THREE.PerspectiveCamera;
  rightCam: THREE.PerspectiveCamera;
  frameCounter: number;
  dispose: () => void;
}

/** Creates lightweight offscreen render targets & cameras for the 3 live mirrors */
export function createMirrorRenderRig(): MirrorRenderRig {
  const makeRT = (w: number, h: number) =>
    new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
    });

  const centerRT = makeRT(256, 84);
  const leftRT = makeRT(192, 120);
  const rightRT = makeRT(192, 120);

  const centerCam = new THREE.PerspectiveCamera(48, 256 / 84, 0.15, 110);
  const leftCam = new THREE.PerspectiveCamera(56, 192 / 120, 0.15, 110);
  const rightCam = new THREE.PerspectiveCamera(60, 192 / 120, 0.15, 110);

  return {
    centerRT,
    leftRT,
    rightRT,
    centerCam,
    leftCam,
    rightCam,
    frameCounter: 0,
    dispose: () => {
      centerRT.dispose();
      leftRT.dispose();
      rightRT.dispose();
    },
  };
}

/**
 * Updates 1 mirror per frame (round-robin 20 Hz per mirror at 60 FPS) so all 3 mirrors
 * show live traffic, friends drifting, and walls behind/beside the car at minimal GPU cost.
 */
export function updateCockpitMirrors(
  rig: MirrorRenderRig,
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  carX: number,
  carGroundY: number,
  carZ: number,
  rotY: number,
  carWidth: number,
  carLength: number,
  carHeight: number,
  cockpitGroup: THREE.Group | null,
  carGroup: THREE.Group | null
): void {
  if (!isSceneWarm()) return;
  const slot = rig.frameCounter % 3;
  rig.frameCounter += 1;

  const sinR = Math.sin(rotY);
  const cosR = Math.cos(rotY);
  // Car forward = (+sinR, 0, +cosR), left = (+cosR, 0, -sinR), back = (-sinR, 0, -cosR)
  const backX = -sinR;
  const backZ = -cosR;
  const leftX = cosR;
  const leftZ = -sinR;

  let cam: THREE.PerspectiveCamera;
  let rt: THREE.WebGLRenderTarget;

  if (slot === 0) {
    // Interior rearview mirror: straight behind the car
    cam = rig.centerCam;
    rt = rig.centerRT;
    const ox = carX + backX * (carLength * 0.36);
    const oy = carGroundY + Math.max(1.02, carHeight * 0.84);
    const oz = carZ + backZ * (carLength * 0.36);
    cam.position.set(ox, oy, oz);
    cam.lookAt(ox + backX * 14, oy - 0.35, oz + backZ * 14);
  } else if (slot === 1) {
    // Left (driver-side) wing mirror: backward + ~12 deg outward left
    cam = rig.leftCam;
    rt = rig.leftRT;
    const side = carWidth * 0.56;
    const fwdOff = carLength * 0.14;
    const ox = carX + leftX * side + sinR * fwdOff;
    const oy = carGroundY + Math.max(0.86, carHeight * 0.7);
    const oz = carZ + leftZ * side + cosR * fwdOff;
    cam.position.set(ox, oy, oz);
    cam.lookAt(ox + backX * 12 + leftX * 2.5, oy - 0.35, oz + backZ * 12 + leftZ * 2.5);
  } else {
    // Right (passenger-side) wing mirror: backward + ~14 deg outward right
    cam = rig.rightCam;
    rt = rig.rightRT;
    const side = carWidth * 0.56;
    const fwdOff = carLength * 0.14;
    const ox = carX - leftX * side + sinR * fwdOff;
    const oy = carGroundY + Math.max(0.86, carHeight * 0.7);
    const oz = carZ - leftZ * side + cosR * fwdOff;
    cam.position.set(ox, oy, oz);
    cam.lookAt(ox + backX * 12 - leftX * 2.8, oy - 0.35, oz + backZ * 12 - leftZ * 2.8);
  }

  const prevTarget = gl.getRenderTarget();
  const prevCockpitVis = cockpitGroup ? cockpitGroup.visible : false;
  const prevCarVis = carGroup ? carGroup.visible : false;

  if (cockpitGroup) cockpitGroup.visible = false;
  if (carGroup) carGroup.visible = false;

  gl.setRenderTarget(rt);
  gl.clear();
  // The driven car (and its shadow proxy) is hidden for this pass: keep a pending shadow-map refresh
  // for the main render instead of letting three.js redraw the map without the car and clear the flag
  const pendingShadowRefresh = gl.shadowMap.needsUpdate;
  gl.shadowMap.needsUpdate = false;
  gl.render(scene, cam);
  gl.shadowMap.needsUpdate = pendingShadowRefresh;
  gl.setRenderTarget(prevTarget);

  if (cockpitGroup) cockpitGroup.visible = prevCockpitVis;
  if (carGroup) carGroup.visible = prevCarVis;
}

/** Builds a PlaneGeometry with horizontally flipped UVs so reflections match real mirrors */
function createMirroredPlaneGeometry(width: number, height: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setX(i, 1 - uv.getX(i));
  }
  uv.needsUpdate = true;
  return geo;
}

/** Plastic, leather and fabric of every interior: colours live in the vertices */
export const COCKPIT_MATTE = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.85,
  metalness: 0,
  side: THREE.DoubleSide,
  envMapIntensity: 0.55,
});
/** Chrome, aluminium and gloss trim */
const COCKPIT_METAL = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.32,
  metalness: 0.55,
  envMapIntensity: 0.9,
});
const NEEDLE_GEOMETRY = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.42, 0);

interface CachedInterior {
  built: BuiltInterior;
  decals: THREE.MeshBasicMaterial;
  needle: THREE.MeshBasicMaterial;
}

/** One interior per spec, built on first entry and shared for the rest of the session */
const interiorCache = new Map<CockpitSpec['build'], CachedInterior>();

function getInterior(spec: CockpitSpec): CachedInterior {
  let entry = interiorCache.get(spec.build);
  if (!entry) {
    entry = {
      built: buildInterior(spec),
      // Slightly below white, so backlit dials do not glare
      decals: new THREE.MeshBasicMaterial({ map: createCockpitAtlas(spec.art), color: '#d4d4d4' }),
      needle: new THREE.MeshBasicMaterial({ color: spec.needle }),
    };
    interiorCache.set(spec.build, entry);
  }
  return entry;
}

const Baked: React.FC<{ parts: BakedParts; decals: THREE.Material }> = ({ parts, decals }) => (
  <>
    {parts.matte && <mesh geometry={parts.matte} material={COCKPIT_MATTE} />}
    {parts.metal && <mesh geometry={parts.metal} material={COCKPIT_METAL} />}
    {parts.decal && <mesh geometry={parts.decal} material={decals} />}
  </>
);

/** Needle hub placed on its dial; only the inner group turns */
const Needle: React.FC<{
  pose: NeedlePose | null;
  needleRef: React.RefObject<THREE.Group>;
  material: THREE.Material;
}> = ({ pose, needleRef, material }) => {
  if (!pose) return null;
  return (
    <group matrixAutoUpdate={false} matrix={pose.matrix}>
      <group ref={needleRef}>
        <mesh geometry={NEEDLE_GEOMETRY} material={material} scale={[pose.length * 0.06, pose.length, 0.0015]} />
      </group>
    </group>
  );
};

const MirrorGlass: React.FC<{ plane: MirrorPlane; geometry: THREE.PlaneGeometry; texture: THREE.Texture | null }> = ({
  plane,
  geometry,
  texture,
}) => (
  <group position={plane.pos} rotation={[0, plane.yaw, 0]}>
    <mesh geometry={geometry} position={[0, 0, -0.0005]} rotation={[0, Math.PI, 0]} scale={[plane.w, plane.h, 1]}>
      {/* Dull glass when the mirrors are turned off in the graphics settings */}
      <meshBasicMaterial key={texture ? 'live' : 'off'} map={texture} color={texture ? '#e6eff7' : '#3d4650'} />
    </mesh>
  </group>
);

/**
 * First-person interior of the driven car. The group lives in the space of the car's sprung body
 * (Scene copies its matrix every frame), so nothing drifts through the bodywork on bumps or in roll.
 * Shapes, colours and dimensions per car: utils/cockpitSpecs.ts; the cabin shell: utils/cockpitShell.ts.
 */
export const CockpitInterior: React.FC<{
  kind: ObjectKind | null;
  cockpitRef: React.RefObject<THREE.Group>;
  shellGroup: THREE.Group;
  steeringGroup: THREE.Group;
  wheelRimRef: React.RefObject<THREE.Group>;
  speedNeedleRef: React.RefObject<THREE.Group>;
  rpmNeedleRef: React.RefObject<THREE.Group>;
  mirrorRig: MirrorRenderRig;
}> = React.memo(({ kind, cockpitRef, shellGroup, steeringGroup, wheelRimRef, speedNeedleRef, rpmNeedleRef, mirrorRig }) => {
  const mirrorGeo = useMemo(() => createMirroredPlaneGeometry(1, 1), []);
  useEffect(() => () => mirrorGeo.dispose(), [mirrorGeo]);

  // Same studio reflections as the car bodies (see SceneEnvironment)
  useFrame(() => {
    const env = IBL_HOLDER.environment;
    for (const mat of [COCKPIT_MATTE, COCKPIT_METAL]) {
      if (mat.envMap === env) continue;
      const togglesDefine = (mat.envMap === null) !== (env === null);
      mat.envMap = env;
      if (togglesDefine) mat.needsUpdate = true;
    }
  });

  const live = useGraphics().mirrors === 'on';
  const spec = getCockpitSpec(kind);
  // Nothing is built until somebody actually sits in a car
  const interior = kind ? getInterior(spec) : null;

  return (
    <group ref={cockpitRef} visible={false} matrixAutoUpdate={false}>
      <primitive object={shellGroup} />
      {interior && (
        <group key={kind ?? undefined} scale={spec.scale}>
          <Baked parts={interior.built.fixed} decals={interior.decals} />
          <Needle pose={interior.built.speed} needleRef={speedNeedleRef} material={interior.needle} />
          <Needle pose={interior.built.rpm} needleRef={rpmNeedleRef} material={interior.needle} />
          <group position={spec.wheel.pos} rotation={[spec.wheel.tilt, 0, 0]}>
            <group ref={wheelRimRef}>
              <Baked parts={interior.built.wheel} decals={interior.decals} />
              <primitive object={steeringGroup} />
            </group>
          </group>
          {!spec.noMirrors && (
            <>
              <MirrorGlass plane={spec.mirrors.center} geometry={mirrorGeo} texture={live ? mirrorRig.centerRT.texture : null} />
              <MirrorGlass plane={spec.mirrors.left} geometry={mirrorGeo} texture={live ? mirrorRig.leftRT.texture : null} />
              <MirrorGlass plane={spec.mirrors.right} geometry={mirrorGeo} texture={live ? mirrorRig.rightRT.texture : null} />
            </>
          )}
        </group>
      )}
    </group>
  );
});

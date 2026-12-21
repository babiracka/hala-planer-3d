import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { extend, useFrame, useThree } from '@react-three/fiber';
import { MeshReflectorMaterial as MeshReflectorMaterialImpl } from '@react-three/drei/materials/MeshReflectorMaterial';
import { BlurPass } from '@react-three/drei/materials/BlurPass';
import { consumeReflectorDirty } from '../utils/renderControl';

extend({ FastMeshReflectorMaterialImpl: MeshReflectorMaterialImpl });

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      fastMeshReflectorMaterialImpl: any;
    }
  }
}

export interface FastReflectorFloorProps {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
  normalScale?: THREE.Vector2;
  roughnessMap?: THREE.Texture;
  distortionMap?: THREE.Texture;
  distortion?: number;
  color?: string;
  mirror?: number;
  blur?: [number, number];
  resolution?: number;
  mixBlur?: number;
  mixStrength?: number;
  roughness?: number;
  metalness?: number;
  depthScale?: number;
  minDepthThreshold?: number;
  maxDepthThreshold?: number;
  /** Optional ref to ExteriorYard group so it is temporarily hidden during the indoor mirror pass */
  excludeGroupRef?: React.RefObject<THREE.Group | null>;
}

/**
 * High-performance drop-in planar floor reflector for the indoor concrete hall:
 * - Hides the entire exterior Smardzów yard during the indoor reflection render pass
 * - Skips reflection updates completely when the camera is outside on the yard (X < -3.5 m)
 * - Throttles reflection updates to alternating frames while camera moves, and 0 updates/s when still
 * - Properly disposes GPU WebGLRenderTargets on unmount
 */
export const FastReflectorFloor: React.FC<FastReflectorFloorProps> = ({
  blur = [180, 60],
  resolution = 256,
  mixBlur = 1.6,
  mixStrength = 1.25,
  mirror = 0.46,
  minDepthThreshold = 0.45,
  maxDepthThreshold = 1.35,
  depthScale = 0.42,
  distortion = 0.028,
  distortionMap,
  excludeGroupRef,
  ...standardProps
}) => {
  const materialRef = useRef<MeshReflectorMaterialImpl>(null);
  const { gl, camera, scene } = useThree();

  const hasBlur = blur[0] + blur[1] > 0;
  const depthToBlurRatioBias = 0.25;

  // Reusable math objects (zero GC allocations per frame)
  const reflectorPlane = useMemo(() => new THREE.Plane(), []);
  const normal = useMemo(() => new THREE.Vector3(), []);
  const reflectorWorldPosition = useMemo(() => new THREE.Vector3(), []);
  const cameraWorldPosition = useMemo(() => new THREE.Vector3(), []);
  const rotationMatrix = useMemo(() => new THREE.Matrix4(), []);
  const lookAtPosition = useMemo(() => new THREE.Vector3(0, 0, -1), []);
  const clipPlane = useMemo(() => new THREE.Vector4(), []);
  const view = useMemo(() => new THREE.Vector3(), []);
  const target = useMemo(() => new THREE.Vector3(), []);
  const q = useMemo(() => new THREE.Vector4(), []);
  const textureMatrix = useMemo(() => new THREE.Matrix4(), []);
  const virtualCamera = useMemo(() => new THREE.PerspectiveCamera(), []);

  // Frame throttling + camera motion detection
  const frameCounter = useRef(0);
  const warmupFrames = useRef(12);
  const lastCamPos = useRef(new THREE.Vector3(999, 999, 999));
  const lastCamQuat = useRef(new THREE.Quaternion(0, 0, 0, 1));

  const [fbo1, fbo2, blurpass, reflectorProps] = useMemo(() => {
    const parameters: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
    };
    const f1 = new THREE.WebGLRenderTarget(resolution, resolution, parameters);
    f1.depthBuffer = true;
    f1.depthTexture = new THREE.DepthTexture(resolution, resolution);
    f1.depthTexture.format = THREE.DepthFormat;
    f1.depthTexture.type = THREE.UnsignedShortType;

    const f2 = new THREE.WebGLRenderTarget(resolution, resolution, parameters);
    const bp = new BlurPass({
      gl,
      resolution,
      width: blur[0],
      height: blur[1],
      minDepthThreshold,
      maxDepthThreshold,
      depthScale,
      depthToBlurRatioBias,
    });

    const props = {
      mirror,
      textureMatrix,
      mixBlur,
      tDiffuse: f1.texture,
      tDepth: f1.depthTexture,
      tDiffuseBlur: f2.texture,
      hasBlur,
      mixStrength,
      minDepthThreshold,
      maxDepthThreshold,
      depthScale,
      depthToBlurRatioBias,
      distortion,
      distortionMap,
      mixContrast: 1,
      'defines-USE_BLUR': hasBlur ? '' : undefined,
      'defines-USE_DEPTH': depthScale > 0 ? '' : undefined,
      'defines-USE_DISTORTION': distortionMap ? '' : undefined,
    };
    return [f1, f2, bp, props];
  }, [
    gl,
    blur[0],
    blur[1],
    textureMatrix,
    resolution,
    mirror,
    hasBlur,
    mixBlur,
    mixStrength,
    minDepthThreshold,
    maxDepthThreshold,
    depthScale,
    distortion,
    distortionMap,
  ]);

  useEffect(() => {
    return () => {
      fbo1.depthTexture?.dispose();
      fbo1.dispose();
      fbo2.dispose();
      blurpass.renderTargetA?.dispose();
      blurpass.renderTargetB?.dispose();
    };
  }, [fbo1, fbo2, blurpass]);

  const beforeRender = useCallback(() => {
    const mat = materialRef.current as any;
    const parent = mat?.parent || mat?.__r3f?.parent;
    if (!parent) return false;

    reflectorWorldPosition.setFromMatrixPosition(parent.matrixWorld);
    cameraWorldPosition.setFromMatrixPosition(camera.matrixWorld);
    rotationMatrix.extractRotation(parent.matrixWorld);
    normal.set(0, 0, 1);
    normal.applyMatrix4(rotationMatrix);
    view.subVectors(reflectorWorldPosition, cameraWorldPosition);
    if (view.dot(normal) > 0) return false;

    view.reflect(normal).negate();
    view.add(reflectorWorldPosition);
    rotationMatrix.extractRotation(camera.matrixWorld);
    lookAtPosition.set(0, 0, -1);
    lookAtPosition.applyMatrix4(rotationMatrix);
    lookAtPosition.add(cameraWorldPosition);
    target.subVectors(reflectorWorldPosition, lookAtPosition);
    target.reflect(normal).negate();
    target.add(reflectorWorldPosition);

    virtualCamera.position.copy(view);
    virtualCamera.up.set(0, 1, 0);
    virtualCamera.up.applyMatrix4(rotationMatrix);
    virtualCamera.up.reflect(normal);
    virtualCamera.lookAt(target);
    virtualCamera.far = camera.far;
    virtualCamera.updateMatrixWorld();
    virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

    textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    textureMatrix.multiply(virtualCamera.projectionMatrix);
    textureMatrix.multiply(virtualCamera.matrixWorldInverse);
    textureMatrix.multiply(parent.matrixWorld);

    reflectorPlane.setFromNormalAndCoplanarPoint(normal, reflectorWorldPosition);
    reflectorPlane.applyMatrix4(virtualCamera.matrixWorldInverse);
    clipPlane.set(
      reflectorPlane.normal.x,
      reflectorPlane.normal.y,
      reflectorPlane.normal.z,
      reflectorPlane.constant
    );
    const projectionMatrix = virtualCamera.projectionMatrix;
    q.x = (Math.sign(clipPlane.x) + projectionMatrix.elements[8]) / projectionMatrix.elements[0];
    q.y = (Math.sign(clipPlane.y) + projectionMatrix.elements[9]) / projectionMatrix.elements[5];
    q.z = -1.0;
    q.w = (1.0 + projectionMatrix.elements[10]) / projectionMatrix.elements[14];
    clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
    projectionMatrix.elements[2] = clipPlane.x;
    projectionMatrix.elements[6] = clipPlane.y;
    projectionMatrix.elements[10] = clipPlane.z + 1.0;
    projectionMatrix.elements[14] = clipPlane.w;
    return true;
  }, [
    camera,
    clipPlane,
    lookAtPosition,
    normal,
    q,
    reflectorPlane,
    reflectorWorldPosition,
    rotationMatrix,
    target,
    textureMatrix,
    view,
    virtualCamera,
    cameraWorldPosition,
  ]);

  useFrame(() => {
    const mat = materialRef.current as any;
    const parent = mat?.parent || mat?.__r3f?.parent;
    if (!parent) return;

    // 1. Completely skip indoor concrete reflection pass when driving/looking outside on the yard
    if (camera.position.x < -3.5) return;

    frameCounter.current++;

    // 2. Check if camera moved or scene changed (always render first few warmup frames so GLB cars load into reflection)
    const sceneDirty = consumeReflectorDirty();
    const camMoved =
      lastCamPos.current.distanceToSquared(camera.position) > 1e-6 ||
      Math.abs(lastCamQuat.current.dot(camera.quaternion)) < 0.999999;

    const isWarmup = warmupFrames.current > 0;
    if (isWarmup) {
      // Spread warmup captures across frames so async GLB cars settle into reflections cleanly
      if (frameCounter.current % 6 !== 0) return;
      warmupFrames.current--;
    } else if (sceneDirty || camMoved) {
      // Half-rate reflection updates while camera/car moves (blurred concrete stays silky smooth at 2x FPS)
      if (!sceneDirty && frameCounter.current % 2 !== 0) return;
    } else {
      // Completely skip reflection render when camera and scene are static (0 GPU cost when idle!)
      return;
    }

    lastCamPos.current.copy(camera.position);
    lastCamQuat.current.copy(camera.quaternion);

    if (!beforeRender()) return;

    parent.visible = false;
    const yardGroup = excludeGroupRef?.current;
    const prevYardVisible = yardGroup ? yardGroup.visible : true;
    if (yardGroup) yardGroup.visible = false;

    const currentXrEnabled = gl.xr.enabled;
    const currentShadowAutoUpdate = gl.shadowMap.autoUpdate;
    gl.xr.enabled = false;
    gl.shadowMap.autoUpdate = false;

    gl.setRenderTarget(fbo1);
    gl.state.buffers.depth.setMask(true);
    if (!gl.autoClear) gl.clear();
    gl.render(scene, virtualCamera);
    if (hasBlur) blurpass.render(gl, fbo1, fbo2);

    gl.xr.enabled = currentXrEnabled;
    gl.shadowMap.autoUpdate = currentShadowAutoUpdate;
    parent.visible = true;
    if (yardGroup) yardGroup.visible = prevYardVisible;
    gl.setRenderTarget(null);
  });

  return (
    <fastMeshReflectorMaterialImpl
      ref={materialRef}
      attach="material"
      {...reflectorProps}
      {...standardProps}
    />
  );
};

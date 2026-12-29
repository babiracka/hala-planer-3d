import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { MeshReflectorMaterial as ReflectorMatImpl } from '@react-three/drei/materials/MeshReflectorMaterial';
import { BlurPass } from '@react-three/drei/materials/BlurPass';
import { PbrTextureSet } from '../utils/textures';
import { TRACING, useGraphics } from '../utils/graphicsSettings';
import { consumeReflectorDirty, getShadowMapVersion } from '../utils/renderControl';

interface SmartReflectorFloorProps {
  floorTex: PbrTextureSet;
  normalScale: THREE.Vector2;
  meshRef: React.RefObject<THREE.Mesh>;
}

/**
 * Planar floor reflector for Ray Tracing mode:
 * - Zero reflection renders when camera & scene are idle (reuses previous blurred FBO!)
 * - Auto-skips when camera is far outside the hall (e.g. drifting on the exterior yard)
 * - Temporarily hides `exterior-yard` during the interior mirror pass so 6 neighbor halls + 28 trees aren't re-rendered
 * - Cleanly disposes all FBOs on unmount / Ray Tracing toggle
 */
export const SmartReflectorFloor: React.FC<SmartReflectorFloorProps> = ({
  floorTex,
  normalScale,
  meshRef,
}) => {
  const { gl, scene, camera } = useThree();
  const { floor: resolution, floorEveryFrame } = TRACING[useGraphics().tracing];

  const state = useMemo(() => {
    const params = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
    };
    const fbo1 = new THREE.WebGLRenderTarget(resolution, resolution, params);
    const fbo2 = new THREE.WebGLRenderTarget(resolution, resolution, params);
    const blurPass = new BlurPass({
      gl,
      resolution,
      width: 320,
      height: 110,
      minDepthThreshold: 0.9,
      maxDepthThreshold: 1,
      depthScale: 0,
      depthToBlurRatioBias: 0.25,
    });

    const textureMatrix = new THREE.Matrix4();
    const material = new ReflectorMatImpl({
      map: floorTex.map,
      normalMap: floorTex.normalMap,
      normalScale,
      roughnessMap: floorTex.roughnessMap,
      color: '#a8afb7',
      roughness: 0.6,
      metalness: 0.08,
    });
    material.mirror = 0.4;
    material.textureMatrix = textureMatrix;
    material.mixBlur = 1.2;
    material.mixStrength = 1.1;
    material.tDiffuse = fbo1.texture;
    material.tDiffuseBlur = fbo2.texture;
    material.hasBlur = true;
    material.distortion = 0.012;
    material.distortionMap = floorTex.depthMap;
    material.defines = {
      ...(material.defines || {}),
      USE_BLUR: '',
      USE_DISTORTION: '',
    };

    return {
      fbo1,
      fbo2,
      blurPass,
      material,
      textureMatrix,
      virtualCamera: new THREE.PerspectiveCamera(),
      reflectorPlane: new THREE.Plane(),
      normal: new THREE.Vector3(),
      reflectorWorldPos: new THREE.Vector3(),
      cameraWorldPos: new THREE.Vector3(),
      rotationMatrix: new THREE.Matrix4(),
      lookAtPos: new THREE.Vector3(),
      clipPlane: new THREE.Vector4(),
      view: new THREE.Vector3(),
      target: new THREE.Vector3(),
      q: new THREE.Vector4(),
      lastCamElements: new Float32Array(16),
      lastZoom: 0,
      hasRenderedOnce: false,
      frameCounter: 0,
    };
  }, [gl, floorTex, normalScale, resolution]);

  const exteriorYardRef = useRef<THREE.Object3D | null>(null);

  useEffect(() => {
    return () => {
      state.fbo1.dispose();
      state.fbo2.dispose();
      state.blurPass.renderTargetA.dispose();
      state.blurPass.renderTargetB.dispose();
      state.blurPass.convolutionMaterial.dispose();
      state.material.dispose();
    };
  }, [state]);

  // Shadow-map version the cached reflection was rendered with (-1 = never)
  const reflectedShadowVersionRef = useRef(-1);

  useFrame(() => {
    const parent = meshRef.current;
    if (!parent) return;
    const flat = !(camera as THREE.PerspectiveCamera).isPerspectiveCamera;

    // Skip reflection rendering completely if camera is far out in the exterior yard
    const cx = camera.position.x;
    const cz = camera.position.z;
    if (cx < -16 || cx > 36 || cz < -16 || cz > 28) {
      return;
    }

    // Check if camera moved or scene changed (objects/gate/lift/driving)
    const dirty = consumeReflectorDirty();
    // Re-render once the shadow map was actually refreshed after the cached reflection (otherwise a
    // moved object or toggled gate with a static camera keeps an outdated reflection forever).
    // A refresh still pending for this frame's main render does not count yet: the version is bumped
    // when the refresh is scheduled, and rendering now would still use the old shadow map.
    const shadowVersion = getShadowMapVersion();
    const shadowStale = shadowVersion !== reflectedShadowVersionRef.current && !gl.shadowMap.needsUpdate;
    const camEl = camera.matrixWorld.elements;
    // Without perspective a zoom changes only the projection
    const zoomed = camera.projectionMatrix.elements[5];
    let camMoved = !state.hasRenderedOnce || (flat && zoomed !== state.lastZoom);
    if (!camMoved) {
      for (let i = 0; i < 16; i++) {
        if (Math.abs(camEl[i] - state.lastCamElements[i]) > 1e-4) {
          camMoved = true;
          break;
        }
      }
    }

    if (!camMoved && !dirty && !shadowStale) {
      return; // Scene and camera are static — reuse cached reflection FBO at zero GPU cost!
    }

    // On the cheaper levels every 2nd frame is enough while moving
    state.frameCounter += 1;
    if (!floorEveryFrame && state.hasRenderedOnce && !dirty && (state.frameCounter & 1) === 1) return;

    state.lastZoom = zoomed;
    for (let i = 0; i < 16; i++) {
      state.lastCamElements[i] = camEl[i];
    }

    const {
      reflectorWorldPos,
      cameraWorldPos,
      rotationMatrix,
      normal,
      view,
      lookAtPos,
      target,
      virtualCamera,
      textureMatrix,
      reflectorPlane,
      clipPlane,
      q,
    } = state;

    reflectorWorldPos.setFromMatrixPosition(parent.matrixWorld);
    cameraWorldPos.setFromMatrixPosition(camera.matrixWorld);
    rotationMatrix.extractRotation(parent.matrixWorld);
    normal.set(0, 0, 1).applyMatrix4(rotationMatrix);
    view.subVectors(reflectorWorldPos, cameraWorldPos);
    if (view.dot(normal) > 0) return;

    view.reflect(normal).negate().add(reflectorWorldPos);
    rotationMatrix.extractRotation(camera.matrixWorld);
    lookAtPos.set(0, 0, -1).applyMatrix4(rotationMatrix).add(cameraWorldPos);
    target.subVectors(reflectorWorldPos, lookAtPos).reflect(normal).negate().add(reflectorWorldPos);

    virtualCamera.position.copy(view);
    virtualCamera.up.set(0, 1, 0).applyMatrix4(rotationMatrix).reflect(normal);
    virtualCamera.lookAt(target);
    virtualCamera.far = 45; // Interior hall max diagonal is ~28 m — cull distant geometry cleanly!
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

    // Oblique near-plane clipping
    reflectorPlane.setFromNormalAndCoplanarPoint(normal, reflectorWorldPos);
    reflectorPlane.applyMatrix4(virtualCamera.matrixWorldInverse);
    clipPlane.set(
      reflectorPlane.normal.x,
      reflectorPlane.normal.y,
      reflectorPlane.normal.z,
      reflectorPlane.constant
    );
    const pm = virtualCamera.projectionMatrix;
    q.x = (Math.sign(clipPlane.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(clipPlane.y) + pm.elements[9]) / pm.elements[5];
    q.z = flat ? (1.0 - pm.elements[14]) / pm.elements[10] : -1.0;
    q.w = flat ? 1.0 : (1.0 + pm.elements[10]) / pm.elements[14];
    clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
    pm.elements[2] = clipPlane.x;
    pm.elements[6] = clipPlane.y;
    pm.elements[10] = clipPlane.z + (flat ? 0 : 1.0);
    pm.elements[14] = clipPlane.w - (flat ? 1.0 : 0);

    // Cache lookup of ExteriorYard so we skip rendering 6 neighbor buildings + 28 trees in the indoor mirror
    if (!exteriorYardRef.current) {
      exteriorYardRef.current = scene.getObjectByName('exterior-yard') ?? null;
    }
    const extYard = exteriorYardRef.current;
    const prevExtVisible = extYard ? extYard.visible : false;
    if (extYard) extYard.visible = false;

    parent.visible = false;
    const currentXrEnabled = gl.xr.enabled;
    const currentShadowAutoUpdate = gl.shadowMap.autoUpdate;
    gl.xr.enabled = false;
    gl.shadowMap.autoUpdate = false;

    gl.setRenderTarget(state.fbo1);
    gl.state.buffers.depth.setMask(true);
    if (!gl.autoClear) gl.clear();
    // Shadow casters (exterior-yard, this floor) are hidden for this pass: keep a pending shadow-map
    // refresh for the main render, otherwise three.js would redraw the map without them and clear the flag
    const pendingShadowRefresh = gl.shadowMap.needsUpdate;
    gl.shadowMap.needsUpdate = false;
    gl.render(scene, virtualCamera);
    gl.shadowMap.needsUpdate = pendingShadowRefresh;
    // If the refresh is still pending (main render does it), keep the old version so the next
    // frame re-renders the reflection with the fresh shadow map
    if (!pendingShadowRefresh) reflectedShadowVersionRef.current = shadowVersion;
    state.blurPass.render(gl, state.fbo1, state.fbo2);

    gl.xr.enabled = currentXrEnabled;
    gl.shadowMap.autoUpdate = currentShadowAutoUpdate;
    parent.visible = true;
    if (extYard) extYard.visible = prevExtVisible;
    gl.setRenderTarget(null);

    state.hasRenderedOnce = true;
  });

  return <primitive object={state.material} attach="material" />;
};

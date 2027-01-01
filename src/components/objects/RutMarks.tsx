import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getGroundY } from '../../utils/geometry';
import { renderOrigin, renderOriginVersion } from '../../utils/renderOrigin';
import { dirtyRuts, MAX_RUTS, rutDepth, rutSurface, rutX, rutYaw, rutZ } from '../../utils/softGround';
import { SURFACE_PARAMS } from '../../utils/surfaces';

const LENGTH = 0.72;
const dummy = new THREE.Object3D();
const color = new THREE.Color();

/** Ruts of all cars in soft ground (softGround.ts): one draw call, only changed ones are uploaded */
export const RutMarks: React.FC = React.memo(() => {
  const mesh = useMemo(() => {
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const material = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const m = new THREE.InstancedMesh(plane, material, MAX_RUTS);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_RUTS * 3), 3);
    m.count = 0;
    m.frustumCulled = false;
    m.receiveShadow = true;
    return m;
  }, []);
  useEffect(() => {
    for (let i = 0; i < MAX_RUTS; i++) if (rutDepth[i] > 0) dirtyRuts.add(i);
    return () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    };
  }, [mesh]);
  const origin = useRef(-1);

  useFrame(() => {
    if (origin.current !== renderOriginVersion()) {
      origin.current = renderOriginVersion();
      mesh.position.set(renderOrigin.x, 0, renderOrigin.z);
      for (let i = 0; i < MAX_RUTS; i++) if (rutDepth[i] > 0) dirtyRuts.add(i);
    }
    if (dirtyRuts.size === 0) return;
    dirtyRuts.forEach((i) => {
      const depth = rutDepth[i];
      const [x, z, yaw] = [rutX[i], rutZ[i], rutYaw[i]];
      const [dx, dz] = [Math.sin(yaw) * LENGTH * 0.5, Math.cos(yaw) * LENGTH * 0.5];
      const ahead = getGroundY(x + dx, z + dz);
      const behind = getGroundY(x - dx, z - dz);
      const sp = SURFACE_PARAMS[rutSurface[i]];
      dummy.position.set(x - renderOrigin.x, (ahead + behind) / 2 + 0.018, z - renderOrigin.z);
      dummy.rotation.set(-Math.atan2(ahead - behind, LENGTH), yaw, 0, 'YXZ');
      // Fresh tracks are faint and narrow, deep ones wide and dark
      dummy.scale.set(depth > 0 ? 0.16 + 0.18 * depth : 0, 1, LENGTH);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      const k = 1.1 - 0.7 * Math.min(1, depth * 1.4);
      mesh.setColorAt(i, color.setRGB(sp.markR * k, sp.markG * k, sp.markB * k));
      if (mesh.count <= i) mesh.count = i + 1;
      mesh.instanceMatrix.addUpdateRange(i * 16, 16);
      mesh.instanceColor!.addUpdateRange(i * 3, 3);
    });
    dirtyRuts.clear();
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  });

  return <primitive object={mesh} />;
});

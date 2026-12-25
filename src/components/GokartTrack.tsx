import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import { GOKART, GOKART_BARRIERS, GOKART_CENTER, GOKART_PARKING, GOKART_SIGN, GOKART_TURN } from '../utils/kartLine';
import { KART_COURSES } from '../utils/kartTimer';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { createAsphaltRoadTextures } from '../utils/textures';
import { addKartStart, addKartTrack, addKartTyres } from './kartKit';
import { additive, makeGradientTexture } from './NightLights';
import { addSign, GroundBuilder, mergeSigns, pbr, type P2, type Sign } from './roadKit';

/** GoKart Poznań on the field across the road from the hall. The asphalt it lies on is part of ExteriorYard.tsx */

const [OX, OZ] = GOKART_CENTER;
const LAMP_H = 7;
/** Beside the outer tyre walls (the real one is lit, too) */
const LAMPS: readonly P2[] = ([[-19, -29.5], [-17, 2], [-12, 36], [22.4, 34], [22.4, -4], [22.4, -40]] as const).map(([x, z]) => {
  const [s, c] = [Math.sin(GOKART_TURN), Math.cos(GOKART_TURN)];
  return [x * c - (z + 8) * s, x * s + (z + 8) * c];
});

function makeSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#15181c';
  c.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 64; i++) {
    c.fillStyle = (i + Math.floor(i / 32)) % 2 ? '#f2f3f1' : '#15181c';
    c.fillRect((i % 32) * 32, 192 + Math.floor(i / 32) * 32, 32, 32);
  }
  c.fillStyle = '#ffd02e';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '900 120px Arial, sans-serif';
  c.fillText('GOKART POZNAŃ', 512, 100, 960);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export const GokartTrack: React.FC = React.memo(() => {
  const lampsOn = useRef<THREE.Group>(null);
  const a = useMemo(() => {
    const road = new GroundBuilder(12, OX, OZ);
    const paint = new GroundBuilder(1, OX, OZ);
    addKartTrack(road, paint, GOKART, -0.08, -0.05, '#e4e4e4');
    addKartStart(paint, GOKART.line, KART_COURSES.gokart.start, GOKART.half, -0.04);
    // Parking bays of the karts
    for (const { x, z, rotY } of GOKART_PARKING) {
      const at = (f: number, d: number): P2 => [x + Math.sin(rotY) * f + Math.cos(rotY) * d, z + Math.cos(rotY) * f - Math.sin(rotY) * d];
      for (const d of [-1.3, 1.3]) paint.quad(at(-1.4, d - 0.05), at(-1.4, d + 0.05), at(1.4, d + 0.05), at(1.4, d - 0.05), -0.05, '#ffd02e');
    }

    const solid = new MergedGeometryBuilder();
    addKartTyres(solid, GOKART_BARRIERS, OX, OZ, 0.5);
    const { at: [sx, sz], rotY } = GOKART_SIGN;
    for (const d of [-2.6, 2.6]) solid.addBox(0.14, 3.8, 0.14, sx - OX + Math.cos(rotY) * d, 1.8, sz - OZ - Math.sin(rotY) * d, '#3a4048', 0, rotY, 0);
    solid.addBox(6, 1.5, 0.1, sx - OX, 3, sz - OZ, '#20252b', 0, rotY, 0);
    for (const [x, z] of LAMPS) solid.addCylinder(0.06, 0.1, LAMP_H, 6, x, LAMP_H / 2 - 0.2, z, '#6b7279');
    const signs: Sign[] = [];
    for (const s of [1, -1]) {
      addSign(signs, 5.8, 1.45, sx - OX + Math.sin(rotY) * 0.07 * s, 3, sz - OZ + Math.cos(rotY) * 0.07 * s, rotY + (s > 0 ? 0 : Math.PI), 0, 0, 1, 1);
    }

    const poolTex = makeGradientTexture('pool');
    const poolMat = additive(poolTex, '#ffe2bd');
    const headMat = new THREE.MeshBasicMaterial({ color: '#ffe9c8', toneMapped: false });
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), poolMat, LAMPS.length);
    const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.12, 0.6), headMat, LAMPS.length);
    const m = new THREE.Matrix4();
    const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    LAMPS.forEach(([x, z], i) => {
      pools.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0.02, z), flat, new THREE.Vector3(50, 50, 1)));
      heads.setMatrixAt(i, m.makeTranslation(x, LAMP_H - 0.2, z));
    });
    pools.computeBoundingSphere();
    heads.computeBoundingSphere();
    return {
      road: road.build(), paint: paint.build(), solid: solid.build(), signs: mergeSigns(signs), pools, heads, poolMat, headMat, poolTex,
      roadMat: pbr(createAsphaltRoadTextures(1), -1, { vertexColors: true }),
      paintMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
      solidMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
      signMat: new THREE.MeshStandardMaterial({ map: makeSignTexture(), roughness: 0.6 }),
    };
  }, []);

  useEffect(() => () => {
    a.signMat.map?.dispose();
    a.pools.geometry.dispose();
    a.heads.geometry.dispose();
    Object.values(a).forEach((d) => d.dispose());
  }, [a]);

  useFrame(() => {
    const k = ENV.palette.lamps;
    if (!lampsOn.current) return;
    lampsOn.current.visible = k > 0.02;
    a.poolMat.opacity = k * 0.4;
    a.headMat.color.setRGB(1.6 * k, 1.4 * k, 1.1 * k);
  });

  return (
    <group position={[OX, -HALL_ELEVATION, OZ]}>
      <mesh geometry={a.road} material={a.roadMat} receiveShadow />
      <mesh geometry={a.paint} material={a.paintMat} receiveShadow />
      <mesh geometry={a.solid} material={a.solidMat} castShadow receiveShadow />
      <mesh geometry={a.signs} material={a.signMat} />
      <group ref={lampsOn}>
        <primitive object={a.pools} />
        <primitive object={a.heads} />
      </group>
    </group>
  );
});

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { HALL_ELEVATION } from '../utils/geometry';
import { KART_SITES, type KartSite } from '../utils/kartTracks';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { createAsphaltRoadTextures } from '../utils/textures';
import { addKartStart, addKartTrack, addKartTyres } from './kartKit';
import { GroundBuilder, pbr, type P2 } from './roadKit';

/**
 * The kart tracks in and around Wrocław: road, kerbs, tyres and bays. The halls around the indoor ones are landmarks of
 * the city (city/landmarks/kartHalls.ts). GoKart Poznań has its own component (GokartTrack.tsx).
 */
const SITES = KART_SITES.filter((s) => s.id !== 'gokart');
/** Tracks are built when one gets this close and dropped a little further away (m) */
const NEAR = 260;
const FAR = 340;
/** How bright a hall under lamps is, by day and by night */
const LIT = '#a8a49c';
/** The floor of a hall is drawn this much above the one the wheels feel, the pavement of a yard likewise (m) */
const LIFT = 0.03;

const Track: React.FC<{ site: KartSite }> = React.memo(({ site }) => {
  const [ox, oz] = [Math.round(site.center[0]), Math.round(site.center[1])];
  const a = useMemo(() => {
    const { road: track, start, parking, indoor } = site;
    const road = new GroundBuilder(12, ox, oz);
    const paint = new GroundBuilder(1, ox, oz);
    addKartTrack(road, paint, track, 0.01, 0.025, '#e4e4e4');
    addKartStart(paint, track.line, start, track.half, 0.035);
    for (const { x, z, rotY } of parking) {
      const at = (f: number, d: number): P2 => [x + Math.sin(rotY) * f + Math.cos(rotY) * d, z + Math.cos(rotY) * f - Math.sin(rotY) * d];
      for (const d of [-0.9, 0.9]) paint.quad(at(-1.4, d - 0.05), at(-1.4, d + 0.05), at(1.4, d + 0.05), at(1.4, d - 0.05), 0.02, '#ffd02e');
    }
    const solid = new MergedGeometryBuilder();
    addKartTyres(solid, site.barriers(), ox, oz, 0.5);
    const lift = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 };
    const over = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 };
    // The sun and the time of day do not reach a hall: its lamps are part of the colours
    const inside = (extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ vertexColors: true, color: LIT, ...extra });
    const tex = createAsphaltRoadTextures(1);
    return {
      road: road.build(), paint: paint.build(), solid: solid.build(),
      roadMat: indoor ? inside({ map: tex.map, color: new THREE.Color(LIT).multiplyScalar(3), ...lift }) : pbr(tex, -1, { vertexColors: true }),
      paintMat: indoor ? inside(over) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...over }),
      solidMat: indoor ? inside() : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
    };
  }, [site, ox, oz]);
  useEffect(() => () => Object.values(a).forEach((d) => d.dispose()), [a]);

  return (
    <group position={[ox, site.y + LIFT - HALL_ELEVATION, oz]}>
      <mesh geometry={a.road} material={a.roadMat} receiveShadow />
      <mesh geometry={a.paint} material={a.paintMat} receiveShadow />
      <mesh geometry={a.solid} material={a.solidMat} castShadow={!site.indoor} receiveShadow />
    </group>
  );
});

export const KartTracks: React.FC = React.memo(() => {
  const [near, setNear] = useState<KartSite | null>(null);
  const wait = useRef(0);
  useFrame(({ camera }, dt) => {
    wait.current -= dt;
    if (wait.current > 0) return;
    wait.current = 0.5;
    const { x, z } = camera.position;
    const away = (s: KartSite) => Math.hypot(s.center[0] - x, s.center[1] - z);
    if (near && away(near) < FAR) return;
    // They are kilometres apart: never two at once
    const next = SITES.find((s) => away(s) < NEAR) ?? null;
    if (next !== near) setNear(next);
  });
  return near && <Track key={near.id} site={near} />;
});

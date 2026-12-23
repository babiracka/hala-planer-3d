import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { CameraMode } from '../types';
import { OLD_CIRCUIT } from '../city/bounds';
import { ENV } from '../utils/envState';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { POZNAN_BOUNDS } from '../utils/poznanTrack';
import { GroundBuilder, makeAwayMaterials, OX, OZ, Y0, Y_GRASS } from './roadKit';
import { Circuit } from './TorPoznan';
import { registerWeatherMaterials } from './WeatherEffects';

type Rect = readonly [number, number, number, number];
const B = POZNAN_BOUNDS;
const PLATE: Rect = [B.X_MIN, B.Z_MIN, B.X_MAX, B.Z_MAX];
/** The tone of the fields around */
const MEADOW = '#ffd9b0';
/** Built that far away, thrown away well beyond (m) */
const BUILD = 1500;
const DROP = 2500;

const distanceTo = ([x0, z0, x1, z1]: Rect, x: number, z: number): number =>
  Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));

/** Grass over a rectangle, relative to its middle */
function meadow(r: Rect): { geometry: THREE.BufferGeometry; x: number; z: number } {
  const [x, z] = [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
  const grass = new GroundBuilder(6);
  grass.rect(r[0] - x + OX, r[2] - x + OX, r[1] - z + OZ, r[3] - z + OZ, Y_GRASS, MEADOW);
  return { geometry: grass.build(), x, z };
}

/** The land the tiles leave out, and on it the circuit */
const Land: React.FC<{ rect: Rect; circuit?: boolean }> = ({ rect, circuit = false }) => {
  const a = useMemo(() => ({ mats: makeAwayMaterials(), grass: meadow(rect) }), [rect]);
  useEffect(() => {
    const m = a.mats;
    const unregister = registerWeatherMaterials({ ground: [m.road, m.paint, m.base], grass: [m.grass, m.trees], roof: [m.solid] });
    requestShadowMapUpdate(2);
    return () => {
      unregister();
      // Their textures are shared with the yard
      Object.values(m).forEach((mat) => mat.dispose());
      a.grass.geometry.dispose();
    };
  }, [a]);
  return (
    <>
      <mesh position={[a.grass.x, Y0, a.grass.z]} geometry={a.grass.geometry} material={a.mats.grass} receiveShadow />
      {circuit && <Circuit mats={a.mats} />}
    </>
  );
};

/** There only while the player is near; hidden as a whole beyond the fog */
const Nearby: React.FC<{ rect: Rect; on: boolean; children: React.ReactNode }> = ({ rect, on, children }) => {
  const [built, setBuilt] = useState(false);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    const d = on ? distanceTo(rect, camera.position.x, camera.position.z) : Infinity;
    if (d < BUILD !== built && (d < BUILD || d > DROP)) setBuilt(d < BUILD);
    if (ref.current) ref.current.visible = d < ENV.palette.fogFar + 20;
  });
  return <group ref={ref} visible={false}>{built && children}</group>;
};

/** Tor Poznań, and the empty meadow where it stood before (see OLD_CIRCUIT) */
export const PoznanWorld: React.FC<{ cameraMode: CameraMode }> = React.memo(({ cameraMode }) => {
  const on = cameraMode === 'walkthrough';
  return (
    <>
      <Nearby rect={PLATE} on={on}><Land rect={PLATE} circuit /></Nearby>
      <Nearby rect={OLD_CIRCUIT} on={on}><Land rect={OLD_CIRCUIT} /></Nearby>
    </>
  );
});

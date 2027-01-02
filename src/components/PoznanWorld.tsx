import React, { useEffect, useMemo, useRef, useState } from 'react';
import type * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import type { CameraMode } from '../types';
import { ENV } from '../utils/envState';
import { POZNAN_BOUNDS } from '../utils/poznanTrack';
import { makeAwayMaterials } from './roadKit';
import { Circuit } from './TorPoznan';
import { registerWeatherMaterials } from './WeatherEffects';

type Rect = readonly [number, number, number, number];
const B = POZNAN_BOUNDS;
const PLATE: Rect = [B.X_MIN, B.Z_MIN, B.X_MAX, B.Z_MAX];
/** Built that far away, thrown away well beyond (m) */
const BUILD = 1500;
const DROP = 2500;

const distanceTo = ([x0, z0, x1, z1]: Rect, x: number, z: number): number =>
  Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));

/** The circuit, laid on the ground of the tiles */
const Track: React.FC = () => {
  const mats = useMemo(makeAwayMaterials, []);
  useEffect(() => {
    const unregister = registerWeatherMaterials({ ground: [mats.road, mats.paint, mats.base], grass: [], roof: [mats.solid] });
    return () => {
      unregister();
      // Their textures are shared with the yard
      Object.values(mats).forEach((mat) => mat.dispose());
    };
  }, [mats]);
  return <Circuit mats={mats} />;
};

/** There only while the player is near; hidden as a whole beyond the fog */
export const Nearby: React.FC<{ rect: Rect; on: boolean; children: React.ReactNode }> = ({ rect, on, children }) => {
  const [built, setBuilt] = useState(false);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    const d = on ? distanceTo(rect, camera.position.x, camera.position.z) : Infinity;
    if (d < BUILD !== built && (d < BUILD || d > DROP)) setBuilt(d < BUILD);
    if (ref.current) ref.current.visible = d < ENV.palette.fogFar + 20;
  });
  return <group ref={ref} visible={false}>{built && children}</group>;
};

/** Tor Poznań */
export const PoznanWorld: React.FC<{ cameraMode: CameraMode }> = React.memo(({ cameraMode }) => {
  const on = cameraMode === 'walkthrough';
  return <Nearby rect={PLATE} on={on}><Track /></Nearby>;
});

import { useEffect, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { isWorldFrozen } from '../photo/photoState';
import { Gate } from '../race/RaceMarker';
import type { DriftFxFrameData } from '../utils/driftPhysics';
import { finishPoint, stepTram, stopTram } from './tramRun';
import { useTramView } from './tramStore';

/** The race against the tram: its rules every frame, and the finish in the street */
export function TramRace({ driftFxRef }: { driftFxRef: MutableRefObject<DriftFxFrameData> }) {
  const { waiting, run } = useTramView();
  useEffect(() => stopTram, []);
  useFrame(() => {
    if (isWorldFrozen()) return;
    const fx = driftFxRef.current;
    stepTram({ driving: fx.active, x: fx.carX, z: fx.carZ, speed: Math.hypot(fx.vx, fx.vz), rotY: fx.rotY });
  });
  const finish = waiting || run ? finishPoint() : null;
  return finish && <Gate x={finish.x} z={finish.z} radius={finish.radius} lane={null} label="META" color="#ffcd49" />;
}

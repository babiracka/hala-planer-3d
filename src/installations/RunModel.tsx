import React, { useEffect, useMemo } from 'react';
import type { CameraMode, SceneObject } from '../types';
import { useLayerHidden } from './draw';
import { runType, type InstallationRun } from './run';
import { buildRunGeometry } from './runGeometry';

const useRunGeometry = (run: InstallationRun, grow = 0) => {
  const geometry = useMemo(() => buildRunGeometry(run, grow), [run, grow]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
};

/** The plan from above looks from 100 m: a cable gets this much on every side (m) to stay a line there */
const THIN_FROM_ABOVE = 0.04;

/** Easier to hit than a cable. Not drawn, only clicked */
const ClickTarget: React.FC<{ run: InstallationRun; grow: number }> = ({ run, grow }) => (
  <mesh geometry={useRunGeometry(run, grow)}>
    <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
  </mesh>
);

const Route: React.FC<{ run: InstallationRun; selected: boolean; cameraMode: CameraMode }> = ({ run, selected, cameraMode }) => {
  const type = runType(run);
  const thin = type.layer !== 'vent' && type.shape === 'round';
  const above = cameraMode === '2d';
  return (
    <>
      <mesh geometry={useRunGeometry(run, thin && above ? THIN_FROM_ABOVE : 0)} castShadow={type.layer === 'vent'} receiveShadow>
        <meshStandardMaterial
          color={type.color}
          metalness={type.metal ? 0.45 : 0.05}
          roughness={type.metal ? 0.42 : 0.6}
          emissive="#ffc72e"
          emissiveIntensity={selected ? 0.35 : 0}
        />
      </mesh>
      {thin && cameraMode !== 'walkthrough' && <ClickTarget run={run} grow={above ? 0.2 : 0.06} />}
    </>
  );
};

/** A duct, pipe or cable, inside the group of its scene object */
export const RunModel: React.FC<{ obj: SceneObject; selected: boolean; cameraMode: CameraMode }> = ({ obj, selected, cameraMode }) => {
  const hidden = useLayerHidden(obj.run ? runType(obj.run).layer : 'vent');
  // A selected route shows even when its layer is off; on foot everything does
  if (!obj.run || (hidden && cameraMode !== 'walkthrough' && !selected)) return null;
  return <Route run={obj.run} selected={selected} cameraMode={cameraMode} />;
};

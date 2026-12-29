import React, { useEffect, useMemo } from 'react';
import type { CameraMode, SceneObject } from '../types';
import { useLayerHidden } from './draw';
import { fittingType, isHole, type Fitting } from './fitting';
import { HoleModel } from './HoleModel';
import { buildFittingGeometry } from './fittingGeometry';

/** From above, from 100 m, a socket is one pixel: there everything is at least this wide (m) */
const WIDTH_FROM_ABOVE = 0.4;

/** Also the preview while one is being put up */
export const FittingMesh: React.FC<{ fitting: Pick<Fitting, 'type' | 'duct'>; lit: boolean; cameraMode: CameraMode }> = ({ fitting: { type, duct }, lit, cameraMode }) => {
  const spec = fittingType({ type });
  const geometry = useMemo(() => buildFittingGeometry({ type, duct }), [type, duct]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const small = spec.layer === 'cable';
  return (
    <group scale={cameraMode === '2d' ? Math.max(1, WIDTH_FROM_ABOVE / Math.max(spec.w, duct ?? 0)) : 1}>
      <mesh geometry={geometry} castShadow={!small} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.5} metalness={0.15} emissive="#ffc72e" emissiveIntensity={lit ? 0.35 : 0} />
      </mesh>
      {/* Easier to hit than a socket. Not drawn, only clicked */}
      {small && cameraMode !== 'walkthrough' && (
        <mesh position={[0, 0, spec.d / 2]}>
          <boxGeometry args={[spec.w + 0.12, spec.h + 0.12, spec.d + 0.12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      )}
    </group>
  );
};

/** A vent, fan, socket or fuse box, inside the group of its scene object */
export const FittingModel: React.FC<{ obj: SceneObject; selected: boolean; cameraMode: CameraMode }> = ({ obj, selected, cameraMode }) => {
  const hidden = useLayerHidden(obj.fitting ? fittingType(obj.fitting).layer : 'vent');
  // It stays in the wall, whatever is hidden
  if (obj.fitting && isHole(obj.fitting)) {
    return <HoleModel id={obj.id} at={obj} fitting={obj.fitting} lit={selected} cameraMode={cameraMode} />;
  }
  if (!obj.fitting || (hidden && cameraMode !== 'walkthrough' && !selected)) return null;
  return (
    <group position={[0, obj.fitting.y, 0]}>
      <FittingMesh fitting={obj.fitting} lit={selected} cameraMode={cameraMode} />
    </group>
  );
};

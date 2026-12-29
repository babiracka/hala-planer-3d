import React, { useMemo } from 'react';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import { objectSize, SceneObject } from '../../types';
import { getOrCreateBadgeTexture } from '../ui/SpriteLabel';

const BADGE_HEIGHT = 0.32;
/** Narrower than this (m) both sizes go on one badge in the middle: two would cover each other */
const ONE_BADGE_BELOW = 1.2;
const COLOR = '#ffc72e';

const metres = (v: number): string => v.toFixed(2).replace('.', ',');

/** The sizes take the middle of the object, where its name would be */
export const dimensionsCoverName = (obj: SceneObject): boolean => {
  const { width, length } = objectSize(obj);
  return Math.min(width, length) < ONE_BADGE_BELOW;
};

/** Badge lying flat, readable from the plan camera (north, -X, is up and -Z is right) */
const FlatBadge: React.FC<{ text: string; x: number; z: number; alongLength: boolean; rotationY: number; room: number; maxHeight: number; above: boolean }> = ({
  text, x, z, alongLength, rotationY, room, maxHeight, above,
}) => {
  const { texture, aspect } = getOrCreateBadgeTexture(text, undefined, 'object');
  const height = Math.min(BADGE_HEIGHT, maxHeight, room / aspect);
  // Turned by this around Y the text runs along local X or Z; half a turn more when it would be upside down
  let turn = alongLength ? Math.PI / 2 : 0;
  const right = Math.sin(rotationY + turn);
  const up = -Math.cos(rotationY + turn);
  if (right < -0.01 || (right < 0.01 && up < 0)) turn += Math.PI;
  return (
    <mesh position={[x, 0.05, z]} rotation={[-Math.PI / 2, 0, turn]} renderOrder={19} raycast={() => null}>
      <planeGeometry args={[height * aspect, height]} />
      <meshBasicMaterial map={texture} transparent depthTest={!above} depthWrite={false} toneMapped={false} />
    </mesh>
  );
};

/** Outline and sizes of an object on the floor; from `above` nothing covers them. Lives in the group of the object, so it follows a drag */
export const DimensionOverlay: React.FC<{ obj: SceneObject; above: boolean }> = ({ obj, above }) => {
  const { width, length } = objectSize(obj);
  const outline = useMemo(() => {
    const [w, l] = [width / 2, length / 2];
    return [[-w, -l], [w, -l], [w, l], [-w, l], [-w, -l]].map(([x, z]) => new THREE.Vector3(x, 0.05, z));
  }, [width, length]);
  const common = { rotationY: obj.rotationY, above };

  return (
    <group>
      <Line points={outline} color={COLOR} lineWidth={1.5} depthTest={!above} transparent renderOrder={18} raycast={() => null} />
      {dimensionsCoverName(obj) ? (
        <FlatBadge
          {...common}
          text={`${metres(length)} × ${metres(width)}`}
          x={0}
          z={0}
          alongLength={length >= width}
          room={Math.max(length, width)}
          maxHeight={Math.min(length, width)}
        />
      ) : (
        <>
          <FlatBadge {...common} text={`${metres(width)} m`} x={0} z={length / 2} alongLength={false} room={width} maxHeight={BADGE_HEIGHT} />
          <FlatBadge {...common} text={`${metres(length)} m`} x={width / 2} z={0} alongLength room={length} maxHeight={BADGE_HEIGHT} />
        </>
      )}
    </group>
  );
};

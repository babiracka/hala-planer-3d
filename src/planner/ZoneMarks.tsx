import React, { useMemo } from 'react';
import { DoubleSide } from 'three';
import { Line } from '@react-three/drei';
import { CATALOG, type SceneObject } from '../types';
import { getGroundY } from '../utils/geometry';
import type { LiftOccupancy } from '../utils/liftOccupancy';
import { useGroup } from './group';
import { isHidden, useHiddenLayers } from './layers';
import type { Rect } from './shapes';
import { findZones, useZonesShown } from './zones';

const FREE = '#7cc4ff';
const BROKEN = '#ffa020';

interface Props {
  objects: SceneObject[];
  liftCars: LiftOccupancy;
  selectedId: string | null;
  /** The cars show the room for their doors themselves */
  showOpenDoors: boolean;
  above: boolean;
}

const Patch: React.FC<{ rect: Rect; broken: boolean; above: boolean }> = ({ rect, broken, above }) => {
  const [[x, z], [ax, az], , [bx, bz]] = rect;
  // Relative to the first corner: far from the hall world coordinates are too big for a buffer
  const width = Math.hypot(ax - x, az - z);
  const length = Math.hypot(bx - x, bz - z);
  const points = useMemo((): Array<[number, number, number]> => [[0, 0, 0], [width, 0, 0], [width, 0, length], [0, 0, length], [0, 0, 0]], [width, length]);
  const color = broken ? BROKEN : FREE;
  return (
    <group position={[x, getGroundY(x, z) + 0.04, z]} rotation-y={Math.atan2(z - az, ax - x)}>
      <mesh position={[width / 2, 0, length / 2]} rotation-x={-Math.PI / 2} scale={[width, length, 1]} renderOrder={16} raycast={() => null}>
        <planeGeometry />
        <meshBasicMaterial color={color} transparent opacity={broken ? 0.22 : 0.14} depthTest={!above} depthWrite={false} side={DoubleSide} toneMapped={false} />
      </mesh>
      <Line points={points} color={color} lineWidth={1.5} depthTest={!above} transparent renderOrder={17} raycast={() => null} />
    </group>
  );
};

const Marks: React.FC<Props> = ({ objects, liftCars, selectedId, showOpenDoors, above }) => {
  const group = useGroup();
  useHiddenLayers();
  const { zones } = findZones(objects, liftCars);
  return (
    <group>
      {zones.map(({ owner: { id, obj }, rect, broken }, i) => {
        if (obj && isHidden(obj)) return null;
        const selected = id === selectedId || group.includes(id);
        const drawn = showOpenDoors && obj !== null && CATALOG[obj.kind].category === 'car';
        return (broken || (selected && !drawn)) && <Patch key={`${id}-${i}`} rect={rect} broken={broken} above={above} />;
      })}
    </group>
  );
};

/** Floor that should stay free: of what is selected, and amber wherever something stands in it */
export const ZoneMarks: React.FC<Props> = React.memo((props) => (useZonesShown() ? <Marks {...props} /> : null));

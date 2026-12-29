import React, { useMemo } from 'react';
import { Line } from '@react-three/drei';
import type { SceneObject } from '../types';
import { getGroundY } from '../utils/geometry';
import type { LiftOccupancy } from '../utils/liftOccupancy';
import { findConflicts, useConflictsShown } from './conflicts';
import { isHidden, useHiddenLayers } from './layers';
import { FloorSpan } from './MeasureTool';
import type { Body } from './shapes';

const COLLISION = '#ff3b30';
const PASSAGE = '#ffa020';

const Outline: React.FC<{ body: Body; above: boolean }> = ({ body: { outline }, above }) => {
  const [x, z] = outline[0];
  const points = useMemo(() => [...outline, outline[0]].map((p): [number, number, number] => [p[0] - x, 0, p[1] - z]), [outline, x, z]);
  return (
    <group position={[x, getGroundY(x, z) + 0.06, z]}>
      <Line points={points} color={COLLISION} lineWidth={4} depthTest={!above} transparent renderOrder={18} raycast={() => null} />
    </group>
  );
};

/** Red outlines of things that stand in each other or in a wall, amber lines where nobody can pass */
const Marks: React.FC<{ objects: SceneObject[]; liftCars: LiftOccupancy; above: boolean }> = ({ objects, liftCars, above }) => {
  const { collisions, passages } = findConflicts(objects, liftCars);
  const bodies = useMemo(() => [...new Set(collisions.flatMap(({ a, b }) => (b ? [a, b] : [a])))], [collisions]);
  // With a layer hidden, half of what they are about may be missing
  const hidden = useHiddenLayers().size > 0;
  return (
    <group>
      {bodies.filter((b) => !hidden || !b.obj || !isHidden(b.obj)).map((b) => <Outline key={`${b.id}${b.obj ? '' : '-trailer'}`} body={b} above={above} />)}
      {!hidden && passages.map((p, i) => <FloorSpan key={i} a={p.a} b={p.b} color={PASSAGE} width={4} />)}
    </group>
  );
};

export const ConflictMarks: React.FC<{ objects: SceneObject[]; liftCars: LiftOccupancy; above: boolean }> = React.memo((props) =>
  useConflictsShown() ? <Marks {...props} /> : null);

import React, { useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { HALL, type CameraMode } from '../types';
import { getGroundY } from '../utils/geometry';
import { fittingSize, ROUND_HOLE, type Fitting } from './fitting';
import { isAgainstNeighbour, wallOf } from './holes';
import { cutHole, fillHole, useIsCut } from './wallHoles';

/** Edge of the lining around the hole and how far it stands out of the wall (m) */
const RIM = 0.012;
const PROUD = 0.004;
/** The banners hang 18 mm before the walls */
const BEFORE_WALL = 0.03;
/** The mark on the wall in the plan from above */
const WIDTH_FROM_ABOVE = 0.4;

function outline<T extends THREE.Path>(path: T, round: boolean, w: number, h: number): T {
  if (round) path.absarc(0, 0, w / 2, 0, Math.PI * 2, false);
  else path.moveTo(-w / 2, -h / 2).lineTo(w / 2, -h / 2).lineTo(w / 2, h / 2).lineTo(-w / 2, h / 2).closePath();
  return path;
}

/** A hole in a wall: cuts the wall and lines the cut. Inside a group that stands on the floor at `at`, turned with it */
export const HoleModel: React.FC<{
  id: string;
  at: { x: number; z: number; rotationY: number };
  fitting: Fitting;
  lit: boolean;
  cameraMode: CameraMode;
}> = ({ id, at: { x, z, rotationY }, fitting, lit, cameraMode }) => {
  const { w, h } = fittingSize(fitting);
  const round = fitting.type === ROUND_HOLE;
  const y = fitting.y + getGroundY(x, z);
  const found = useMemo(() => wallOf(x, z, rotationY, y), [x, z, rotationY, y]);
  // Dragged off its wall it is only a dark plate
  const { front, back } = found ?? { front: 0.01, back: 0 };
  const cut = useIsCut(id);

  useLayoutEffect(() => {
    if (!found) return;
    const { wall } = found;
    const inX = wall.axis === 'x';
    const middle = (wall[`${wall.axis}Min`] + wall[`${wall.axis}Max`]) / 2;
    const deep = (found.front - found.back) / 2 + BEFORE_WALL;
    const half = (w + RIM) / 2;
    cutHole(id, {
      x: inX ? middle : x, y, z: inX ? z : middle, hx: inX ? deep : half, hy: (h + RIM) / 2, hz: inX ? half : deep, round: round ? wall.axis : null,
    });
    return () => fillHole(id);
  }, [id, found, x, y, z, w, h, round]);

  const { lining, plate } = useMemo(() => {
    const shape = outline(new THREE.Shape(), round, w + RIM * 2, h + RIM * 2);
    shape.holes.push(outline(new THREE.Path(), round, w, h));
    const depth = front - back + PROUD * 2;
    return {
      lining: new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, back - PROUD),
      plate: new THREE.ShapeGeometry(outline(new THREE.Shape(), round, w + RIM, h + RIM), 20),
    };
  }, [round, w, h, front, back]);
  useEffect(() => () => {
    lining.dispose();
    plate.dispose();
  }, [lining, plate]);

  // Its outer end is the one away from the hall
  const blind = found && isAgainstNeighbour(found.wall);
  const outerIsBack = (Math.cos(rotationY) > 0) === (found !== null && found.wall.zMin < 0);
  const plates = !cut ? [front + PROUD / 2, back - PROUD / 2] : blind ? [outerIsBack ? back : front] : [];
  const middle = (front + back) / 2;
  return (
    <group position={[0, fitting.y, 0]}>
      <mesh geometry={lining} receiveShadow>
        <meshStandardMaterial color="#b9bfc6" roughness={0.9} emissive="#ffc72e" emissiveIntensity={lit ? 0.45 : 0} />
      </mesh>
      {plates.map((at) => (
        <mesh key={at} geometry={plate} position={[0, 0, at]}>
          <meshBasicMaterial color="#16191d" side={THREE.DoubleSide} />
        </mesh>
      ))}
      {/* Easier to hit than its edge. Not drawn, only clicked */}
      {cameraMode === '3d' && (
        <mesh position={[0, 0, middle]}>
          <boxGeometry args={[w + 0.06, h + 0.06, front - back + 0.02]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      )}
      {/* From above the wall hides it: a mark on top of the wall */}
      {cameraMode === '2d' && (
        <mesh position={[0, HALL.HEIGHT + 0.08 - y, middle]}>
          <boxGeometry args={[Math.max(w, WIDTH_FROM_ABOVE), 0.04, front - back + 0.24]} />
          <meshBasicMaterial color={lit ? '#ffc72e' : '#ff7a1a'} />
        </mesh>
      )}
    </group>
  );
};

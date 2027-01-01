import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { CATALOG, type CameraMode, type SceneObject } from '../types';
import { getGroundY } from '../utils/geometry';
import { onLevel, pointerTool } from '../utils/pointerTool';
import { CarModel } from '../components/objects/CarModel';
import { ScaledFurniture } from '../components/objects/ScaledFurniture';
import { DimensionOverlay } from '../components/objects/DimensionOverlay';
import { FittingModel } from '../installations/FittingModel';
import { RunModel } from '../installations/RunModel';
import { cancelCarry, getCarried, putDown, turnCarried, useCarried, type Spot, type Template } from './carry';
import { snapAngle, useSnap } from './snap';
import { SnapGuides } from './SnapGuides';
import { groupSpot, spotFor } from './spot';

/** Ground under the pointer, and whether Alt lets it go anywhere */
type At = [x: number, z: number, free: boolean];

const pointer = { clientX: 0, clientY: 0, altKey: false, over: null as EventTarget | null };
if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', (e) => Object.assign(pointer, { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, over: e.target }), { passive: true });
}

const spotOf = (what: Template, at: At): Spot => (what.others ? groupSpot : spotFor)(what, ...at);

const Carried: React.FC<{ what: Template; cameraMode: CameraMode }> = ({ what, cameraMode }) => {
  const { gl, camera } = useThree();
  const [at, setAt] = useState<At | null>(null);

  useEffect(() => {
    const el = gl.domElement;
    const pick = (e: { clientX: number; clientY: number; altKey: boolean }): At | null => {
      const hit = onLevel(e, el, camera, 0);
      // The yard is lower than the hall
      const at = hit && onLevel(e, el, camera, getGroundY(hit[0], hit[1]));
      return at && [at[0], at[1], e.altKey];
    };
    const spot = (p: At): Spot => spotOf(getCarried()!, p);
    if (pointer.over === el) setAt(pick(pointer));
    return pointerTool(el, {
      move: (e) => setAt(pick(e)),
      leave: () => setAt(null),
      click: (e) => {
        const p = pick(e);
        if (p && getCarried()) putDown(spot(p), e.shiftKey);
      },
      key: (key) => {
        if (key === 'Escape' || key === 'Delete' || key === 'Backspace') cancelCarry();
        else if (key === ',') turnCarried(Math.PI / 4);
        else if (key === '.') turnCarried(-Math.PI / 4);
        else if (key === '<') turnCarried(snapAngle());
        else if (key === '>') turnCarried(-snapAngle());
        else return false;
        return true;
      },
    });
  }, [gl, camera]);

  const snap = useSnap();
  const obj = useMemo((): SceneObject | null => (at ? { ...what, id: 'carried', ...spotOf(what, at) } : null), [what, at, snap]);
  if (!obj) return null;
  return (
    <>
      <Ghost obj={obj} cameraMode={cameraMode} />
      {what.others?.map(({ what: other, dx, dz }, i) => (
        <Ghost key={i} obj={{ ...other, id: `carried-${i}`, x: obj.x + dx, z: obj.z + dz }} cameraMode={cameraMode} />
      ))}
      {!obj.run && <SnapGuides obj={obj} />}
    </>
  );
};

const Ghost: React.FC<{ obj: SceneObject; cameraMode: CameraMode }> = ({ obj, cameraMode }) => {
  const { category } = CATALOG[obj.kind];
  return (
    <group position={[obj.x, getGroundY(obj.x, obj.z), obj.z]} rotation={[0, obj.rotationY, 0]}>
      <Suspense fallback={null}>
        {category === 'car' && <CarModel kind={obj.kind} color={obj.color} tuning={obj.tuning} roof={obj.roof} showOpenDoors={false} selected={false} />}
        {obj.run && <RunModel obj={obj} selected cameraMode={cameraMode} />}
        {obj.fitting && <FittingModel obj={obj} selected cameraMode={cameraMode} />}
        {category === 'equipment' && obj.kind !== 'installation' && <ScaledFurniture obj={obj} selected={false} />}
      </Suspense>
      {obj.kind !== 'installation' && <DimensionOverlay obj={obj} above={cameraMode === '2d'} />}
    </group>
  );
};

/** What was taken from the catalogue or pasted follows the pointer; a click puts it down */
export const CarryTool: React.FC<{ cameraMode: CameraMode }> = ({ cameraMode }) => {
  const what = useCarried();
  // Leaving the planner
  useEffect(() => cancelCarry, []);
  return what ? <Carried what={what} cameraMode={cameraMode} /> : null;
};

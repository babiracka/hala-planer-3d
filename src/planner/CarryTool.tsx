import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { CATALOG, type CameraMode, type SceneObject } from '../types';
import { getGroundY } from '../utils/geometry';
import { onLevel, pointerTool } from '../utils/pointerTool';
import { CarModel } from '../components/objects/CarModel';
import { ScaledFurniture } from '../components/objects/ScaledFurniture';
import { DimensionOverlay } from '../components/objects/DimensionOverlay';
import { RunModel } from '../installations/RunModel';
import { cancelCarry, getCarried, putDown, turnCarried, useCarried, type Spot, type Template } from './carry';
import { spotFor } from './spot';

const pointer = { clientX: 0, clientY: 0, over: null as EventTarget | null };
if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', (e) => Object.assign(pointer, { clientX: e.clientX, clientY: e.clientY, over: e.target }), { passive: true });
}

const Carried: React.FC<{ what: Template; cameraMode: CameraMode }> = ({ what, cameraMode }) => {
  const { gl, camera } = useThree();
  const [at, setAt] = useState<[number, number] | null>(null);

  useEffect(() => {
    const el = gl.domElement;
    const pick = (e: { clientX: number; clientY: number }): [number, number] | null => {
      const hit = onLevel(e, el, camera, 0);
      // The yard is lower than the hall
      return hit && onLevel(e, el, camera, getGroundY(hit[0], hit[1]));
    };
    const spot = (p: [number, number]): Spot => spotFor(getCarried()!, p[0], p[1]);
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
        else if (key === ',' || key === '<') turnCarried(Math.PI / 4);
        else if (key === '.' || key === '>') turnCarried(-Math.PI / 4);
        else return false;
        return true;
      },
    });
  }, [gl, camera]);

  const obj = useMemo((): SceneObject | null => (at ? { ...what, id: 'carried', ...spotFor(what, at[0], at[1]) } : null), [what, at]);
  if (!obj) return null;
  const isCar = CATALOG[obj.kind].category === 'car';
  return (
    <group position={[obj.x, getGroundY(obj.x, obj.z), obj.z]} rotation={[0, obj.rotationY, 0]}>
      <Suspense fallback={null}>
        {isCar && <CarModel kind={obj.kind} color={obj.color} tuning={obj.tuning} showOpenDoors={false} selected={false} />}
        {obj.run && <RunModel obj={obj} selected cameraMode={cameraMode} />}
        {CATALOG[obj.kind].category === 'equipment' && !obj.run && <ScaledFurniture obj={obj} selected={false} />}
      </Suspense>
      {!obj.run && <DimensionOverlay obj={obj} above={cameraMode === '2d'} />}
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

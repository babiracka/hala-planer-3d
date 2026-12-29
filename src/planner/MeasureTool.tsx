import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import type { SceneObject } from '../types';
import { useDrawing } from '../installations/draw';
import { Dot } from '../installations/RunEditor';
import { getGroundY } from '../utils/geometry';
import { onLevel, pointerTool } from '../utils/pointerTool';
import { useCarried } from './carry';
import { useGroup } from './group';
import { addEnd, endAt, getMeasure, sidesOf, stepBack, stopMeasuring, useMeasure } from './measure';
import { distance, outlinesOf, type Point } from './shapes';

const COLOR = '#7cc4ff';

/** A line on the floor with its length, seen through things */
export const FloorSpan: React.FC<{ a: Point; b: Point; color: string; width?: number }> = ({ a, b, color, width = 3 }) => {
  // Relative to the first end: far from the hall world coordinates are too big for a buffer
  const y = getGroundY(a[0], a[1]) + 0.05;
  const [dx, dy, dz] = [b[0] - a[0], getGroundY(b[0], b[1]) + 0.05 - y, b[1] - a[1]];
  const points = useMemo((): Array<[number, number, number]> => [[0, 0, 0], [dx, dy, dz]], [dx, dy, dz]);
  return (
    <group position={[a[0], y, a[1]]}>
      <Line points={points} color={color} lineWidth={width} depthTest={false} transparent renderOrder={19} raycast={() => null} />
      <Html position={[dx / 2, dy / 2, dz / 2]} center zIndexRange={[14, 0]} style={{ pointerEvents: 'none' }}>
        <div className="dim-badge measure-badge" style={{ borderColor: color }}>{distance(a, b).toFixed(2).replace('.', ',')} m</div>
      </Html>
    </group>
  );
};

const End: React.FC<{ at: Point; color?: string }> = ({ at, color = COLOR }) => (
  <Dot at={[at[0], 0.05, at[1]]} y={getGroundY(at[0], at[1])} px={4} color={color} />
);

const Tape: React.FC<{ objects: SceneObject[] }> = ({ objects }) => {
  const { gl, camera, setEvents } = useThree();
  const { from, lines } = useMeasure();
  const [tip, setTip] = useState<Point | null>(null);
  const sides = useMemo(() => sidesOf(outlinesOf(objects)), [objects]);
  const sidesNow = useRef(sides);
  sidesNow.current = sides;

  // Things under the pointer are neither grabbed nor selected
  useEffect(() => {
    setEvents({ enabled: false });
    return () => setEvents({ enabled: true });
  }, [setEvents]);

  useEffect(() => {
    const el = gl.domElement;
    const last = { clientX: 0, clientY: 0, shiftKey: false, altKey: false, on: false };
    const pick = (): Point | null => {
      const hit = onLevel(last, el, camera, 0);
      // The yard is lower than the hall
      const at = hit && onLevel(last, el, camera, getGroundY(hit[0], hit[1]));
      return at && endAt(at, sidesNow.current, getMeasure().from, last.shiftKey, last.altKey);
    };
    const note = ({ clientX, clientY, shiftKey, altKey }: PointerEvent) => Object.assign(last, { clientX, clientY, shiftKey, altKey, on: true });
    // The line follows Shift and Alt also while the mouse stands still
    const onMod = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' && e.key !== 'Alt') return;
      if (e.key === 'Alt') e.preventDefault(); // the menu of the browser
      last.shiftKey = e.shiftKey;
      last.altKey = e.altKey;
      if (last.on) setTip(pick());
    };
    window.addEventListener('keydown', onMod);
    window.addEventListener('keyup', onMod);
    const end = pointerTool(el, {
      move: (e) => {
        note(e);
        setTip(pick());
      },
      leave: () => {
        last.on = false;
        setTip(null);
      },
      click: (e) => {
        note(e);
        const p = pick();
        if (p) addEnd(p);
        setTip(p);
      },
      key: (key) => {
        if (key === 'Escape') stepBack();
        return key === 'Escape';
      },
    });
    return () => {
      end();
      window.removeEventListener('keydown', onMod);
      window.removeEventListener('keyup', onMod);
    };
  }, [gl, camera]);

  return (
    <group>
      {lines.map(([a, b], i) => (
        <group key={i}>
          <FloorSpan a={a} b={b} color={COLOR} />
          <End at={a} />
          <End at={b} />
        </group>
      ))}
      {from && tip && distance(from, tip) > 0.005 && <FloorSpan a={from} b={tip} color="#ffffff" />}
      {from && <End at={from} />}
      {tip && <End at={tip} color="#ffffff" />}
    </group>
  );
};

/** Measures the floor between two clicks. Ends once something is selected, carried or drawn */
export const MeasureTool: React.FC<{ objects: SceneObject[]; selectedId: string | null; onDeselect: () => void }> = ({ objects, selectedId: single, onDeselect }) => {
  const [first] = useGroup();
  const selectedId = single ?? first;
  const { on } = useMeasure();
  const busy = useCarried() !== null;
  const drawing = useDrawing();
  const wasOn = useRef(false);
  useEffect(() => {
    if (!on) wasOn.current = false;
    else if (busy || drawing) stopMeasuring();
    else if (!selectedId) wasOn.current = true;
    // Selected before it: let go of. Selected since, on the list: the tape goes away
    else if (wasOn.current) stopMeasuring();
    else onDeselect();
  }, [on, busy, drawing, selectedId, onDeselect]);
  // Leaving the planner
  useEffect(() => stopMeasuring, []);
  return on ? <Tape objects={objects} /> : null;
};

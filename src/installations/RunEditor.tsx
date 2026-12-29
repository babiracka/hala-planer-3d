import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import type { SceneObject } from '../types';
import { getGroundY } from '../utils/geometry';
import { addPoint, cancelDrawing, finishDrawing, getDraw, placeFitting, setDrawHeight, setPlacingHeight, undoPoint, useDraw } from './draw';
import { FITTINGS, nearestWall, onDuct, underDuct, wallAlongRay, type FittingPose } from './fitting';
import { FittingMesh } from './FittingModel';
import { pathTo, riserOf, runLength, worldPoints, type RunPoint } from './run';
import { buildRunGeometry } from './runGeometry';

/** Points snap to this grid (m) */
const GRID = 0.1;
/** How near the pointer catches the point of another route (px) */
const CATCH_PX = 14;
/** The pointer moved further than this: the camera was turned, no point is added (px) */
const CLICK_PX = 6;

const grid = (v: number): number => Math.round(v / GRID) / Math.round(1 / GRID);

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane();
const hit = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

/** Where the pointer meets the level plane at world height `y`; null: it looks past it */
function onLevel(e: PointerEvent, el: HTMLElement, camera: THREE.Camera, y: number): [number, number] | null {
  const r = el.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
  ray.setFromCamera(ndc, camera);
  plane.setComponents(up.x, up.y, up.z, -y);
  return ray.ray.intersectPlane(plane, hit) && hit.distanceTo(camera.position) < 400 ? [hit.x, hit.z] : null;
}

/** The click that follows a pointerup does not reach the objects of the hall */
function swallowClick(el: HTMLElement): void {
  const stop = (e: Event) => e.stopImmediatePropagation();
  el.addEventListener('click', stop, { capture: true, once: true });
  // By touch it comes a moment later, or not at all
  window.setTimeout(() => el.removeEventListener('click', stop, true), 300);
}

/** A ball of the same size on the screen from any distance: the plan from above looks from 100 m */
const Dot: React.FC<{ at: RunPoint; y: number; px: number; color: string } & Pick<React.ComponentProps<'mesh'>, 'onPointerDown' | 'onClick'>> = ({
  at, y, px, color, ...events
}) => {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ camera, size }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const view = 2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360) * camera.position.distanceTo(mesh.position);
    mesh.scale.setScalar((view / size.height) * px);
  });
  return (
    <mesh ref={ref} position={[at[0], at[1] + y, at[2]]} renderOrder={20} {...events}>
      <sphereGeometry args={[1, 16, 12]} />
      <meshBasicMaterial color={color} depthTest={false} transparent />
    </mesh>
  );
};

interface PointerTool {
  move: (e: PointerEvent) => void;
  leave: () => void;
  click: (e: PointerEvent) => void;
  /** true: the key was for the tool */
  key: (key: string) => boolean;
}

/** Clicks in the hall go to the tool instead of selecting objects, turning the camera still works. Returns the end of it */
function pointerTool(el: HTMLElement, tool: PointerTool): () => void {
  let down: { x: number; y: number; id: number } | null = null;
  const onMove = (e: PointerEvent) => {
    if (!e.buttons) tool.move(e);
  };
  const onDown = (e: PointerEvent) => {
    // A second finger is a zoom
    down = e.button === 0 && !down ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
  };
  const onUp = (e: PointerEvent) => {
    const from = down;
    down = null;
    if (from?.id === e.pointerId && Math.hypot(e.clientX - from.x, e.clientY - from.y) <= CLICK_PX) tool.click(e);
  };
  const onClick = (e: Event) => e.stopImmediatePropagation();
  const onKey = (e: KeyboardEvent) => {
    const field = e.target as HTMLInputElement | null;
    if (field && ['INPUT', 'TEXTAREA', 'SELECT'].includes(field.tagName) && field.type !== 'range' && field.type !== 'checkbox') return;
    if (!tool.key(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointerleave', tool.leave);
  window.addEventListener('pointerup', onUp);
  el.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onKey, true);
  const cursorBefore = el.style.cursor;
  el.style.cursor = 'crosshair';
  return () => {
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointerleave', tool.leave);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('keydown', onKey, true);
    el.style.cursor = cursorBefore;
    el.removeEventListener('click', onClick, true);
    // The one that ended the route
    swallowClick(el);
  };
}

/** Draws a new route: a click adds a point at the chosen height */
const RunDrawer: React.FC<{ objects: SceneObject[] }> = ({ objects }) => {
  const { gl, camera } = useThree();
  const { points, type, size, height, square } = useDraw();
  const [cursor, setCursor] = useState<RunPoint | null>(null);
  const caught = useMemo(() => objects.filter((o) => o.run).flatMap((o) => {
    const floor = getGroundY(o.x, o.z);
    return worldPoints(o).map((p) => ({ p, floor }));
  }), [objects]);
  const floor = points.length ? getGroundY(points[0][0], points[0][2]) : 0;

  useEffect(() => {
    const el = gl.domElement;
    const v = new THREE.Vector3();

    const pick = (e: PointerEvent): RunPoint | null => {
      const draw = getDraw();
      const last = draw.points[draw.points.length - 1] as RunPoint | undefined;
      const r = el.getBoundingClientRect();
      const px = (x: number, y: number, z: number) => {
        v.set(x, y, z).project(camera);
        return v.z > 1 ? Infinity : Math.hypot(((v.x + 1) / 2) * r.width + r.left - e.clientX, ((1 - v.y) / 2) * r.height + r.top - e.clientY);
      };
      let best: RunPoint | null = null;
      let near = CATCH_PX;
      for (const c of caught) {
        const d = px(c.p[0], c.p[1] + c.floor, c.p[2]);
        if (d >= near) continue;
        near = d;
        // Its height, counted from the floor this route started on
        best = [c.p[0], last ? c.p[1] + c.floor - floor : c.p[1], c.p[2]];
      }
      // The last point at the height of now: there a click ends the route, or takes it straight up or down
      if (last && px(last[0], draw.height + floor, last[2]) < near) return [last[0], draw.height, last[2]];
      if (best) return best;

      let at = onLevel(e, el, camera, draw.height + floor);
      // The first point: the floor under it may be the lower yard
      if (at && !last) at = onLevel(e, el, camera, draw.height + getGroundY(at[0], at[1]));
      if (!at) return null;
      const x = grid(at[0]);
      const z = grid(at[1]);
      if (!last || !draw.square) return [x, draw.height, z];
      return Math.abs(at[0] - last[0]) > Math.abs(at[1] - last[2]) ? [x, draw.height, last[2]] : [last[0], draw.height, z];
    };

    return pointerTool(el, {
      move: (e) => setCursor(pick(e)),
      leave: () => setCursor(null),
      click: (e) => {
        const p = pick(e);
        if (p) addPoint(p);
        setCursor(null);
      },
      key: (key) => {
        if (key === 'Enter') finishDrawing();
        else if (key === 'Escape') cancelDrawing();
        else if (key === 'Backspace') undoPoint();
        else if (key === 'PageUp') setDrawHeight(getDraw().height + 0.1);
        else if (key === 'PageDown') setDrawHeight(getDraw().height - 0.1);
        else return false;
        return true;
      },
    });
  }, [gl, camera, caught, floor]);

  const last = points[points.length - 1] as RunPoint | undefined;
  const ahead = useMemo(() => (last && cursor ? pathTo(last, cursor, square) : []), [last, cursor, square]);
  const geometry = useMemo(() => {
    const all = [...points, ...ahead];
    return all.length > 1 ? buildRunGeometry({ type, size, points: all }) : null;
  }, [points, ahead, type, size]);
  useEffect(() => () => geometry?.dispose(), [geometry]);

  const tip = cursor ?? last;
  const y = tip && !last ? getGroundY(tip[0], tip[2]) : floor;
  return (
    <group>
      {geometry && (
        <mesh geometry={geometry} position={[0, floor, 0]}>
          <meshBasicMaterial color="#ffc72e" transparent opacity={0.7} />
        </mesh>
      )}
      {points.map((p, i) => <Dot key={i} at={p} y={floor} px={4} color="#ffffff" />)}
      {tip && (
        <>
          <Dot at={tip} y={y} px={6} color="#ff7a1a" />
          <Html position={[tip[0], tip[1] + y + 0.2, tip[2]]} zIndexRange={[14, 0]} style={{ pointerEvents: 'none' }}>
            <div className="dim-badge run-badge">
              {last && ahead.length > 0 && `${runLength([last, ...ahead]).toFixed(2)} m · `}wys. {(cursor ? cursor[1] : height).toFixed(2)} m
            </div>
          </Html>
        </>
      )}
    </group>
  );
};

/** Puts up vents, fans, sockets and fuse boxes: they catch the wall, the ceiling or the duct they belong on */
const FittingPlacer: React.FC<{ objects: SceneObject[]; type: number; above: boolean }> = ({ objects, type, above }) => {
  const { gl, camera } = useThree();
  const { placingHeight } = useDraw();
  const [cursor, setCursor] = useState<FittingPose | null>(null);

  useEffect(() => {
    const el = gl.domElement;
    const spec = FITTINGS[type];
    const pick = (e: PointerEvent): FittingPose | null => {
      const y = getDraw().placingHeight;
      let at = onLevel(e, el, camera, y);
      if (at) at = onLevel(e, el, camera, y + getGroundY(at[0], at[1]));
      if (spec.mount === 'wall') {
        // `ray` still holds the pointer
        const wall = above ? null : wallAlongRay(ray.ray.origin, ray.ray.direction, y, spec.w);
        if (wall) return wall;
        const near = at && nearestWall(at[0], at[1], y, spec.w);
        if (near) return near;
      } else if (at) {
        const caught = spec.mount === 'duct' ? onDuct(at[0], at[1], objects) : underDuct(at[0], at[1], objects);
        if (caught) return caught;
      }
      return at && { x: grid(at[0]), z: grid(at[1]), y, rotationY: 0 };
    };
    return pointerTool(el, {
      move: (e) => setCursor(pick(e)),
      leave: () => setCursor(null),
      click: (e) => {
        const pose = pick(e);
        if (pose) placeFitting(pose);
      },
      key: (key) => {
        if (key === 'Enter' || key === 'Escape') cancelDrawing();
        else if (key === 'PageUp') setPlacingHeight(getDraw().placingHeight + 0.1);
        else if (key === 'PageDown') setPlacingHeight(getDraw().placingHeight - 0.1);
        else return false;
        setCursor(null);
        return true;
      },
    });
  }, [gl, camera, type, above, objects]);

  if (!cursor) return null;
  // On a duct its height counts, elsewhere the chosen one, also when that changes under a still pointer
  const y = FITTINGS[type].mount === 'wall' ? placingHeight : cursor.y;
  return (
    <group position={[cursor.x, y + getGroundY(cursor.x, cursor.z), cursor.z]}>
      <group rotation={[0, cursor.rotationY, 0]}>
        <FittingMesh fitting={{ type, duct: cursor.duct }} lit cameraMode={above ? '2d' : '3d'} />
      </group>
      <Html position={[0, 0.25, 0]} zIndexRange={[14, 0]} style={{ pointerEvents: 'none' }}>
        <div className="dim-badge run-badge">wys. {y.toFixed(2)} m</div>
      </Html>
    </group>
  );
};

/** Points of the selected route, dragged level */
const RunHandles: React.FC<{
  obj: SceneObject;
  /** The plan from above */
  above: boolean;
  onUpdate: (id: string, patch: Partial<SceneObject>) => void;
  onDraggingChange: (dragging: boolean) => void;
}> = ({ obj, above, onUpdate, onDraggingChange }) => {
  const { gl, camera } = useThree();
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const objRef = useRef(obj);
  useEffect(() => {
    objRef.current = obj;
  }, [obj]);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);
  const floor = getGroundY(obj.x, obj.z);

  const world = worldPoints(obj);
  /** From above the points of a riser lie on one another and share a number */
  const numberOf = (i: number): string => {
    const [from, to] = above ? riserOf(world, i) : [i, i];
    return from === to ? String(i + 1) : i === from ? `${from + 1}–${to + 1}` : '';
  };

  const grab = (e: ThreeEvent<PointerEvent>, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    stopRef.current?.();
    const [from, to] = riserOf(objRef.current.run?.points ?? [], index);
    // At once: the state behind onDraggingChange comes a render later
    if (controls) controls.enabled = false;
    onDraggingChange(true);
    const move = (ev: PointerEvent) => {
      const o = objRef.current;
      if (!o.run?.points[index]) return;
      const y = o.run.points[index][1];
      const at = onLevel(ev, gl.domElement, camera, y + getGroundY(o.x, o.z));
      if (!at) return;
      const c = Math.cos(o.rotationY);
      const s = Math.sin(o.rotationY);
      const dx = grid(at[0]) - o.x;
      const dz = grid(at[1]) - o.z;
      const next: RunPoint = [Math.round((dx * c - dz * s) * 100) / 100, y, Math.round((dx * s + dz * c) * 100) / 100];
      const now = o.run.points[index];
      if (next[0] === now[0] && next[2] === now[2]) return;
      onUpdate(o.id, { run: { ...o.run, points: o.run.points.map((p, i): RunPoint => (i >= from && i <= to ? [next[0], p[1], next[2]] : p)) } });
    };
    const stop = () => {
      stopRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      if (controls) controls.enabled = true;
      // The floor or a car under the point would take it and the route would no longer be selected
      swallowClick(gl.domElement);
      onDraggingChange(false);
    };
    stopRef.current = stop;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  return (
    <group>
      {world.map((p, i) => (
        <group key={i}>
          <Dot at={p} y={floor} px={9} color="#ff7a1a" onPointerDown={(e) => grab(e, i)} onClick={(e) => e.stopPropagation()} />
          <Html position={[p[0], p[1] + floor, p[2]]} center zIndexRange={[14, 0]} style={{ pointerEvents: 'none' }}>
            <span className="run-point-no">{numberOf(i)}</span>
          </Html>
        </group>
      ))}
    </group>
  );
};

/** Drawing and changing routes in the planner views */
export const RunEditor: React.FC<{
  objects: SceneObject[];
  selectedId: string | null;
  above: boolean;
  onUpdate: (id: string, patch: Partial<SceneObject>) => void;
  onDraggingChange: (dragging: boolean) => void;
}> = ({ objects, selectedId, above, onUpdate, onDraggingChange }) => {
  const { drawing, placing } = useDraw();
  // Leaving the planner
  useEffect(() => cancelDrawing, []);
  if (drawing) return <RunDrawer objects={objects} />;
  if (placing !== null) return <FittingPlacer objects={objects} type={placing} above={above} />;
  const selected = objects.find((o) => o.id === selectedId);
  return selected?.run ? <RunHandles key={selected.id} obj={selected} above={above} onUpdate={onUpdate} onDraggingChange={onDraggingChange} /> : null;
};

import type { ThreeEvent } from '@react-three/fiber';
import type { SceneObject } from '../types';
import { getDraw } from '../installations/draw';
import { CLICK_PX, onLevel, swallowClick } from '../utils/pointerTool';
import { getCarried } from './carry';
import { spotFor } from './spot';

/** In the planner an object is moved by dragging it */
export function grabObject(
  e: ThreeEvent<PointerEvent>,
  obj: SceneObject,
  onMove: (id: string, patch: Partial<SceneObject>) => void,
  onSelect: (id: string) => void,
  onDragging: (dragging: boolean) => void
): void {
  const draw = getDraw();
  if (e.button !== 0 || !e.nativeEvent.isPrimary || getCarried() || draw.drawing || draw.placing !== null) return;
  const el = e.nativeEvent.target as HTMLElement;
  // Where it was caught stays under the pointer
  const level = e.point.y;
  const from = onLevel(e.nativeEvent, el, e.camera, level);
  if (!from) return;
  e.stopPropagation();
  const { camera, pointerId } = e;
  const { clientX, clientY } = e.nativeEvent;
  let moving = false;
  let last = { x: obj.x, z: obj.z };
  // A finger may be the first of a pinch: the camera is held only once it has moved the object
  const touch = e.pointerType === 'touch';
  if (!touch) onDragging(true);
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    if (!moving) {
      if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) <= CLICK_PX) return;
      moving = true;
      if (touch) onDragging(true);
      onSelect(obj.id);
    }
    const at = onLevel(ev, el, camera, level);
    if (!at) return;
    const spot = spotFor(obj, obj.x + at[0] - from[0], obj.z + at[1] - from[1], ev.altKey);
    if (spot.x === last.x && spot.z === last.z) return;
    last = spot;
    onMove(obj.id, spot);
  };
  const release = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    window.removeEventListener('pointerdown', second, true);
    if (moving) swallowClick(el);
    onDragging(false);
  };
  const stop = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) release();
  };
  const second = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) return;
    if (moving) onMove(obj.id, { x: obj.x, z: obj.z, rotationY: obj.rotationY });
    release();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  window.addEventListener('pointerdown', second, true);
}

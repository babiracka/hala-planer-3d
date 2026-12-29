import type { ThreeEvent } from '@react-three/fiber';
import type { SceneObject } from '../types';
import { getDraw } from '../installations/draw';
import { getGroundY } from '../utils/geometry';
import { CLICK_PX, onLevel, swallowClick } from '../utils/pointerTool';
import { getCarried } from './carry';
import { spotFor } from './spot';

/** On the plan from above an object is moved by dragging it, as the rest of the plan is */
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
  const level = getGroundY(obj.x, obj.z);
  const from = onLevel(e.nativeEvent, el, e.camera, level);
  if (!from) return;
  e.stopPropagation();
  const { camera, pointerId } = e;
  const { clientX, clientY } = e.nativeEvent;
  let moving = false;
  let last = { x: obj.x, z: obj.z };
  onDragging(true);
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    if (!moving) {
      if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) <= CLICK_PX) return;
      moving = true;
      onSelect(obj.id);
    }
    const at = onLevel(ev, el, camera, level);
    if (!at) return;
    const spot = spotFor(obj, obj.x + at[0] - from[0], obj.z + at[1] - from[1]);
    if (spot.x === last.x && spot.z === last.z) return;
    last = spot;
    onMove(obj.id, spot);
  };
  const stop = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    if (moving) swallowClick(el);
    onDragging(false);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
}

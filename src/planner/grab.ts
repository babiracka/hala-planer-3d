import type { ThreeEvent } from '@react-three/fiber';
import type { SceneObject } from '../types';
import { getDraw } from '../installations/draw';
import { CLICK_PX, onLevel, swallowClick } from '../utils/pointerTool';
import { getCarried } from './carry';
import { editGroup, movedBy } from './group';
import { holdStep } from './history';
import { setDragged } from './snap';
import { groupSpot, spotFor } from './spot';

/** In the planner an object is moved by dragging it */
export function grabObject(
  e: ThreeEvent<PointerEvent>,
  obj: SceneObject,
  onMove: (id: string, patch: Partial<SceneObject>) => void,
  onSelect: (id: string) => void,
  onDragging: (dragging: boolean) => void,
  /** All that moves along when several are selected, this one included */
  members: readonly SceneObject[] = []
): void {
  const draw = getDraw();
  // With Shift a frame is drawn, see MarqueeTool
  if (e.nativeEvent.shiftKey) return;
  if (e.button !== 0 || !e.nativeEvent.isPrimary || getCarried() || draw.drawing || draw.placing !== null) return;
  const el = e.nativeEvent.target as HTMLElement;
  // Where it was caught stays under the pointer
  const level = e.point.y;
  const from = onLevel(e.nativeEvent, el, e.camera, level);
  if (!from) return;
  e.stopPropagation();
  const { camera, pointerId } = e;
  const { clientX, clientY } = e.nativeEvent;
  const together = members.length > 1;
  const skip = together ? (id: string) => members.some((o) => o.id === id) : (id: string) => id === obj.id;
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
      if (!together) onSelect(obj.id);
      setDragged(obj.id);
      holdStep(true);
    }
    const at = onLevel(ev, el, camera, level);
    if (!at) return;
    const spot = (together ? groupSpot : spotFor)(obj, obj.x + at[0] - from[0], obj.z + at[1] - from[1], ev.altKey, skip);
    if (spot.x === last.x && spot.z === last.z) return;
    last = spot;
    if (together) editGroup(movedBy(members, spot.x - obj.x, spot.z - obj.z));
    else onMove(obj.id, spot);
  };
  const release = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    window.removeEventListener('pointerdown', second, true);
    if (moving) swallowClick(el);
    setDragged(null);
    holdStep(false);
    onDragging(false);
  };
  const stop = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) release();
  };
  const second = (ev: PointerEvent) => {
    if (ev.pointerId === pointerId) return;
    if (moving && together) editGroup(movedBy(members, 0, 0));
    else if (moving) onMove(obj.id, { x: obj.x, z: obj.z, rotationY: obj.rotationY });
    release();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  window.addEventListener('pointerdown', second, true);
}

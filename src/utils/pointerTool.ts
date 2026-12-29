import * as THREE from 'three';

/** The pointer moved further than this: the camera was turned, no point is added (px) */
export const CLICK_PX = 6;

/** After `onLevel` it holds the pointer */
export const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane();
const hit = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

/** Where the pointer meets the level plane at world height `y`; null: it looks past it */
export function onLevel(e: { clientX: number; clientY: number }, el: HTMLElement, camera: THREE.Camera, y: number): [number, number] | null {
  const r = el.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
  ray.setFromCamera(ndc, camera);
  plane.setComponents(up.x, up.y, up.z, -y);
  return ray.ray.intersectPlane(plane, hit) && hit.distanceTo(camera.position) < 400 ? [hit.x, hit.z] : null;
}

/** The click that follows a pointerup does not reach the objects of the hall */
export function swallowClick(el: HTMLElement): void {
  const stop = (e: Event) => e.stopImmediatePropagation();
  el.addEventListener('click', stop, { capture: true, once: true });
  // By touch it comes a moment later, or not at all
  window.setTimeout(() => el.removeEventListener('click', stop, true), 300);
}

export interface PointerTool {
  move: (e: PointerEvent) => void;
  leave: () => void;
  click: (e: PointerEvent) => void;
  /** true: the key was for the tool */
  key: (key: string) => boolean;
}

/** Clicks in the hall go to the tool instead of selecting objects, turning the camera still works. Returns the end of it */
export function pointerTool(el: HTMLElement, tool: PointerTool): () => void {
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

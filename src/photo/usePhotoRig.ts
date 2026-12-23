import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { getGroundY } from '../utils/geometry';
import { capturePhoto } from './capture';
import { clearPhotoInput, photo, photoInput, setPhotoOutside, setPhotoSettings } from './photoState';

/** How far from the player (or their car) the camera may get (m) */
const RANGE = 40;
const SPEED = 6;
const SLOW_SPEED = 1.5;
/** Still counts as sitting in the cabin (m from where the picture was started) */
const CABIN = 0.9;
const LABEL_ORDER = 20; // SpriteLabel and ChatBubbles

function stick(v: number): number {
  return Math.abs(v) < 0.15 ? 0 : v;
}

/**
 * The free camera. Call right after the walkthrough's own `useFrame`: it remembers the player's camera,
 * replaces it for this render and gives it back before anything else runs in the next frame.
 */
export function usePhotoRig(getCar: () => THREE.Object3D | null, isCockpit: () => boolean): void {
  const { camera, gl, scene } = useThree();
  const rig = useRef({
    applied: false, started: false, cabin: false, fov: 60, yaw: 0, pitch: 0, labelsAt: 0,
    offset: new THREE.Vector3(), startOffset: new THREE.Vector3(), anchor: new THREE.Vector3(),
    euler: new THREE.Euler(0, 0, 0, 'YXZ'), labels: new Set<THREE.Material>(),
  });

  const giveBack = () => {
    const r = rig.current;
    if (!r.applied) return;
    r.applied = false;
    camera.position.copy(photo.eye);
    camera.quaternion.copy(photo.quat);
    const persp = camera as THREE.PerspectiveCamera;
    persp.fov = r.fov;
    persp.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };

  const showLabels = () => {
    rig.current.labels.forEach((m) => (m.visible = true));
    rig.current.labels.clear();
  };

  // Negative priority: first in the frame, and R3F keeps rendering by itself
  useFrame(giveBack, -1000);

  useFrame((_, delta) => {
    const r = rig.current;
    if (!photo.active) {
      if (r.started) {
        r.started = false;
        showLabels();
      }
      return;
    }
    const dt = Math.min(delta, 0.05);
    const persp = camera as THREE.PerspectiveCamera;
    const car = getCar();
    if (car) car.getWorldPosition(r.anchor);
    else r.anchor.copy(camera.position);
    photo.eye.copy(camera.position);
    photo.quat.copy(camera.quaternion);
    r.fov = persp.fov;

    if (!r.started) {
      r.started = true;
      r.offset.copy(camera.position).sub(r.anchor);
      r.startOffset.copy(r.offset);
      r.cabin = Boolean(car) && isCockpit();
      r.euler.setFromQuaternion(camera.quaternion, 'YXZ');
      r.yaw = r.euler.y;
      r.pitch = r.euler.x;
      r.labelsAt = 0;
      setPhotoSettings({ fov: Math.round(persp.fov) });
    }

    const { keys } = photoInput;
    const slow = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const axis = (plus: string[], minus: string[]) => Number(plus.some((k) => keys.has(k))) - Number(minus.some((k) => keys.has(k)));
    let forward = axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
    let right = axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']);
    let up = axis(['KeyE', 'Space'], ['KeyQ', 'KeyC']);
    // The pad is muted while a modal is open, so its sticks are read here
    const gp = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');
    let gpSlow = false;
    if (gp) {
      forward -= stick(gp.axes[1] ?? 0);
      right += stick(gp.axes[0] ?? 0);
      up += (gp.buttons[7]?.value ?? 0) - (gp.buttons[6]?.value ?? 0);
      r.yaw -= stick(gp.axes[2] ?? 0) * 2.2 * dt;
      r.pitch -= stick(gp.axes[3] ?? 0) * 1.6 * dt;
      // L3: the bumpers already mean down and up
      gpSlow = Boolean(gp.buttons[10]?.pressed);
    }
    r.yaw -= photoInput.lookX;
    r.pitch = Math.max(-1.5, Math.min(1.5, r.pitch - photoInput.lookY));

    const step = (slow || gpSlow ? SLOW_SPEED : SPEED) * dt;
    const f = forward * step + photoInput.forward;
    const s = right * step + photoInput.right;
    const sin = Math.sin(r.yaw);
    const cos = Math.cos(r.yaw);
    r.offset.x += -sin * f + cos * s;
    r.offset.z += -cos * f - sin * s;
    r.offset.y += up * step + photoInput.up;
    photoInput.lookX = photoInput.lookY = photoInput.forward = photoInput.right = photoInput.up = 0;
    r.offset.clampLength(0, RANGE);

    camera.position.copy(r.anchor).add(r.offset);
    const floor = getGroundY(camera.position.x, camera.position.z, r.anchor.y) + 0.15;
    if (camera.position.y < floor) {
      camera.position.y = floor;
      r.offset.y = floor - r.anchor.y;
    }
    r.euler.set(r.pitch, r.yaw, THREE.MathUtils.degToRad(photo.settings.roll), 'YXZ');
    camera.quaternion.setFromEuler(r.euler);
    persp.fov = photo.settings.fov;
    persp.updateProjectionMatrix();
    camera.updateMatrixWorld();
    r.applied = true;
    // Further than this, the camera is out of the player's head
    photo.away = r.offset.distanceTo(r.startOffset) > 0.6;
    setPhotoOutside(Boolean(car) && !(r.cabin && r.offset.distanceTo(r.startOffset) < CABIN));

    // Name badges and signs: looked for now and then, new ones may turn up
    if (photo.settings.labels) showLabels();
    else if (performance.now() >= r.labelsAt) {
      r.labelsAt = performance.now() + 500;
      scene.traverse((o) => {
        const sprite = o as THREE.Sprite;
        if (!sprite.isSprite || sprite.renderOrder < LABEL_ORDER) return;
        sprite.material.visible = false;
        r.labels.add(sprite.material);
      });
    }
    if (photo.settings.labels) r.labelsAt = 0;

    if (photo.captureRequested) {
      photo.captureRequested = false;
      capturePhoto(gl, scene, camera, photo.settings);
    }
  });

  useEffect(() => () => {
    giveBack();
    showLabels();
    clearPhotoInput();
  }, []);
}

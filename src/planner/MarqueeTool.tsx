import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import type { SceneObject } from '../types';
import { getDraw } from '../installations/draw';
import { getGroundY } from '../utils/geometry';
import { CLICK_PX, swallowClick } from '../utils/pointerTool';
import { setPlanCamera } from './align';
import { getCarried } from './carry';
import { getMeasure } from './measure';
import { getGroup, isGizmoBusy, setGroup } from './group';

const at = new THREE.Vector3();

/** Shift and a drag draw a frame: what has its middle inside is selected */
export const MarqueeTool: React.FC<{
  objects: readonly SceneObject[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onDraggingChange: (dragging: boolean) => void;
}> = (props) => {
  const { gl, camera } = useThree();
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    setPlanCamera(camera);
    return () => setPlanCamera(null);
  }, [camera]);

  useEffect(() => {
    const el = gl.domElement;
    let end: (() => void) | null = null;
    const onDown = (e: PointerEvent) => {
      const draw = getDraw();
      if (e.button !== 0 || !e.shiftKey || !e.isPrimary || e.target !== el || end || getCarried() || draw.drawing || draw.placing !== null || getMeasure().on) return;
      const { objects, selectedId, onDraggingChange } = live.current;
      // The points of a route have their own handles
      if (objects.some((o) => o.id === selectedId && o.run)) return;
      const { pointerId, clientX: x0, clientY: y0 } = e;
      let frame: HTMLDivElement | null = null;
      onDraggingChange(true);
      const box = (ev: PointerEvent) => ({
        left: Math.min(x0, ev.clientX), right: Math.max(x0, ev.clientX), top: Math.min(y0, ev.clientY), bottom: Math.max(y0, ev.clientY),
      });
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (!frame) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) <= CLICK_PX) return;
          if (isGizmoBusy()) return end?.();
          frame = document.createElement('div');
          frame.className = 'planner-frame';
          document.body.append(frame);
        }
        const b = box(ev);
        Object.assign(frame.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.right - b.left}px`, height: `${b.bottom - b.top}px` });
      };
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const drawn = frame !== null;
        end?.();
        if (!drawn) return;
        swallowClick(el);
        const b = box(ev);
        const r = el.getBoundingClientRect();
        const now = live.current;
        const inside = now.objects.filter((o) => {
          if (o.kind === 'rent' || o.locked) return false;
          at.set(o.x, getGroundY(o.x, o.z), o.z).project(camera);
          const x = r.left + ((at.x + 1) / 2) * r.width;
          const y = r.top + ((1 - at.y) / 2) * r.height;
          return at.z < 1 && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
        }).map((o) => o.id);
        const before = getGroup().length ? getGroup() : now.selectedId ? [now.selectedId] : [];
        const all = [...new Set([...before, ...inside])];
        now.onSelect(all.length === 1 ? all[0] : null);
        setGroup(all);
      };
      end = () => {
        end = null;
        frame?.remove();
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        if (!isGizmoBusy()) live.current.onDraggingChange(false);
      };
      const cancel = () => end?.();
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
    };
    el.addEventListener('pointerdown', onDown, true);
    return () => {
      end?.();
      el.removeEventListener('pointerdown', onDown, true);
    };
  }, [gl, camera]);
  return null;
};

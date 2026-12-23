import React, { useEffect, useRef, useSyncExternalStore, type MutableRefObject, type RefObject } from 'react';
import { AREAS, areaAt } from './areas';
import { foundCount, isFound, subscribeProgress } from './progress';
import './discovery.css';

/** Counter of the big map and the name of the area under the pointer (a tap on touch) */
export const FogPanel: React.FC<{
  canvas: RefObject<HTMLCanvasElement>;
  view: MutableRefObject<{ e: number; s: number; zoom: number }>;
}> = ({ canvas, view }) => {
  const count = useSyncExternalStore(subscribeProgress, foundCount);
  const name = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const show = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const { e: east, s, zoom } = view.current;
      const a = areaAt(s + (e.clientY - r.top - r.height / 2) / zoom, -east - (e.clientX - r.left - r.width / 2) / zoom);
      if (name.current) name.current.textContent = a ? (isFound(a.id) ? a.name : '???') : '';
    };
    el.addEventListener('pointermove', show);
    el.addEventListener('pointerdown', show);
    return () => {
      el.removeEventListener('pointermove', show);
      el.removeEventListener('pointerdown', show);
    };
  }, []);

  return (
    <div className="discovery-panel">
      <strong>Odkryte {count}/{AREAS.length}</strong>
      <span ref={name} />
    </div>
  );
};

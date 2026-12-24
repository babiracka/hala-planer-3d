import { useEffect, useRef, type RefObject } from 'react';
import type { Side } from './pool';

export interface MatchProps {
  /** Who begins; 0 = this player */
  first: Side;
  touch: boolean;
  /** Called once */
  onEnd: (won: boolean) => void;
}

/** A canvas `w` × `h` units large, however many pixels that is, drawn every frame. `dt` in seconds */
export function useCanvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, dt: number) => void): RefObject<HTMLCanvasElement> {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(draw);
  live.current = draw;
  useEffect(() => {
    let before = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const canvas = ref.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const width = Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio || 1));
      if (width < 1) return;
      const height = Math.round((width * h) / w);
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      const k = width / w;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.clearRect(0, 0, w, h);
      live.current(ctx, Math.max(0, Math.min(0.05, (now - before) / 1000)));
      before = now;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [w, h]);
  return ref;
}

/** Arrows aim, faster the longer they are held; Enter or Space plays, unless a button has the focus and takes it itself */
export function useAimKeys(aim: (dx: number, dy: number, pace: number) => void, play: () => void): void {
  const live = useRef({ aim, play });
  live.current = { aim, play };
  useEffect(() => {
    let [last, run] = [0, 0];
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
      if (step) {
        const now = performance.now();
        run = now - last < 220 ? run + 1 : 0;
        last = now;
        live.current.aim(step[0], step[1], Math.min(12, 1 + run * 0.5));
      } else if ((e.code === 'Enter' || e.code === 'Space') && !(e.isTrusted && document.activeElement instanceof HTMLButtonElement)) {
        if (!e.repeat) live.current.play();
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}

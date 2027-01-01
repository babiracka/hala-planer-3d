import { useEffect } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';

/**
 * DEV-only render benchmark: `await window.__renderBench(40)` renders the current
 * scene N times back-to-back and returns median GPU ms (EXT_disjoint_timer_query_webgl2)
 * and CPU ms per frame. Pass `withShadows = true` to also redraw the shadow map every
 * frame (the cost while driving). Works even when the tab is throttled in the background,
 * because it does not depend on requestAnimationFrame.
 */
export const DevRenderProbe: React.FC = () => {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__r3f = { gl, scene, camera };
    // Runs are serialized: an overlapping call would reset GPU_DISJOINT_EXT under a pending run
    let queue: Promise<unknown> = Promise.resolve();
    const runBench = async (n: number, withShadows: boolean) => {
      const ctx = gl.getContext() as WebGL2RenderingContext;
      const ext = ctx.getExtension('EXT_disjoint_timer_query_webgl2');
      const gpu: number[] = [];
      const cpu: number[] = [];
      const queries: WebGLQuery[] = [];
      // Into a texture as in the game: straight to the screen the materials need other programs
      const target = new THREE.WebGLRenderTarget(ctx.drawingBufferWidth, ctx.drawingBufferHeight, { type: THREE.HalfFloatType, samples: 4 });
      const before = gl.getRenderTarget();
      gl.setRenderTarget(target);
      // GPU_DISJOINT_EXT reports discontinuities since the last read: read once to set the boundary
      if (ext) ctx.getParameter(ext.GPU_DISJOINT_EXT);
      for (let i = 0; i < n; i++) {
        const q = ext ? ctx.createQuery() : null;
        if (ext && q) ctx.beginQuery(ext.TIME_ELAPSED_EXT, q);
        const t0 = performance.now();
        if (withShadows) gl.shadowMap.needsUpdate = true;
        gl.render(scene, camera);
        cpu.push(performance.now() - t0);
        if (ext && q) {
          ctx.endQuery(ext.TIME_ELAPSED_EXT);
          queries.push(q);
        }
      }
      gl.setRenderTarget(before);
      target.dispose();
      ctx.finish();
      // Wait until the last query resolves (up to 2 s; a throttled background tab can be slow)
      const last = queries[queries.length - 1];
      // Real elapsed time, not summed timer delays: throttled timers can fire seconds late
      const deadline = performance.now() + 2000;
      while (last && !ctx.getQueryParameter(last, ctx.QUERY_RESULT_AVAILABLE) && performance.now() < deadline) {
        await new Promise((r) => setTimeout(r, 50));
      }
      // A GPU clock discontinuity (power state change, context switch) invalidates every pending query
      const disjoint = ext ? Boolean(ctx.getParameter(ext.GPU_DISJOINT_EXT)) : false;
      for (const q of queries) {
        if (!disjoint && ctx.getQueryParameter(q, ctx.QUERY_RESULT_AVAILABLE)) {
          gpu.push(ctx.getQueryParameter(q, ctx.QUERY_RESULT) / 1e6);
        }
        ctx.deleteQuery(q);
      }
      const med = (a: number[]) => {
        if (!a.length) return null;
        const s = [...a].sort((x, y) => x - y);
        return +s[Math.floor(s.length / 2)].toFixed(2);
      };
      const size = `${ctx.drawingBufferWidth}x${ctx.drawingBufferHeight}`;
      return { gpuMs: med(gpu), cpuMs: med(cpu), samples: gpu.length, disjoint, size };
    };
    w.__renderBench = (n = 40, withShadows = false) => {
      const run = queue.then(() => runBench(n, withShadows));
      queue = run.catch(() => undefined);
      return run;
    };
    return () => {
      delete w.__renderBench;
      delete w.__r3f;
    };
  }, [gl, scene, camera]);

  return null;
};

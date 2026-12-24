/** The dark veil of the big map over everything not discovered yet */
import type { MapPoint } from '../utils/mapLayers';
import { mapE, mapS } from '../utils/mapRaster';
import { AREAS, type DiscoveryArea } from './areas';
import { isFound, isFresh, markRevealed, progressVersion } from './progress';

const VEIL = '#151a22';
const BORDER = 'rgba(148, 163, 184, 0.28)';
const FADE_MS = 1400;
/** Clear strip along the roads between the regions: metres, and pixels at least when zoomed out */
const ROUTE_WIDTH = 800;
const ROUTE_MIN_PX = 7;

let layer: HTMLCanvasElement | null = null;
let painted = '';
const fading = new Map<string, number>();
const paths = new Map<DiscoveryArea, Path2D[]>();
let routes: Path2D | null = null;

/** Roads that lie in no area, so nothing could ever lift the veil from them. Areas they run into still cover them */
export function setClearRoutes(lines: ReadonlyArray<readonly MapPoint[]>): void {
  routes = new Path2D();
  for (const pts of lines) pts.forEach(([x, z], i) => routes![i ? 'lineTo' : 'moveTo'](mapE(z), mapS(x)));
  painted = '';
}

function pathsOf(a: DiscoveryArea): Path2D[] {
  let out = paths.get(a);
  if (!out) {
    out = a.parts.map((part) => {
      const path = new Path2D();
      for (const r of part) {
        for (let i = 0; i < r.length; i += 2) path[i ? 'lineTo' : 'moveTo'](mapE(r[i + 1]), mapS(r[i]));
        path.closePath();
      }
      return path;
    });
    paths.set(a, out);
  }
  return out;
}

/** `v` = centre in picture metres and CSS pixels per metre. Draws over the ground, under all markers */
export function drawFog(target: CanvasRenderingContext2D, v: { e: number; s: number; zoom: number }, dpr: number): void {
  const { width, height } = target.canvas;
  layer ??= document.createElement('canvas');
  const k = v.zoom * dpr;

  const now = performance.now();
  for (const a of AREAS) if (isFresh(a.id) && !fading.has(a.id)) fading.set(a.id, now);
  for (const [id, start] of fading) {
    if (now - start < FADE_MS) continue;
    fading.delete(id);
    markRevealed(id);
  }

  // Repainted only when the view or the progress changes
  const key = `${v.e},${v.s},${k},${width},${height},${progressVersion()},${fading.size ? now : ''}`;
  if (key !== painted) {
    painted = key;
    if (layer.width !== width || layer.height !== height) {
      layer.width = width;
      layer.height = height;
    }
    const ctx = layer.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = VEIL;
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(k, 0, 0, k, width / 2 - v.e * k, height / 2 - v.s * k);
    ctx.lineJoin = 'round';
    if (routes) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = Math.max(ROUTE_WIDTH, (ROUTE_MIN_PX * dpr) / k);
      ctx.stroke(routes);
    }
    for (const a of AREAS) {
      const open = isFound(a.id);
      const start = fading.get(a.id);
      const lifted = open ? (start === undefined ? 1 : (now - start) / FADE_MS) : 0;
      for (const path of pathsOf(a)) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        if (lifted < 1) {
          ctx.fillStyle = VEIL;
          ctx.fill(path, 'evenodd');
          ctx.strokeStyle = BORDER;
          ctx.lineWidth = dpr / k;
          ctx.stroke(path);
        }
        if (lifted > 0) {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.globalAlpha = lifted;
          ctx.fillStyle = ctx.strokeStyle = '#000';
          ctx.fill(path, 'evenodd');
          // No hairline left between two open neighbours
          ctx.lineWidth = (1.5 * dpr) / k;
          ctx.stroke(path);
        }
      }
    }
  }

  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.drawImage(layer, 0, 0);
  target.restore();
}

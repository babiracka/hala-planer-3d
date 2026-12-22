import * as THREE from 'three';
import type { ObjectKind } from '../types';
import { BODY_KIT_MOUNTS } from './bodyKit';
import type { BodyScan } from './bodyScan';
import { BANNER_COLORS, BANNERS, CarStyleFields, OWN_TEXT, styleSupported } from './carStyle';

/**
 * Stickers on car windows: small grids laid on the glass (found with BodyScan) and small shared canvas
 * textures. Car space: +Z front, +X left. Text always reads from outside.
 */

export interface DecalPatch {
  slot: 'banner' | 'left' | 'right' | 'rear';
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
}

type Point = [number, number, number];
/** Surface point under a sticker at (across, height), or null next to the glass */
type Surface = (a: number, y: number) => Point | null;

/** Above the glass; more would show as a gap at a flat angle */
const LIFT = 0.004;

/** Grid of points on the glass, rows bottom to top, columns left to right as seen from outside */
function patch(slot: DecalPatch['slot'], cols: number, rows: number, at: (u: number, v: number) => Point | null): DecalPatch | null {
  const pts: Array<Point | null> = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) pts.push(at(c / cols, r / rows));
  const w = cols + 1;
  // A wiper or a seal in front of the glass: bridge it from the same row
  const full: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    const c = i % w;
    let [l, r] = [c, c];
    while (l >= 0 && !pts[i - c + l]) l--;
    while (r < w && !pts[i - c + r]) r++;
    const [a, b] = [l >= 0 ? pts[i - c + l] : null, r < w ? pts[i - c + r] : null];
    if (!a && !b) return null;
    const f = l === r ? 0 : (c - l) / (r - l);
    const [p, q] = [a ?? b!, b ?? a!];
    full.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f]);
  }
  const n = full.length;
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const index: number[] = [];
  const [e, f] = [new THREE.Vector3(), new THREE.Vector3()];
  const clamp = (v: number, hi: number) => Math.max(0, Math.min(hi, v));
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const i = r * w + c;
      const p = full[i];
      const [x0, x1] = [full[r * w + clamp(c - 1, cols)], full[r * w + clamp(c + 1, cols)]];
      const [y0, y1] = [full[clamp(r - 1, rows) * w + c], full[clamp(r + 1, rows) * w + c]];
      e.set(x1[0] - x0[0], x1[1] - x0[1], x1[2] - x0[2]);
      f.set(y1[0] - y0[0], y1[1] - y0[1], y1[2] - y0[2]);
      e.cross(f).normalize();
      normal.set([e.x, e.y, e.z], i * 3);
      position.set([p[0] + e.x * LIFT, p[1] + e.y * LIFT, p[2] + e.z * LIFT], i * 3);
      uv.set([c / cols, r / rows], i * 2);
      if (c < cols && r < rows) index.push(i, i + 1, i + w, i + w, i + 1, i + w + 1);
    }
  }
  return { slot, position, normal, uv, index: new Uint32Array(index) };
}

/** Surfaces of the three glass directions. Without glass in the model (Trabant) the mount says where it is painted */
function surfaces(scan: BodyScan, kind: ObjectKind): { front: Surface; side: Surface; rear: Surface } {
  const painted = BODY_KIT_MOUNTS[kind]?.paintedGlass;
  const inside = (box: readonly number[] | undefined, a: number, y: number) =>
    Boolean(box && a >= box[0] && a <= box[1] && y >= box[2] && y <= box[3]);
  return {
    front: (x, y) => {
      const hit = scan.cast(y, Math.abs(x), 3.4, 0, -1, 5);
      return hit && (painted ? inside(painted.front, Math.abs(x), y) : hit.window) ? [x, y, 3.4 - hit.t] : null;
    },
    side: (z, y) => {
      const hit = scan.cast(y, 1.4, z, -1, 0, 1.1);
      return hit && (painted ? inside(painted.side, z, y) : hit.window) ? [1.4 - hit.t, y, z] : null;
    },
    rear: (x, y) => {
      const hit = scan.cast(y, Math.abs(x), -3.4, 0, 1, 5);
      return hit && !painted && hit.window ? [x, y, -3.4 + hit.t] : null;
    },
  };
}

/** Strip along the top edge of the windscreen */
function bannerPatch(front: Surface, height: number): DecalPatch | null {
  // Top of the glass on the centre line (a mirror foot or a seal may hide the very middle)
  const topAt = (x: number, from: number, to: number): number | null => {
    for (let y = from; y > to; y -= 0.005) if (front(x, y)) return y;
    return null;
  };
  const top = topAt(0, height * 0.99, height * 0.6) ?? topAt(0.08, height * 0.99, height * 0.6);
  if (top === null) return null;
  const upper = front(0.08, top - 0.02);
  const lower = front(0.08, top - 0.1);
  if (!upper || !lower) return null;
  // 14 cm measured along the sloping glass
  const drop = (0.14 * 0.08) / Math.hypot(0.08, upper[2] - lower[2]);
  // The edge as a clean arc (a + b x^2) just inside the glass: scanned heights come in small steps,
  // which a flat windscreen would stretch into teeth
  const edge: Array<[number, number]> = [];
  for (let x = 0; x < 0.85; x += 0.02) {
    const y = topAt(x, top + 0.01, top - 0.12);
    if (y === null) break;
    edge.push([x * x, y]);
  }
  // Rounded corners of the glass do not count
  const straight = edge.slice(0, Math.max(4, Math.ceil(edge.length * 0.85)));
  const mean = (k: 0 | 1) => straight.reduce((sum, p) => sum + p[k], 0) / straight.length;
  const [mq, my] = [mean(0), mean(1)];
  const slope = Math.min(0, straight.reduce((sum, [q, y]) => sum + (q - mq) * (y - my), 0) / Math.max(1e-9, straight.reduce((sum, [q]) => sum + (q - mq) ** 2, 0)));
  const start = Math.min(...straight.map(([q, y]) => y - slope * q)) - 0.004;
  const topLine = (x: number) => start + slope * x * x;
  let half = 0;
  while (half < 0.85 && front(half + 0.01, topLine(half + 0.01)) && front(half + 0.01, topLine(half + 0.01) - drop)) half += 0.01;
  half -= 0.01;
  if (half < 0.3) return null;
  return patch('banner', 36, 5, (u, v) => {
    const x = (u * 2 - 1) * half;
    return front(x, topLine(x) - drop * (1 - v));
  });
}

/** Lowest free spot for a w x h sticker on a window; null when the glass is too small */
function findSpot(
  surface: Surface,
  range: readonly [number, number],
  heights: readonly [number, number],
  w: number,
  h: number,
  cost: (a: number, y: number) => number
): { a: number; y: number; k: number } | null {
  for (const k of [1, 0.85, 0.7, 0.55]) {
    let best: { a: number; y: number; k: number } | null = null;
    let least = Infinity;
    for (let a = range[0]; a <= range[1] + 1e-6; a += 0.04) {
      for (let y = heights[0]; y <= heights[1]; y += 0.02) {
        const c = cost(a, y);
        if (c >= least) continue;
        const margin = 0.015;
        const dx = (w * k) / 2 + margin;
        const dy = (h * k) / 2 + margin;
        let free = true;
        for (const fx of [-1, -0.5, 0, 0.5, 1]) {
          for (const fy of [-1, 0, 1]) if (free && !surface(a + fx * dx, y + fy * dy)) free = false;
        }
        if (!free) continue;
        least = c;
        best = { a, y, k };
      }
    }
    if (best) return best;
  }
  return null;
}

const SIDE = { w: 0.4, h: 0.15 };
const REAR = { w: 0.64, h: 0.16 };

export function buildDecals(kind: ObjectKind, scan: BodyScan, height: number, t: CarStyleFields): DecalPatch[] {
  const s = surfaces(scan, kind);
  const out: Array<DecalPatch | null> = [];
  if (t.banner > 0 && (t.banner !== OWN_TEXT || t.bannerText)) out.push(bannerPatch(s.front, height));
  if (t.sideDecal > 0) {
    const spot = findSpot(s.side, [-1.6, 0.8], [height * 0.55, height * 0.92], SIDE.w, SIDE.h, (z, y) => y * 1.5 + z);
    if (spot) {
      const at = (sign: 1 | -1) => (u: number, v: number): Point | null => {
        const z = spot.a - sign * (u - 0.5) * SIDE.w * spot.k;
        const p = s.side(z, spot.y + (v - 0.5) * SIDE.h * spot.k);
        return p && [p[0] * sign, p[1], p[2]];
      };
      out.push(patch('left', 10, 4, at(1)), patch('right', 10, 4, at(-1)));
    }
  }
  if (t.rearDecal > 0 && styleSupported(kind, 'rearDecal')) {
    const spot = findSpot(s.rear, [0, 0], [height * 0.5, height * 0.95], REAR.w, REAR.h, (_, y) => y);
    if (spot) out.push(patch('rear', 16, 4, (u, v) => s.rear((0.5 - u) * REAR.w * spot.k, spot.y + (v - 0.5) * REAR.h * spot.k)));
  }
  return out.filter((p): p is DecalPatch => p !== null);
}

// ---------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------

const FONT = 'Impact, "Arial Narrow Bold", "Arial Black", sans-serif';

type Ctx = CanvasRenderingContext2D;

/** Text squeezed into a box, centred */
function fitText(ctx: Ctx, text: string, x: number, y: number, w: number, h: number, style = '', spacing = 0): void {
  ctx.font = `${style} ${Math.round(h)}px ${FONT}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  const m = ctx.measureText(text);
  const k = Math.min(1, w / Math.max(m.width, 1));
  ctx.save();
  ctx.translate(x, y);
  // Long texts get narrower first, only then smaller
  ctx.scale(k, Math.max(k, Math.min(1, k * 1.35)));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  ctx.restore();
}

function drawBanner(ctx: Ctx, W: number, H: number, text: string, color: number): void {
  const c = BANNER_COLORS[color] ?? BANNER_COLORS[0];
  if (c.back) {
    ctx.fillStyle = c.back;
    ctx.fillRect(0, 0, W, H);
  } else {
    // Transparent texels in the ink colour, so the letters get no dark rim
    ctx.fillStyle = c.ink;
    ctx.globalAlpha = 0.004;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = c.ink;
  fitText(ctx, text, W / 2, H * 0.53, W * 0.86, H * 0.74, 'italic', 6);
}

const SIDE_DRAW: Record<number, (ctx: Ctx, W: number, H: number) => void> = {
  1: (ctx, W, H) => {
    // Invented companies only
    const plate = (x: number, y: number, w: number, h: number, back: string, ink: string, text: string) => {
      ctx.fillStyle = back;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = ink;
      fitText(ctx, text, x + w / 2, y + h / 2, w * 0.88, h * 0.72, 'italic');
    };
    const [g, h] = [6, (H - 12) / 3];
    plate(0, 0, W * 0.62, h, '#ffffff', '#c8141d', 'GUMOLEP');
    plate(W * 0.62 + g, 0, W * 0.38 - g, h, '#ffd21a', '#0b0d10', 'SZPERKOL');
    plate(0, h + g, W * 0.4, h, '#0b0d10', '#7dff4a', 'DYMEX');
    plate(W * 0.4 + g, h + g, W * 0.6 - g, h, '#1557d6', '#ffffff', 'BOKSERWIS');
    plate(0, (h + g) * 2, W, h, '#ffffff', '#0b0d10', 'LAWETY U BOGDANA 24H');
  },
  2: (ctx, W, H) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(W * 0.2, 2, W * 0.6, H - 4, 22);
    ctx.fill();
    ctx.fillStyle = '#c8141d';
    ctx.fillRect(W * 0.2, H * 0.78, W * 0.6, H * 0.1);
    ctx.fillStyle = '#0b0d10';
    fitText(ctx, '13', W / 2, H * 0.41, W * 0.5, H * 0.72);
  },
  3: (ctx, W, H) => {
    // Checkers that break up towards the front end of the sticker
    const s = H / 5;
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x * s < W; x++) {
        const f = (x * s) / W;
        const k = Math.max(0, Math.min(1, 1.45 - f * 1.5));
        ctx.fillStyle = (x + y) % 2 ? '#0b0d10' : '#ffffff';
        const d = (s * (1 - k)) / 2;
        ctx.fillRect(x * s + d, y * s + d, s * k, s * k);
      }
    }
  },
};

const REAR_DRAW: Record<number, (ctx: Ctx, W: number, H: number) => void> = {
  1: (ctx, W, H) => {
    ctx.fillStyle = '#ffd21a';
    ctx.beginPath();
    ctx.roundRect(2, 2, W - 4, H - 4, 26);
    ctx.fill();
    ctx.fillStyle = '#0b0d10';
    fitText(ctx, 'NIE TRĄB, KONTRUJĘ', W / 2, H * 0.51, W * 0.9, H * 0.62);
  },
  2: (ctx, W, H) => {
    ctx.fillStyle = '#ffffff';
    fitText(ctx, 'ŚCIANY', W * 0.24, H * 0.26, W * 0.4, H * 0.36);
    fitText(ctx, 'JA', W * 0.76, H * 0.26, W * 0.4, H * 0.36);
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffffff';
    // Five hits as a tally
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(W * (0.15 + i * 0.05), H * 0.55);
      ctx.lineTo(W * (0.145 + i * 0.05), H * 0.93);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(W * 0.115, H * 0.86);
    ctx.lineTo(W * 0.34, H * 0.62);
    ctx.stroke();
    fitText(ctx, '0', W * 0.76, H * 0.75, W * 0.3, H * 0.42);
    ctx.fillRect(W * 0.497, H * 0.1, 5, H * 0.82);
  },
  3: (ctx, W, H) => {
    ctx.fillStyle = '#ffffff';
    fitText(ctx, 'MOJE DRUGIE AUTO', W / 2, H * 0.28, W * 0.92, H * 0.4, 'italic');
    ctx.fillStyle = '#ff5a4d';
    fitText(ctx, 'TEŻ NIE SKRĘCA', W / 2, H * 0.74, W * 0.92, H * 0.4, 'italic');
  },
};

interface Entry {
  material: THREE.MeshStandardMaterial;
  users: number;
}
const cache = new Map<string, Entry>();

/** Key of the picture a patch shows (own texts included), for getDecalMaterial / releaseDecalMaterial */
export function decalKey(slot: DecalPatch['slot'], t: CarStyleFields): string {
  if (slot === 'rear') return `rear|${t.rearDecal}`;
  if (slot !== 'banner') return `side|${t.sideDecal}`;
  return `banner|${t.bannerColor}|${t.banner === OWN_TEXT ? t.bannerText : BANNERS[t.banner].label.toLocaleUpperCase('pl-PL')}`;
}

/** Material with the sticker's texture, shared by all cars that show the same one. Release it when done. */
export function acquireDecalMaterial(key: string, env: THREE.Texture | null): THREE.MeshStandardMaterial {
  let e = cache.get(key);
  if (!e) {
    const [type, a, text] = key.split('|');
    const canvas = document.createElement('canvas');
    canvas.width = type === 'banner' ? 1024 : 512;
    canvas.height = type === 'side' ? 192 : 128;
    const ctx = canvas.getContext('2d')!;
    if (type === 'banner') drawBanner(ctx, canvas.width, canvas.height, text, Number(a));
    else (type === 'side' ? SIDE_DRAW : REAR_DRAW)[Number(a)]?.(ctx, canvas.width, canvas.height);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const material = new THREE.MeshStandardMaterial({
      name: 'window-decal',
      map,
      transparent: true,
      depthWrite: false,
      roughness: 0.5,
      metalness: 0,
      envMap: env,
      envMapIntensity: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    e = { material, users: 0 };
    cache.set(key, e);
  }
  e.users++;
  return e.material;
}

export function releaseDecalMaterial(key: string): void {
  const e = cache.get(key);
  if (!e || --e.users > 0) return;
  e.material.map?.dispose();
  e.material.dispose();
  cache.delete(key);
}

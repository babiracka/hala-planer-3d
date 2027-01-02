/**
 * The map's ground picture: north-up tiles, each drawn once from the registered layers and then only copied.
 * Picture axes: right = East (-Z), down = South (+X), a true view from above.
 */
import {
  queryMapFeatures,
  queryMapPictures,
  queryMapTrees,
  rectsOverlap,
  subscribeMapLayers,
  type MapAreaKind,
  type MapLineKind,
  type MapPoint,
  type MapRect,
} from './mapLayers';

/** World -> picture (metres from the origin) */
export const mapE = (z: number): number => -z;
export const mapS = (x: number): number => x;

export const MAP_COLORS = {
  land: '#7f8a80',
  building: '#5d6877',
  home: '#c08c5c',
  special: '#7f93b8',
} as const;

export const MAP_AREA_COLORS: Record<MapAreaKind, string> = {
  urban: '#7b8078',
  field: '#8d8b76',
  yard: '#8b8f98',
  grass: '#66836c',
  scrub: '#587560',
  wood: '#49644f',
  dirt: '#94877a',
  water: '#5c7298',
  paved: '#9a9ea8',
  runway: '#989b9f',
  gravel: '#b5a88c',
};

export const MAP_LINE_COLORS: Record<MapLineKind, string> = {
  wall: '#6b7079',
  path: '#a59fa6',
  dirt: '#a3978a',
  rail: '#5b5f68',
  street: '#bcc0c9',
  road: '#c9ccd4',
  track: '#ece7dc',
};

/** Thinnest a line may get (px), so that roads stay readable when zoomed out */
const MIN_LINE_PX: Record<MapLineKind, number> = { wall: 0.6, path: 0.7, dirt: 0.8, rail: 0.8, street: 1, road: 2, track: 1.8 };

const TILE = 256;
const BASE_MPP = 0.25;
const MIN_LEVEL = -1;
const MAX_LEVEL = 10;
/** Most crowns painted on one tile; a park tile at the closest level holds a few hundred */
const MAX_TREES = 2600;
/** The same 0..1 for the same spot: size and shade of its crown */
const treeHash = (x: number, z: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

interface Tile extends MapRect {
  canvas: HTMLCanvasElement;
  stale: boolean;
  used: number;
}
const tiles = new Map<string, Tile>();
let tick = 0;

subscribeMapLayers((changed) => {
  for (const t of tiles.values()) if (rectsOverlap(t, changed)) t.stale = true;
});

function trace(ctx: CanvasRenderingContext2D, pts: readonly MapPoint[], closed: boolean): void {
  ctx.beginPath();
  pts.forEach(([x, z], i) => (i ? ctx.lineTo(mapE(z), mapS(x)) : ctx.moveTo(mapE(z), mapS(x))));
  if (closed) ctx.closePath();
}

/** From this scale on (m per pixel) the ready pictures lie under the features */
const PICTURE_MPP = 4;
/** How much of the detail is left at a scale: all of it up to 4 m per pixel, a bit less with every step, none at 128 */
const detailLeft = (mpp: number): number => Math.max(0, Math.min(1, 1 - Math.log2(mpp / 4) / 5));
/** From this scale on a level passes smoothly into the coarser one */
const BLEND_MPP = 2;

function paint(tile: Tile, mpp: number): void {
  const ctx = tile.canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = MAP_COLORS.land;
  ctx.fillRect(0, 0, TILE, TILE);
  ctx.setTransform(1 / mpp, 0, 0, 1 / mpp, -mapE(tile.z1) / mpp, -mapS(tile.x0) / mpp);
  const left = mpp >= PICTURE_MPP ? detailLeft(mpp) : 0;
  if (left > 0) {
    ctx.globalAlpha = left;
    ctx.imageSmoothingQuality = 'high';
    for (const p of queryMapPictures(tile, mpp)) ctx.drawImage(p.image, mapE(p.z1), mapS(p.x0), p.z1 - p.z0, p.x1 - p.x0);
    ctx.globalAlpha = 1;
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Lines keep a minimum width in pixels, so look a little past the edge
  const pad = 4 * mpp;
  const { areas, lines, buildings } = queryMapFeatures(
    { x0: tile.x0 - pad, x1: tile.x1 + pad, z0: tile.z0 - pad, z1: tile.z1 + pad },
    mpp
  );
  for (const a of areas) {
    trace(ctx, a.pts, true);
    ctx.fillStyle = a.color ?? MAP_AREA_COLORS[a.kind];
    ctx.fill();
    if (a.kind === 'water') {
      ctx.strokeStyle = 'rgba(36, 54, 92, 0.55)';
      ctx.lineWidth = Math.max(1.2 * mpp, 0.1);
      ctx.stroke();
    }
  }
  // Single trees: only where they are a few pixels wide, never at the scale of a district
  if (mpp <= 1.6) {
    const list = queryMapTrees({ x0: tile.x0 - pad, x1: tile.x1 + pad, z0: tile.z0 - pad, z1: tile.z1 + pad }, mpp);
    const greens = ['#36533a', '#3f5e3e', '#496b44', '#2f4a35'];
    ctx.globalAlpha = 0.8;
    const limit = Math.min(list.length, MAX_TREES);
    for (let i = 0; i < limit; i++) {
      const [x, z] = list[i];
      const h = treeHash(x, z);
      ctx.beginPath();
      ctx.arc(mapE(z), mapS(x), 2.2 + h * 1.3, 0, Math.PI * 2);
      ctx.fillStyle = greens[(h * 41) & 3];
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // All edges first, then all surfaces: junctions stay open
  for (const l of lines) {
    if (l.kind !== 'road' && l.kind !== 'track' && l.kind !== 'street') continue;
    trace(ctx, l.pts, Boolean(l.closed));
    ctx.strokeStyle = 'rgba(52, 58, 70, 0.4)';
    ctx.lineWidth = Math.max(l.width, MIN_LINE_PX[l.kind] * mpp) + 1.6 * mpp;
    ctx.stroke();
  }
  for (const l of lines) {
    trace(ctx, l.pts, Boolean(l.closed));
    ctx.strokeStyle = MAP_LINE_COLORS[l.kind];
    ctx.lineWidth = Math.max(l.width, MIN_LINE_PX[l.kind] * mpp);
    ctx.stroke();
  }
  for (const b of buildings) {
    trace(ctx, b.pts, true);
    ctx.fillStyle = b.color ?? MAP_COLORS[b.style ?? 'building'];
    ctx.fill();
    if (mpp <= 2.5) {
      ctx.strokeStyle = 'rgba(30, 34, 43, 0.45)';
      ctx.lineWidth = Math.max(0.7 * mpp, 0.12);
      ctx.stroke();
    }
  }
}

function getTile(level: number, ie: number, is: number, allowBuild: boolean): Tile | undefined {
  const key = `${level}/${ie}/${is}`;
  let tile = tiles.get(key);
  if (tile && (!tile.stale || !allowBuild)) {
    tile.used = tick;
    return tile;
  }
  if (!allowBuild) return undefined;
  const mpp = BASE_MPP * 2 ** level;
  const size = TILE * mpp;
  if (!tile) {
    const canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    tile = { canvas, stale: false, used: tick, x0: is * size, x1: (is + 1) * size, z0: -(ie + 1) * size, z1: -ie * size };
    tiles.set(key, tile);
  }
  tile.stale = false;
  tile.used = tick;
  paint(tile, mpp);
  return tile;
}

export function trimMapTiles(max: number): void {
  if (tiles.size <= max) return;
  const old = [...tiles].filter(([, t]) => t.used < tick).sort((a, b) => a[1].used - b[1].used);
  for (const [key, t] of old.slice(0, tiles.size - max)) {
    t.canvas.width = t.canvas.height = 0;
    tiles.delete(key);
  }
}

/**
 * Copies the ground inside `view` with the context's current transform (user space = picture metres).
 * Paints new tiles for at most `budgetMs`; a coarser tile stands in until its turn comes.
 * Returns false when something is still missing (draw again soon).
 */
export function drawMapGround(ctx: CanvasRenderingContext2D, view: MapRect, mpp: number, budgetMs: number): boolean {
  tick++;
  const exact = Math.log2(mpp / BASE_MPP);
  const level = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.round(exact)));
  const tileMpp = BASE_MPP * 2 ** level;
  const size = TILE * tileMpp;
  const t0 = performance.now();
  let complete = true;
  // Half a pixel of overlap hides the seams between rotated tiles
  const bleed = tileMpp * 0.5;
  for (let ie = Math.floor(-view.z1 / size); ie * size < -view.z0; ie++) {
    for (let is = Math.floor(view.x0 / size); is * size < view.x1; is++) {
      const tile = getTile(level, ie, is, performance.now() - t0 < budgetMs);
      if (tile) {
        if (tile.stale) complete = false;
        ctx.drawImage(tile.canvas, ie * size - bleed, is * size - bleed, size + 2 * bleed, size + 2 * bleed);
        continue;
      }
      complete = false;
      for (let up = 1; up <= 4; up++) {
        const f = 2 ** up;
        const pe = Math.floor(ie / f);
        const ps = Math.floor(is / f);
        const parent = getTile(level + up, pe, ps, false);
        if (!parent) continue;
        const part = TILE / f;
        ctx.drawImage(parent.canvas, (ie - pe * f) * part, (is - ps * f) * part, part, part, ie * size, is * size, size, size);
        break;
      }
    }
  }
  // The coarser level shows through more and more, and is all there is by the time it takes over
  const blend = Math.min(1, (exact - level) * 2);
  if (tileMpp >= BLEND_MPP && level < MAX_LEVEL && blend > 0.02) {
    const s = size * 2;
    ctx.save();
    ctx.globalAlpha = blend;
    for (let ie = Math.floor(-view.z1 / s); ie * s < -view.z0; ie++) {
      for (let is = Math.floor(view.x0 / s); is * s < view.x1; is++) {
        const tile = getTile(level + 1, ie, is, performance.now() - t0 < budgetMs);
        if (!tile || tile.stale) complete = false;
        if (tile) ctx.drawImage(tile.canvas, ie * s, is * s, s, s);
      }
    }
    ctx.restore();
  }
  return complete;
}

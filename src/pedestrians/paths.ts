import { isOnSite } from '../city/bounds';
import { isCityBuilding, isCityWater } from '../city/cityWorld';
import { TILE_SIZE } from '../city/tileFormat';
import { ON_DECK, WALK, WALK_SIZE } from '../city/walks';
import { signals } from '../traffic/signals';
import type { Junction } from '../traffic/signalPlan';

/** The network of pavements and paths of the loaded tiles (city/walks.ts). Filled by `CityTiles` */
export interface PathNode { x: number; z: number; edges: Path[] }
export interface Path {
  a: PathNode; b: PathNode;
  ya: number; yb: number;
  len: number;
  half: number;
  /** WALK */
  kind: number;
  deck: boolean;
  /** Free of houses and water; looked up on first use */
  open: boolean | null;
  /** The lights of a crossing; undefined = not looked up yet */
  light: { junction: Junction; group: number } | null | undefined;
}

const CELL = 40;
const cellKey = (cx: number, cz: number): number => (cx + 8192) * 16384 + cz + 8192;
const nodes = new Map<number, PathNode>();
const cells = new Map<number, Set<Path>>();
const tiles = new Map<number, Path[]>();

const nodeKey = (x: number, z: number): number => (Math.round(x * 10) + 2097152) * 4194304 + Math.round(z * 10) + 2097152;
const cellOf = (p: Path): number => cellKey(Math.floor((p.a.x + p.b.x) / 2 / CELL), Math.floor((p.a.z + p.b.z) / 2 / CELL));
export const isCrossing = (p: Path): boolean => p.kind >= WALK.road;
export const otherEnd = (p: Path, n: PathNode): PathNode => (p.a === n ? p.b : p.a);

function nodeAt(x: number, z: number): PathNode {
  const k = nodeKey(x, z);
  let n = nodes.get(k);
  if (!n) nodes.set(k, (n = { x, z, edges: [] }));
  return n;
}

export function addWalks(key: number, ix: number, iz: number, w: Float32Array): void {
  dropWalks(key);
  const [ox, oz] = [(ix + 0.5) * TILE_SIZE, (iz + 0.5) * TILE_SIZE];
  const list: Path[] = [];
  for (let i = 0; i < w.length; i += WALK_SIZE) {
    const a = nodeAt(ox + w[i], oz + w[i + 1]);
    const b = nodeAt(ox + w[i + 3], oz + w[i + 4]);
    if (a === b) continue;
    const p: Path = { a, b, ya: w[i + 2], yb: w[i + 5], len: Math.hypot(b.x - a.x, b.z - a.z), half: w[i + 6], kind: w[i + 7] % ON_DECK, deck: w[i + 7] >= ON_DECK, open: null, light: undefined };
    a.edges.push(p);
    b.edges.push(p);
    const c = cellOf(p);
    const cell = cells.get(c);
    if (cell) cell.add(p); else cells.set(c, new Set([p]));
    list.push(p);
  }
  tiles.set(key, list);
}

export function dropWalks(key: number): void {
  for (const p of tiles.get(key) ?? []) {
    for (const n of [p.a, p.b]) {
      n.edges.splice(n.edges.indexOf(p), 1);
      if (!n.edges.length) nodes.delete(nodeKey(n.x, n.z));
    }
    const c = cellOf(p);
    const cell = cells.get(c);
    cell?.delete(p);
    if (cell && !cell.size) cells.delete(c);
  }
  tiles.delete(key);
}

export function forPathsNear(x: number, z: number, r: number, fn: (p: Path) => void): void {
  for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) cells.get(cellKey(cx, cz))?.forEach(fn);
  }
}

/** Can one walk there: no house or water in the way? */
export function isOpen(p: Path): boolean {
  if (p.open !== null) return p.open;
  p.open = true;
  const n = Math.ceil(p.len / 1.5);
  for (let i = 0; i <= n && p.open; i++) {
    const [x, z] = [p.a.x + ((p.b.x - p.a.x) * i) / n, p.a.z + ((p.b.z - p.a.z) * i) / n];
    if (isOnSite(x, z) || (!p.deck && (isCityBuilding(x, z) || isCityWater(x, z)))) p.open = false;
  }
  return p.open;
}

/** The lights for people on foot at this crossing, null = there are none (or not loaded yet) */
export function lightOf(p: Path): Path['light'] {
  const data = signals();
  if (p.light !== undefined || !data) return p.light ?? null;
  p.light = null;
  let best = p.len / 2 + 8;
  const [x, z] = [(p.a.x + p.b.x) / 2, (p.a.z + p.b.z) / 2];
  for (const h of data.heads) {
    if (h.arm >= 0 || Math.abs(h.x - x) > best || Math.abs(h.z - z) > best) continue;
    const d = Math.hypot(h.x - x, h.z - z);
    if (d < best) { best = d; p.light = { junction: data.junctions[h.junction], group: h.group }; }
  }
  return p.light;
}

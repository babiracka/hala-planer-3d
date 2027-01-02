import { AREA, B_HIDDEN, BUILDING, HEIGHT_N, HEIGHT_STEP, L_KERB, L_MARKED, LINE, PAVE, TILE_SIZE, type CityTile, type Plate, type Rail, type Ring, type Span, type TileBuilding } from '../tileFormat';

/**
 * Where landmark models stand: takes the plain blocks of the city tiles off their places and gives physics the
 * shapes of the models instead. Runs in the tile worker, so nothing here may import three.js.
 *
 * Found by place, not by number: rebuilt tiles need no changes here. All coordinates are those of the hall's map.
 */
export interface Site {
  /** Blocks whose outline lies mostly within are not drawn; they go on stopping cars */
  within: Ring;
  /** ... do not even that: `solid` does it */
  open?: boolean;
  /** Every block reaching into `within` goes, drawing and walls: something enterable stands there */
  cut?: boolean;
  /** ... or lose a part: this outline is what stays of them, drawn and solid as before */
  rest?: Ring;
  /** Blocks around this place stay (x, z, radius) */
  keep?: ReadonlyArray<readonly [number, number, number]>;
  /** Invisible walls of the model, on the ground at height `y` */
  solid?: ReadonlyArray<{ rings: Ring[]; y: number; height: number }>;
  /** Ways through those walls: half of the width, points */
  passages?: ReadonlyArray<{ half: number; pts: Ring }>;
  /** Archways of the map that the model does not have */
  closed?: boolean;
  /** Lawns and squares, painted over the others */
  grounds?: ReadonlyArray<{
    kind: number; ring: Ring; color?: number;
    /** Below the lawns of the map instead: shows where they leave a gap */
    under?: boolean;
  }>;
  /** No trees in here */
  clear?: Ring;
  /** Floors and ramps above the ground, and what stops cars on them */
  plates?: readonly Plate[];
  rails?: readonly Rail[];
  /** All that of a car park and its bays (x, z, heading, height ...), worked out once a tile there is built */
  park?: () => { plates: Plate[]; rails: Rail[]; bays: number[] };
  /** No bridges, parked cars or street lamps of the map in here: the model has its own */
  taken?: readonly Ring[];
  /** Bridges with piers of their own: where the map may put any under them */
  spans?: readonly Span[];
  /**
   * Streets and car parks laid anew: smooth asphalt. Service roads, which the map draws as narrow lanes, and small
   * streets become proper ones with kerbs and lane lines, except in `lanes` (aisles of car parks, driveways)
   */
  renewed?: { within: Ring; lanes: readonly Ring[] };
  /** Levels the terrain within an ellipse, fading out over `fade` metres around it */
  level?: { x: number; z: number; rx: number; rz: number; fade: number; y: number };
  /** ... or only what lies under this outline, with the squares of the height grid it touches */
  flat?: { ring: Ring; y: number };
  /** The same within any outline */
  plain?: { ring: Ring; fade: number; y: number };
}

export const box = (x0: number, z0: number, x1: number, z1: number): Ring => [x0, z0, x1, z0, x1, z1, x0, z1];
export const rgb565 = (hex: number): number => ((hex >> 19) & 31) << 11 | ((hex >> 10) & 63) << 5 | ((hex >> 3) & 31);

export function inside(x: number, z: number, r: Ring): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit;
  }
  return hit;
}

/** Do two outlines overlap: a corner of one inside the other, or crossing edges */
function reaches(a: Ring, b: Ring): boolean {
  const side = (px: number, pz: number, qx: number, qz: number, x: number, z: number) => Math.sign((qx - px) * (z - pz) - (qz - pz) * (x - px));
  for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) {
    if (inside(a[i], a[i + 1], b)) return true;
    for (let k = 0, l = b.length - 2; k < b.length; l = k, k += 2) {
      if (side(a[j], a[j + 1], a[i], a[i + 1], b[l], b[l + 1]) * side(a[j], a[j + 1], a[i], a[i + 1], b[k], b[k + 1]) < 0
        && side(b[l], b[l + 1], b[k], b[k + 1], a[j], a[j + 1]) * side(b[l], b[l + 1], b[k], b[k + 1], a[i], a[i + 1]) < 0) return true;
    }
  }
  for (let k = 0; k < b.length; k += 2) if (inside(b[k], b[k + 1], a)) return true;
  return false;
}

/** Two lanes (m); any wider and they would cover the pavements beside them */
const RENEWED_WIDTH = 6;

function edgeDistance(x: number, z: number, r: Ring): number {
  let best = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [dx, dz] = [r[i] - r[j], r[i + 1] - r[j + 1]];
    const t = Math.max(0, Math.min(1, ((x - r[j]) * dx + (z - r[j + 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - r[j] - t * dx, z - r[j + 1] - t * dz));
  }
  return best;
}

function bounds(r: Ring): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < r.length; i += 2) { b[0] = Math.min(b[0], r[i]); b[1] = Math.min(b[1], r[i + 1]); b[2] = Math.max(b[2], r[i]); b[3] = Math.max(b[3], r[i + 1]); }
  return b;
}

/** Cuts a ring down to the square of the tile */
function crop(r: Ring, half: number): Ring {
  let p = r;
  for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
    const out: Ring = [];
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const [a, b] = [half - p[j + axis] * sign, half - p[i + axis] * sign];
      if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push(p[j] + (p[i] - p[j]) * t, p[j + 1] + (p[i + 1] - p[j + 1]) * t); }
      if (b >= 0) out.push(p[i], p[i + 1]);
    }
    p = out;
  }
  return p;
}

export function applySites(tile: CityTile, ix: number, iz: number, sites: readonly Site[]): CityTile {
  const [ox, oz] = [(ix + 0.5) * TILE_SIZE, (iz + 0.5) * TILE_SIZE];
  const half = TILE_SIZE / 2;
  const local = (r: Ring): Ring => r.map((v, i) => v - (i % 2 ? oz : ox));
  for (const s of sites) {
    const [x0, z0, x1, z1] = bounds(s.within);
    if (x1 < ox - half - 300 || x0 > ox + half + 300 || z1 < oz - half - 300 || z0 > oz + half + 300) continue;
    const covered = (b: TileBuilding): boolean => {
      const r = b.rings[0];
      let n = 0;
      let [mx, mz] = [0, 0];
      for (let i = 0; i < r.length; i += 2) {
        if (inside(r[i] + ox, r[i + 1] + oz, s.within)) n++;
        mx += (r[i] * 2) / r.length;
        mz += (r[i + 1] * 2) / r.length;
      }
      return n > r.length / 4 && !s.keep?.some(([x, z, d]) => Math.hypot(mx + ox - x, mz + oz - z) < d);
    };
    if (s.cut) tile.buildings = tile.buildings.filter((b) => !reaches(b.rings[0], local(s.within)));
    else if (s.rest) { for (const b of tile.buildings) if (covered(b)) b.rings = [local(s.rest)]; }
    else if (s.open) tile.buildings = tile.buildings.filter((b) => !covered(b));
    else for (const b of tile.buildings) if (covered(b)) { b.flags |= B_HIDDEN; b.model = true; }
    if (s.closed) tile.passages = tile.passages.filter((p) => !inside(p.pts[0] + ox, p.pts[1] + oz, s.within));
    if (s.taken) tile.decks = tile.decks.filter((d) => { let n = 0; for (let i = 0; i < d.pts.length; i += 2) if (s.taken!.some((r) => inside(d.pts[i] + ox, d.pts[i + 1] + oz, r))) n++; return n < d.y.length / 2; });
    for (const r of s.taken ?? []) {
      const [a, b, c, d] = bounds(r);
      if (c > ox - half && a < ox + half && d > oz - half && b < oz + half) (tile.taken ??= []).push(local(r));
    }
    for (const q of s.spans ?? []) (tile.spans ??= []).push({ ...q, within: local(q.within), x: q.x - ox, z: q.z - oz });
    for (const w of s.solid ?? []) {
      const [a, b, c, d] = bounds(w.rings[0]);
      if (c < ox - half || a > ox + half || d < oz - half || b > oz + half) continue;
      tile.buildings.push({ ground: w.y, drop: 1, kind: BUILDING.plain, flags: B_HIDDEN, variant: 0, height: w.height, minHeight: 0, roofHeight: 0, wall: 0, roof: 0, rings: w.rings.map(local), model: true });
    }
    for (const p of s.passages ?? []) tile.passages.push({ half: p.half, pts: local(p.pts), model: true });
    const near = <T extends Plate | Rail>(list: readonly T[] | undefined, pad: number): T[] => (list ?? [])
      .map((p) => ({ ...p, ax: p.ax - ox, az: p.az - oz, bx: p.bx - ox, bz: p.bz - oz }))
      .filter((p) => Math.min(p.ax, p.bx) < half + pad && Math.max(p.ax, p.bx) > -half - pad && Math.min(p.az, p.bz) < half + pad && Math.max(p.az, p.bz) > -half - pad);
    const { plates, rails, bays } = s.park?.() ?? { plates: s.plates, rails: s.rails, bays: [] };
    if (plates) (tile.plates ??= []).push(...near(plates, 12));
    if (rails) (tile.rails ??= []).push(...near(rails, 1));
    for (let i = 0; i < bays.length; i += 4) {
      const [x, z] = [bays[i] - ox, bays[i + 1] - oz];
      if (Math.abs(x) < half && Math.abs(z) < half) (tile.bays ??= []).push(x, z, bays[i + 2], bays[i + 3]);
    }
    for (const g of s.grounds ?? []) {
      const ring = crop(local(g.ring), half);
      if (ring.length >= 6) tile.areas[g.under ? 'unshift' : 'push']({ kind: g.kind, rings: [ring], photo: g.color === undefined ? undefined : rgb565(g.color) });
    }
    if (s.renewed) {
      const { within, lanes } = s.renewed;
      for (const a of tile.areas) {
        if (a.kind !== AREA.parking) continue;
        const r = a.rings[0];
        let [x, z] = [ox, oz];
        for (let i = 0; i < r.length; i += 2) { x += (r[i] * 2) / r.length; z += (r[i + 1] * 2) / r.length; }
        if (inside(x, z, within)) a.fresh = true;
      }
      for (const l of tile.lines) {
        if (l.pave !== PAVE.asphalt || l.kind < LINE.service) continue;
        const i = (l.pts.length >> 2) * 2; // the middle piece
        const [x, z] = [(l.pts[i] + l.pts[i - 2]) / 2 + ox, (l.pts[i + 1] + l.pts[i - 1]) / 2 + oz];
        if (!inside(x, z, within)) continue;
        l.fresh = true;
        if (l.kind > LINE.residential || lanes.some((r) => inside(x, z, r))) continue;
        l.kind = LINE.tertiary;
        l.flags |= L_MARKED | L_KERB;
        l.width = Math.max(l.width, RENEWED_WIDTH);
      }
      tile.lines.sort((a, b) => a.kind - b.kind);
    }
    if (s.clear) {
      const trees: Ring = [];
      for (let i = 0; i < tile.trees.length; i += 2) if (!inside(tile.trees[i] + ox, tile.trees[i + 1] + oz, s.clear)) trees.push(tile.trees[i], tile.trees[i + 1]);
      tile.trees = trees;
    }
    if (s.flat) {
      const ring = local(s.flat.ring);
      for (let i = 0; i < HEIGHT_N; i++) for (let j = 0; j < HEIGHT_N; j++) {
        const [x, z] = [i * HEIGHT_STEP - half, j * HEIGHT_STEP - half];
        // The four squares around this point, those of the next tile included: both tiles have to agree
        if (reaches(box(x - HEIGHT_STEP, z - HEIGHT_STEP, x + HEIGHT_STEP, z + HEIGHT_STEP), ring)) tile.heights[i * HEIGHT_N + j] = s.flat.y;
      }
    }
    if (s.level) {
      const { x, z, rx, rz, fade, y } = s.level;
      for (let i = 0; i < HEIGHT_N; i++) for (let j = 0; j < HEIGHT_N; j++) {
        const [px, pz] = [ox - half + i * HEIGHT_STEP - x, oz - half + j * HEIGHT_STEP - z];
        const l = Math.hypot(px, pz) || 1;
        // Distance from the edge of the ellipse, roughly
        const edge = l * (1 - 1 / Math.max(1e-6, Math.hypot(px / rx, pz / rz)));
        const k = Math.max(0, Math.min(1, 1 - edge / fade));
        const at = i * HEIGHT_N + j;
        tile.heights[at] += (y - tile.heights[at]) * k;
      }
    }
    if (s.plain) {
      const { ring, fade, y } = s.plain;
      for (let i = 0; i < HEIGHT_N; i++) for (let j = 0; j < HEIGHT_N; j++) {
        const [px, pz] = [ox - half + i * HEIGHT_STEP, oz - half + j * HEIGHT_STEP];
        const k = inside(px, pz, ring) ? 1 : 1 - edgeDistance(px, pz, ring) / fade;
        if (k > 0) tile.heights[i * HEIGHT_N + j] += (y - tile.heights[i * HEIGHT_N + j]) * k;
      }
    }
  }
  return tile;
}

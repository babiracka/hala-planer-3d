import { AREA, L_CROSSING, L_KERB, LINE, TILE_SIZE, type CityTile, type Ring, type TileLine } from './tileFormat';

/**
 * Raised pavements: along both sides of a street with pavements (L_KERB) the ground from the edge of the road to the
 * far side of the pavement, verge included, is lifted by KERB_H and falls back to the terrain behind it. It comes
 * down wherever something crosses the kerb: side streets, driveways, zebras, paths, tracks, bridges, tile edges.
 *
 * Everything is worked out from the lines of the tile when its mesh is built. One list of pieces serves both the mesh
 * (`drawKerbs` in tileMesh.ts) and the wheels (`kerbLift`). Heights are relative to the terrain.
 */
export const KERB_H = 0.12;
/** The ground falls back to the terrain over this distance behind the pavement (m) */
export const KERB_BACK = 0.8;
/** A wheel is lifted this far before the kerb: it is round */
const WHEEL = 0.25;
/** Length of the ramps down to a crossing or driveway */
const RAMP = 1;
const STEP = 2;
/** Verge between road and pavement at most, and depth of the raised strip at most */
const VERGE = 4.5;
const DEEPEST = 8;
/** Depth where a gap in the pavement is bridged */
const BRIDGE = 1;
const TRAM_HALF = 1.6;
const HALF = TILE_SIZE / 2;

/**
 * Numbers per piece: both ends on the edge of the road (the pavement lies to the right of a -> b, seen in x, z),
 * directions of the cuts there (mitred, reaching 1 m off the road), depth and height at both ends
 */
export const KERB_SIZE = 12;

/** What the piece at `i` adds to the terrain at a point (m) */
export function kerbLift(k: Float32Array, i: number, x: number, z: number): number {
  const ax = x - k[i];
  const az = z - k[i + 1];
  const bx = x - k[i + 2];
  const bz = z - k[i + 3];
  // Off the cut at either end, positive inside
  const s = k[i + 4] * -az + k[i + 5] * ax;
  const e = k[i + 7] * -bx + k[i + 6] * bz;
  if (s < -0.02 || e < -0.02) return 0;
  const dx = k[i + 2] - k[i];
  const dz = k[i + 3] - k[i + 1];
  const o = (az * dx - ax * dz) / Math.sqrt(dx * dx + dz * dz);
  if (o < -WHEEL) return 0;
  const t = Math.max(0, Math.min(1, s / (s + e || 1)));
  const w = k[i + 8] + (k[i + 9] - k[i + 8]) * t;
  if (o > w + KERB_BACK) return 0;
  const h = k[i + 10] + (k[i + 11] - k[i + 10]) * t;
  return o < -0.001 ? h * (1 + o / WHEEL) : o > w ? h * (1 - (o - w) / KERB_BACK) : h;
}

interface Seg { ax: number; az: number; dx: number; dz: number; len: number; half: number; line: TileLine }

const CELL = 20;
const SPAN = Math.ceil((TILE_SIZE + 120) / CELL);
const cellOf = (v: number): number => Math.max(0, Math.min(SPAN - 1, Math.floor((v + HALF + 60) / CELL)));

function segments(lines: TileLine[], reach: number, wanted: (l: TileLine) => boolean): Seg[][] {
  const grid: Seg[][] = Array.from({ length: SPAN * SPAN }, () => []);
  for (const line of lines) {
    if (!wanted(line)) continue;
    const p = line.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const half = line.kind === LINE.rail || line.kind === LINE.tram ? TRAM_HALF : line.widths ? (line.widths[i / 2] + line.widths[i / 2 + 1]) / 4 : line.width / 2;
      const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const s = { ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, half, line };
      const r = half + reach;
      for (let q = cellOf(Math.min(ax, bx) - r); q <= cellOf(Math.max(ax, bx) + r); q++) for (let c = cellOf(Math.min(az, bz) - r); c <= cellOf(Math.max(az, bz) + r); c++) grid[q * SPAN + c].push(s);
    }
  }
  return grid;
}

const offAxis = (g: Seg, x: number, z: number): number => {
  const t = Math.max(0, Math.min(g.len, (x - g.ax) * g.dx + (z - g.az) * g.dz));
  return Math.hypot(x - g.ax - g.dx * t, z - g.az - g.dz * t);
};

/** No pavement here; the pavement is lowered or cut */
const NONE = 0;
const CUT = -1;

interface Station { s: number; x: number; z: number; nx: number; nz: number; w: number; bend: boolean }

/** `blocked`: nothing may be raised at a point (bridges, the hall's own map); `areaAt`: index of the topmost ground area there, -1 = none */
export function raisePavements(tile: CityTile, edges: (p: Ring, width: number | number[], offset: number) => number[], blocked: (x: number, z: number) => boolean, areaAt: (x: number, z: number) => number): Float32Array {
  const out: number[] = [];
  const kerbed = tile.lines.filter((l) => l.flags & L_KERB && l.kind >= LINE.living);
  if (!kerbed.length) return new Float32Array(0);
  const streets = segments(tile.lines, DEEPEST + KERB_BACK + 1, (l) => l.kind >= LINE.track || l.kind === LINE.rail || l.kind === LINE.tram);
  const paths = segments(tile.lines, DEEPEST + 1, (l) => l.kind >= LINE.path && l.kind <= LINE.cycleway);
  const ends = new Map<string, Array<[TileLine, number, number, number]>>();
  const endKey = (x: number, z: number) => `${Math.round(x * 5)},${Math.round(z * 5)}`;
  for (const l of kerbed) {
    const [p, n] = [l.pts, l.pts.length];
    for (const [a, b] of [[0, 2], [n - 2, n - 4]]) {
      const len = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]) || 1;
      const k = endKey(p[a], p[a + 1]);
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k)!.push([l, l.widths?.[a / 2] ?? l.width, (p[b] - p[a]) / len, (p[b + 1] - p[a + 1]) / len]);
    }
  }

  /** Depth of the raised strip at a point on the edge of `l`, whose pavement lies towards (nx, nz) */
  const depth = (l: TileLine, x: number, z: number, nx: number, nz: number): number => {
    if (Math.abs(x) > HALF + 12 || Math.abs(z) > HALF + 12 || blocked(x + nx * 0.3, z + nz * 0.3)) return CUT;
    const c = cellOf(x) * SPAN + cellOf(z);
    for (const g of paths[c]) {
      const across = g.dx * nx + g.dz * nz;
      if (Math.abs(across) < 0.35 && !(g.line.flags & L_CROSSING)) continue;
      const from = (g.ax - x) * nx + (g.az - z) * nz;
      const to = from + across * g.len;
      if (Math.min(from, to) < 0.1 && Math.max(from, to) > -0.5 && offAxis(g, x, z) < g.half + 0.35) return CUT;
    }
    const area = areaAt(x + nx * 0.7, z + nz * 0.7);
    if (area >= 0 && (tile.areas[area].kind === AREA.parking || tile.areas[area].kind === AREA.water)) return CUT;
    let w = 0;
    for (let round = 0; round < 2; round++) {
      for (const g of paths[c]) {
        if (g.line.kind === LINE.path || g.line.flags & L_CROSSING) continue;
        const across = g.dx * nx + g.dz * nz;
        if (Math.abs(across) > 0.6) continue;
        // Where the ray off the road meets its axis
        const k = nx * g.dz - nz * g.dx;
        const o = ((g.ax - x) * g.dz - (g.az - z) * g.dx) / k;
        const along = (x + nx * o - g.ax) * g.dx + (z + nz * o - g.az) * g.dz;
        if (along < -1 || along > g.len + 1 || o - g.half > (round ? w + 1.5 : VERGE) || o + g.half < 0.4 || o + g.half > DEEPEST) continue;
        if (round && !w) continue;
        w = Math.max(w, o + g.half);
      }
    }
    // Without one there has to be room all the same: short gaps are bridged
    const bare = !w;
    if (bare) w = BRIDGE;
    // Up to the next street or track
    const near = streets[c];
    let o = 0;
    for (let i = 0; i < 24 && o < w + KERB_BACK + 0.1; i++) {
      const [px, pz] = [x + nx * o, z + nz * o];
      let free = Infinity;
      for (const g of near) {
        if (g.line === l) continue;
        // Tracks within the road itself
        if (g.line.kind < LINE.path && Math.abs(g.dx * nx + g.dz * nz) < 0.5 && (g.ax + g.dx * g.len / 2 - x) * nx + (g.az + g.dz * g.len / 2 - z) * nz < 0.3) continue;
        free = Math.min(free, offAxis(g, px, pz) - g.half);
      }
      if (o === 0) { if (free < -0.25) return CUT; o = Math.max(0.3, free); continue; }
      if (free < 0.05) break;
      o += free;
    }
    if (bare) return o < w + KERB_BACK + 0.1 ? CUT : NONE;
    w = Math.min(w, o - KERB_BACK - 0.1);
    return w < 0.35 ? CUT : w;
  };

  for (const l of kerbed) {
    const e = edges(l.pts, l.widths ?? l.width, 0);
    const points = e.length / 6;
    for (const side of [0, 2]) {
      // The edge of the road, walked with the pavement on the right
      const px: number[] = [];
      const pz: number[] = [];
      const mx: number[] = [];
      const mz: number[] = [];
      for (let q = 0; q < points; q++) {
        const i = side ? q : points - 1 - q;
        px.push(e[i * 6 + side]);
        pz.push(e[i * 6 + side + 1]);
        const r = (l.widths?.[i] ?? l.width) / 2;
        mx.push((e[i * 6 + side] - l.pts[i * 2]) / r);
        mz.push((e[i * 6 + side + 1] - l.pts[i * 2 + 1]) / r);
      }
      const stations: Station[] = [];
      let total = 0;
      const at = (q: number, t: number, from: number, len: number, w?: number): Station => {
        const x = px[q] + (px[q + 1] - px[q]) * t;
        const z = pz[q] + (pz[q + 1] - pz[q]) * t;
        const [nx, nz] = [-(pz[q + 1] - pz[q]) / len, (px[q + 1] - px[q]) / len];
        return { s: from + len * t, x, z, nx, nz, w: w ?? depth(l, x, z, nx, nz), bend: false };
      };
      for (let q = 0; q + 1 < points; q++) {
        const len = Math.hypot(px[q + 1] - px[q], pz[q + 1] - pz[q]);
        // The inside of a tight bend folds over
        const ahead = (px[q + 1] - px[q]) * -mz[q] + (pz[q + 1] - pz[q]) * mx[q];
        if (len < 0.02 || ahead > 0) continue;
        const n = Math.max(1, Math.ceil(len / STEP));
        let last: Station | null = null;
        for (let k = 0; k <= n; k++) {
          const now = at(q, k / n, total, len);
          if (last && last.w > 0 !== now.w > 0 && (last.w === CUT || now.w === CUT)) {
            // Exactly where the cut begins
            let [good, bad, best]: [number, number, Station] = last.w > 0 ? [(k - 1) / n, k / n, last] : [k / n, (k - 1) / n, now];
            for (let i = 0; i < 5; i++) { const m = (good + bad) / 2; const mid = at(q, m, total, len); if (mid.w > 0) { good = m; best = mid; } else bad = m; }
            if (best !== last && best !== now) stations.push(best);
          }
          if (k === 0 || k === n) {
            const v = q + (k ? 1 : 0);
            [now.nx, now.nz, now.bend] = [mx[v], mz[v], true];
            // One station per bend, unless one of its sides is cut
            const prev = stations[stations.length - 1];
            if (k === 0 && prev?.bend && Math.abs(prev.s - now.s) < 1e-6) { prev.w = Math.min(prev.w, now.w); last = prev; continue; }
          }
          stations.push(now);
          last = now;
        }
        total += len;
      }
      // A short stretch without a pavement of its own stays up
      for (let i = 0; i < stations.length; i++) {
        if (stations[i].w !== NONE) continue;
        let j = i;
        while (j < stations.length && stations[j].w === NONE) j++;
        if (i > 0 && j < stations.length && stations[i - 1].w > 0 && stations[j].w > 0 && stations[j].s - stations[i - 1].s < 9) for (let k = i; k < j; k++) stations[k].w = Math.min(BRIDGE, stations[i - 1].w, stations[j].w);
        i = j;
      }
      /** Does another kerbed street carry on where this one ends? */
      const goesOn = (first: boolean): boolean => {
        const i = first === (side === 2) ? 0 : l.pts.length - 2;
        const k = i ? i - 2 : 2;
        const len = Math.hypot(l.pts[k] - l.pts[i], l.pts[k + 1] - l.pts[i + 1]) || 1;
        const [dx, dz] = [(l.pts[k] - l.pts[i]) / len, (l.pts[k + 1] - l.pts[i + 1]) / len];
        return (ends.get(endKey(l.pts[i], l.pts[i + 1])) ?? []).some(([o, w, ox, oz]) => o !== l && ox * dx + oz * dz < -0.8 && Math.abs(w - (l.widths?.[i / 2] ?? l.width)) < 1.2);
      };
      for (let i = 0; i < stations.length; i++) {
        if (stations[i].w <= 0) continue;
        let j = i;
        while (j + 1 < stations.length && stations[j + 1].w > 0) j++;
        const run = stations.slice(i, j + 1);
        const [s0, s1] = [run[0].s, run[run.length - 1].s];
        const [open0, open1] = [i === 0 && goesOn(true), j === stations.length - 1 && goesOn(false)];
        i = j;
        if (s1 - s0 < (open0 || open1 ? 0.5 : 2.5)) continue;
        const height = (p: Station) => {
          const border = Math.min(HALF - Math.abs(p.x), HALF - Math.abs(p.z));
          return KERB_H * Math.max(0, Math.min(1, open0 ? 1 : (p.s - s0) / RAMP, open1 ? 1 : (s1 - p.s) / RAMP, border / 1.5));
        };
        // Ramps begin and end at stations of their own
        const full: Station[] = [];
        run.forEach((p, k) => {
          const prev = run[k - 1];
          if (prev) for (const s of [s0 + RAMP, s1 - RAMP]) {
            const t = (s - prev.s) / (p.s - prev.s);
            if (t > 0.02 && t < 0.98) full.push({ s, x: prev.x + (p.x - prev.x) * t, z: prev.z + (p.z - prev.z) * t, nx: -(p.z - prev.z) / (p.s - prev.s), nz: (p.x - prev.x) / (p.s - prev.s), w: prev.w + (p.w - prev.w) * t, bend: false });
          }
          full.push(p);
        });
        // As few pieces as the shape allows
        for (let a = 0; a + 1 < full.length;) {
          let b = a + 1;
          const A = full[a];
          const ground = (p: Station) => areaAt(p.x + p.nx * 0.4, p.z + p.nz * 0.4) * 4096 + areaAt(p.x + p.nx * (p.w + 0.5), p.z + p.nz * (p.w + 0.5));
          const soil = ground(full[b]);
          while (b + 1 < full.length && full[b + 1].s - A.s < 16 && ground(full[b + 1]) === soil) {
            const C = full[b + 1];
            let ok = true;
            for (let k = a + 1; k <= b && ok; k++) {
              const t = (full[k].s - A.s) / (C.s - A.s);
              ok = Math.abs((full[k].x - A.x) * (C.z - A.z) - (full[k].z - A.z) * (C.x - A.x)) < 0.06 * Math.hypot(C.x - A.x, C.z - A.z)
                && Math.abs(A.w + (C.w - A.w) * t - full[k].w) < 0.3 && Math.abs(height(A) + (height(C) - height(A)) * t - height(full[k])) < 0.004;
            }
            if (!ok) break;
            b++;
          }
          const B = full[b];
          const [ha, hb] = [height(A), height(B)];
          if (B.s - A.s > 0.02 && (ha > 0 || hb > 0)) out.push(A.x, A.z, B.x, B.z, A.nx, A.nz, B.nx, B.nz, A.w, B.w, ha, hb);
          a = b;
        }
      }
    }
  }
  return new Float32Array(out);
}

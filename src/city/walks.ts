import { L_CROSSING, L_SIGNALS, LINE, type CityTile } from './tileFormat.ts';

/**
 * Where people walk: the pavements, paths and quiet lanes of a tile, cut wherever one joins another and where they cross
 * a street or rails. Worked out by the tile worker, joined into a network by src/pedestrians/paths.ts.
 */
export const WALK = { foot: 0, path: 1, lane: 2, /** Across a street: without a zebra, with one, with lights. All from here on are crossings */ road: 3, zebra: 4, lights: 5 } as const;
/** Added to the kind of those on a bridge or embankment */
export const ON_DECK = 8;
/** Numbers per piece: ax, az, ay, bx, bz, by (m from the tile centre, above the hall's yard), half width, kind */
export const WALK_SIZE = 8;

/** An end this near to another line joins it (m) */
const JOIN = 0.4;
/** People wait this far from the edge of the street */
const KERB = 0.4;
const RAILS = 1.6;

interface Seg { ax: number; az: number; ay: number; bx: number; bz: number; by: number; half: number; kind: number; flags: number; deck: boolean }

const WALKED: Partial<Record<number, number>> = { [LINE.footway]: WALK.foot, [LINE.path]: WALK.path, [LINE.service]: WALK.lane, [LINE.living]: WALK.lane };

/** `ground`: height of the terrain at a point, `lift`: what to add to the heights of bridges */
export function walksOf(tile: CityTile, ground: (x: number, z: number) => number, lift: number): Float32Array {
  const walks: Seg[] = [];
  const roads: Seg[] = [];
  const ends: number[] = [];
  const read = (l: CityTile['lines'][number], ys?: number[]): void => {
    const walked = WALKED[l.kind];
    const rails = l.kind === LINE.tram || l.kind === LINE.rail;
    if (walked === undefined && !rails && l.kind <= LINE.living) return;
    const y = (i: number): number => (ys ? ys[i / 2] + lift : ground(l.pts[i], l.pts[i + 1]));
    const n = l.pts.length;
    for (let i = 0; i + 3 < n; i += 2) {
      (walked === undefined ? roads : walks).push({
        ax: l.pts[i], az: l.pts[i + 1], ay: y(i), bx: l.pts[i + 2], bz: l.pts[i + 3], by: y(i + 2),
        half: rails ? RAILS : (l.widths?.[i / 2] ?? l.width) / 2, kind: walked ?? 0, flags: l.flags, deck: ys !== undefined,
      });
    }
    if (walked !== undefined && n >= 4) ends.push(l.pts[0], l.pts[1], y(0), l.pts[n - 2], l.pts[n - 1], y(n - 2));
  };
  tile.lines.forEach((l) => read(l));
  tile.decks.forEach((d) => read(d, d.y));

  const out: number[] = [];
  const spans: Array<[number, number]> = [];
  for (const s of walks) {
    const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const [ux, uz] = [dx / len, dz / len];
    const [x0, x1, z0, z1] = [Math.min(s.ax, s.bx) - JOIN, Math.max(s.ax, s.bx) + JOIN, Math.min(s.az, s.bz) - JOIN, Math.max(s.az, s.bz) + JOIN];
    const heightAt = (d: number): number => s.ay + ((s.by - s.ay) * d) / len;

    spans.length = 0;
    for (const r of roads) {
      if (Math.max(r.ax, r.bx) < x0 || Math.min(r.ax, r.bx) > x1 || Math.max(r.az, r.bz) < z0 || Math.min(r.az, r.bz) > z1) continue;
      const [rx, rz] = [r.bx - r.ax, r.bz - r.az];
      const rl = Math.hypot(rx, rz);
      const across = (ux * rz - uz * rx) / rl;
      if (rl < 0.05 || Math.abs(across) < 0.25) continue;
      const d = ((r.ax - s.ax) * rz - (r.az - s.az) * rx) / rl / across;
      const e = ((r.ax - s.ax) * uz - (r.az - s.az) * ux) / rl / across;
      if (d < -0.1 || d > len + 0.1 || e < -0.1 / rl || e > 1 + 0.1 / rl) continue;
      // Not one that passes over or under it
      if (Math.abs(r.ay + (r.by - r.ay) * e - heightAt(d)) > 2) continue;
      const w = (r.half + KERB) / Math.abs(across);
      spans.push([d - w < 0.3 ? 0 : d - w, d + w > len - 0.3 ? len : d + w]);
    }
    spans.sort((a, b) => a[0] - b[0]);

    // Places to cut it: distance and the exact point, so that the ends there get the same node
    const cuts: Array<[number, number, number]> = [[0, s.ax, s.az], [len, s.bx, s.bz]];
    for (let i = 0; i < ends.length; i += 3) {
      const [ex, ez] = [ends[i], ends[i + 1]];
      if (ex < x0 || ex > x1 || ez < z0 || ez > z1) continue;
      const d = (ex - s.ax) * ux + (ez - s.az) * uz;
      if (d > JOIN && d < len - JOIN && Math.abs((ex - s.ax) * uz - (ez - s.az) * ux) < JOIN && Math.abs(ends[i + 2] - heightAt(d)) < 1) cuts.push([d, ex, ez]);
    }
    const streets: Array<[number, number]> = [];
    for (const [a, b] of spans) {
      const last = streets[streets.length - 1];
      if (last && a < last[1] + 0.8) last[1] = Math.max(last[1], b);
      else streets.push([a, b]);
    }
    for (const d of streets.flat()) if (!cuts.some((c) => Math.abs(c[0] - d) < 0.05)) cuts.push([d, s.ax + ux * d, s.az + uz * d]);
    cuts.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [[a, ax, az], [b, bx, bz]] = [cuts[i], cuts[i + 1]];
      const mid = (a + b) / 2;
      const crossing = streets.some(([p, q]) => mid > p && mid < q);
      const kind = !crossing ? s.kind : !(s.flags & L_CROSSING) ? WALK.road : s.flags & L_SIGNALS ? WALK.lights : WALK.zebra;
      out.push(ax, az, heightAt(a), bx, bz, heightAt(b), s.half, kind + (s.deck ? ON_DECK : 0));
    }
  }
  return new Float32Array(out);
}

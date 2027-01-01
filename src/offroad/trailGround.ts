import { BUMP, type Ring, TILE_SIZE, type TileBump } from '../city/tileFormat';
import { type Trail, trailAt, TRAIL_HALF, TRAILS } from './trails';

/** What the trails leave on one tile, in metres from its middle. In the tile worker */
export interface TrailGround {
  lines: Ring[];
  mud: Ring[];
  waves: TileBump[];
}

const WAVES = 5;
const WAVE_LENGTH = 6;
const MARGIN = 12;

/** The line between two places on it */
function stretch(t: Trail, from: number, to: number): Ring {
  const out: Ring = [];
  const add = (way: number) => { const p = trailAt(t, way); out.push(p.x, p.z); };
  add(from);
  for (let i = 0; i < t.line.length; i += 3) if (t.line[i] > from + 0.5 && t.line[i] < to - 0.5) out.push(t.line[i + 1], t.line[i + 2]);
  add(to);
  return out;
}

const shapes = TRAILS.map((t) => ({
  line: t.line.filter((_, i) => i % 3 !== 0),
  mud: Array.from({ length: t.mud.length / 2 }, (_, i) => stretch(t, t.mud[i * 2], t.mud[i * 2 + 1])),
  waves: t.waves.flatMap((way) => Array.from({ length: WAVES }, (_, i): TileBump => {
    const p = trailAt(t, way + (i - (WAVES - 1) / 2) * WAVE_LENGTH);
    return { x: p.x, z: p.z, dir: Math.atan2(p.dz, p.dx), half: TRAIL_HALF - 0.2, length: WAVE_LENGTH, kind: BUMP.wave };
  })),
}));

export function trailsOnTile(ix: number, iz: number): TrailGround | null {
  const [ox, oz] = [(ix + 0.5) * TILE_SIZE, (iz + 0.5) * TILE_SIZE];
  const R = TILE_SIZE / 2 + MARGIN;
  /** The runs of a line that touch the tile */
  const cut = (p: Ring): Ring[] => {
    const out: Ring[] = [];
    let run: Ring | null = null;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ax, az, bx, bz] = [p[i] - ox, p[i + 1] - oz, p[i + 2] - ox, p[i + 3] - oz];
      if (Math.max(ax, bx) < -R || Math.min(ax, bx) > R || Math.max(az, bz) < -R || Math.min(az, bz) > R) { run = null; continue; }
      if (!run) out.push(run = [ax, az]);
      run.push(bx, bz);
    }
    return out;
  };
  const lines = shapes.flatMap((s) => cut(s.line));
  if (!lines.length) return null;
  return {
    lines,
    mud: shapes.flatMap((s) => s.mud.flatMap(cut)),
    waves: shapes.flatMap((s) => s.waves).filter((w) => Math.abs(w.x - ox) < R && Math.abs(w.z - oz) < R).map((w) => ({ ...w, x: w.x - ox, z: w.z - oz })),
  };
}

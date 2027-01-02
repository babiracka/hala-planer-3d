/** Where the lanes of a street lie that lay-lanes.mjs put into the tiles: for the cars that drive on them */
import { MARGIN, SHOULDER } from '../../src/city/markings.ts';
import { LINE, TURN } from '../../src/city/tileFormat.ts';

/** A lane narrower than this (m) is only just opening: nobody drives on it yet */
const OPEN = 2.4;

/** Edges of the lanes at the points of a street's shape, by metres along the plain axis of the segment */
function rowsOf(s) {
  const [dx, dz] = [s.b[0] - s.a[0], s.b[1] - s.a[1]], len = Math.hypot(dx, dz), u = [dx / len, dz / len], rows = [];
  for (const { pts, bounds } of s.shapes ?? []) for (let i = 0; i < bounds.length; i++) {
    const [x, z] = [pts[i * 2] - s.a[0], pts[i * 2 + 1] - s.a[1]], t = x * u[0] + z * u[1], c = z * u[0] - x * u[1];
    const k = i ? i - 1 : 1, w = (i ? 1 : -1) * ((pts[i * 2] - pts[k * 2]) * u[0] + (pts[i * 2 + 1] - pts[k * 2 + 1]) * u[1]), d = Math.hypot(pts[i * 2] - pts[k * 2], pts[i * 2 + 1] - pts[k * 2 + 1]);
    if (t > -4 && t < len + 4 && Math.abs(c) < 7 && w > d * 0.9) rows.push([t, bounds[i].map((v) => v + c)]);
  }
  return rows.sort((p, q) => p[0] - q[0]);
}

/**
 * Metres right of the axis, and how much further left the second lane lies (0 = there is none), `d` metres behind the
 * beginning of segment `s` (street-segments.mjs), seen along it or `back` against it. `spare`: on motorways of three
 * lanes the right one, where others merge, stays free
 */
export function laneAt(s, d, back, spare = false) {
  if (!s.lanes) return !s.one ? [s.w / 4, 0] : s.w >= 6.2 ? [s.w / 4, Math.min(3.6, s.w / 2)] : [0, 0];
  const { lanes } = s, n = lanes.back + lanes.fwd;
  s.rows ??= rowsOf(s);
  let b = null;
  for (let i = 1; i < s.rows.length && !b; i++) {
    const [p, q] = [s.rows[i - 1], s.rows[i]];
    if (p[0] <= d && q[0] >= d && q[0] - p[0] < 400) { const f = (d - p[0]) / (q[0] - p[0] || 1); b = p[1].map((v, k) => v + (q[1][k] - v) * f); }
  }
  if (!b) { const edge = s.kind === LINE.motorway && s.one && s.w > 6, [l, r] = edge ? [MARGIN - s.w / 2, s.w / 2 - SHOULDER] : [-s.w / 2, s.w / 2]; b = Array.from({ length: n + 1 }, (_, i) => l + ((r - l) * i) / n); }
  // From the right edge inwards, seen the way one drives
  let mine = [];
  for (let i = 0; i < n; i++) if (s.one || (i < lanes.back) === back) mine.push({ at: ((b[i] + b[i + 1]) / 2) * (back ? -1 : 1), wide: b[i + 1] - b[i], on: !lanes.turns || !lanes.turns[i] || !!(lanes.turns[i] & TURN.on) });
  mine.sort((p, q) => q.at - p.at);
  const open = mine.filter((l) => l.wide > OPEN);
  if (open.length) mine = open; else mine.sort((p, q) => q.wide - p.wide);
  const on = mine.filter((l) => l.on);
  if (on.length) mine = on;
  const k = spare && s.kind === LINE.motorway && mine.length > 2 ? 1 : 0, next = mine[k + 1], left = next ? mine[k].at - next.at : 0;
  return [mine[k].at, open.length && left > 2 && left < 5 ? left : 0];
}

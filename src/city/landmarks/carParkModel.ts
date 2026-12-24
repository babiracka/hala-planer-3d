import { BAY, BAY_DEPTH, baysOf, closedAt, cut, pillarsOf, RAILING, segments, side, SLAB, type CarPark, type Floor, type Ramp } from './carPark';
import { inside } from './footprints';
import { Kit, outward, type P2, type Paint } from './kit';
import type { Ring } from '../tileFormat';
import { letters } from './facade';
import type { Model } from './model';
import { edges, up } from './parts';

const CONCRETE: Paint = { color: '#b9b7b1', glow: '#1c1912' };
const FLOOR: Paint = { color: '#8f9192', glow: '#2a251a' };
const DECK: Paint = { color: '#7b7e80', glow: '#15130e' };
const RAMP: Paint = { color: '#66696b', glow: '#2a251a' };
const UNDER: Paint = { color: '#d2d1cc', glow: '#3a3323' };
const INSIDE: Paint = { color: '#c3c2bd', glow: '#332d20' };
const LINE: Paint = { color: '#e9e9e4', glow: '#3a3323' };
const LAMP: Paint = { color: '#fbf6e6', glow: '#fff0cc' };
const GLASS: Paint = { color: '#86a7b2', glow: '#6b5836', gloss: 0.85 };

const pairs = (r: Ring): P2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]] as const);

function drawFloor(k: Kit, f: Floor, p: CarPark): void {
  const y = p.ground + f.y;
  const ring = outward(pairs(f.ring));
  const holes = (f.holes ?? []).map(pairs);
  const roofed = f.ceil !== undefined;
  k.paint(roofed ? FLOOR : DECK); k.slab(ring, f.y > 0 ? y : y + 0.03, true, holes);
  const top = roofed ? y + f.ceil! : 0;
  if (roofed) { k.paint(UNDER); k.slab(ring, top, false, (f.above ?? []).map(pairs)); }
  if (f.y > 0 && f.edge === 'rail') { k.paint(CONCRETE); for (const [a, b] of edges(ring)) k.wall(a, b, y - SLAB - 0.15, y + 0.1); }
  for (const h of holes) { k.paint(CONCRETE); for (const [a, b] of edges(h)) k.wall(b, a, y - SLAB, y); }

  const parapet = (s: readonly [number, number, number, number]) => k.box((s[0] + s[2]) / 2, (s[1] + s[3]) / 2, s[2] - s[0], s[3] - s[1], Math.hypot(s[2] - s[0], s[3] - s[1]) + 0.1, 0.18, y, y + RAILING, true);
  k.paint({ color: p.parapet, glow: '#1c1912' });
  for (const [a, b] of edges(ring)) for (const s of cut([...a, ...b], f.y, p.gaps)) {
    if (f.edge === 'rail') parapet(s);
    else if (f.edge === 'wall') { k.paint(INSIDE); k.wall([s[2], s[3]], [s[0], s[1]], y, roofed ? top : y + 3); }
  }
  k.paint({ color: p.accent, glow: '#1c1912' });
  for (const h of f.holes ?? []) for (const e of segments(h, true)) for (const s of cut(e, f.y, p.gaps)) parapet(s);

  for (const b of f.blocks ?? []) {
    const r = pairs(b.ring);
    k.paint({ color: b.color, glow: '#14120f' }); k.block(r, y, y + b.h - (b.glass ? 0.4 : 0));
    if (b.glass) {
      const [cx, cz] = [r.reduce((s, q) => s + q[0], 0) / r.length, r.reduce((s, q) => s + q[1], 0) / r.length];
      k.paint(GLASS);
      const low = r.map(([x, z]) => [cx + (x - cx) * 0.94, cz + (z - cz) * 0.94] as const);
      const high = r.map(([x, z]) => [cx + (x - cx) * 0.55, cz + (z - cz) * 0.55] as const);
      edges(low).forEach(([a, c], i) => { const [d, e] = edges(high)[i]; k.face([up(a, y + b.h - 0.35), up(c, y + b.h - 0.35), up(e, y + b.h + 1), up(d, y + b.h + 1)], [c[1] - a[1], 0.5, a[0] - c[0]]); });
      k.slab(high, y + b.h + 1);
    }
  }

  const bays = baysOf(f);
  const h = y + (f.y > 0 ? 0.02 : 0.05);
  k.paint(LINE);
  for (const b of bays) {
    const [s, c] = [Math.sin(b.yaw), Math.cos(b.yaw)];
    const at = (u: number, v: number) => up([b.x + u * c + v * s, b.z - u * s + v * c], h);
    for (const e of [-BAY / 2, BAY / 2]) k.face([at(e - 0.05, -BAY_DEPTH / 2 + 0.1), at(e + 0.05, -BAY_DEPTH / 2 + 0.1), at(e + 0.05, BAY_DEPTH / 2), at(e - 0.05, BAY_DEPTH / 2)], [0, 1, 0]);
  }
  // Arrows and, under a ceiling, lamps along the lanes
  const lamps: P2[] = [];
  for (const [ax, az, bx, bz] of [...f.lanes, ...(f.ways ?? [])].flatMap((l) => segments(l, false))) {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 7) continue;
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    const at = (s: number, t: number, o = h) => up([ax + ux * s + uz * t, az + uz * s - ux * t], o);
    const n = Math.max(1, Math.round(len / 22));
    k.paint(LINE);
    for (let i = 0; i < n; i++) {
      const s = ((i + 0.5) * len) / n;
      k.face([at(s - 1.6, -0.09), at(s + 0.6, -0.09), at(s + 0.6, 0.09), at(s - 1.6, 0.09)], [0, 1, 0]);
      k.face([at(s + 0.6, -0.45), at(s + 0.6, 0.45), at(s + 1.8, 0)], [0, 1, 0]);
    }
    if (!roofed) continue;
    k.paint(LAMP);
    const m = Math.max(1, Math.round(len / 9));
    for (let i = 0; i < m; i++) {
      const q: P2 = [ax + (ux * (i + 0.5) * len) / m, az + (uz * (i + 0.5) * len) / m];
      if (lamps.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 5) || f.above?.some((r) => inside(q[0], q[1], r))) continue;
      lamps.push(q);
      k.box(q[0], q[1], ux, uz, 1.8, 0.24, top - 0.12, top - 0.03, true);
    }
  }
  if (roofed) { k.paint(CONCRETE, 0.95); for (const [x, z] of pillarsOf(f, bays)) k.box(x, z, 1, 0, 0.44, 0.44, y, top); return; }
  // Lamp posts between the rows of an open deck
  const posts: P2[] = [];
  for (const b of bays) {
    const q: P2 = [b.x + Math.sin(b.yaw) * 2.5, b.z + Math.cos(b.yaw) * 2.5];
    if (posts.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 24)) continue;
    posts.push(q);
    k.paint(CONCRETE, 0.7); k.column(q[0], q[1], 0.09, 0.06, y, y + 6, 5);
    k.paint(LAMP); k.box(q[0], q[1], Math.sin(b.yaw), Math.cos(b.yaw), 1.6, 0.25, y + 6, y + 6.12, true);
  }
}

function drawRamp(k: Kit, r: Ramp, p: CarPark): void {
  const n = r.pts.length / 3;
  const y = (i: number) => p.ground + r.pts[i * 3 + 2];
  const [left, right] = [pairs(side(r.pts, r.half)), pairs(side(r.pts, -r.half))];
  const [outer, other] = [pairs(side(r.pts, r.half + 0.18)), pairs(side(r.pts, -r.half - 0.18))];
  const wall: Paint = { color: p.parapet, glow: '#1c1912' };
  for (let i = 0; i + 1 < n; i++) {
    const [h, w] = [y(i), y(i + 1)];
    k.paint(RAMP); k.face([up(left[i], h + 0.01), up(left[i + 1], w + 0.01), up(right[i + 1], w + 0.01), up(right[i], h + 0.01)], [0, 1, 0]);
    if (Math.max(h, w) > p.ground + 0.4) { k.paint(UNDER); k.face([up(left[i], h - SLAB), up(left[i + 1], w - SLAB), up(right[i + 1], w - SLAB), up(right[i], h - SLAB)], [0, -1, 0]); }
    if (r.open) continue;
    for (const e of [1, -1]) {
      const [a, b] = e > 0 ? [left[i], left[i + 1]] : [right[i], right[i + 1]];
      const [c, d] = e > 0 ? [outer[i], outer[i + 1]] : [other[i], other[i + 1]];
      const out = [c[0] + d[0] - a[0] - b[0], 0, c[1] + d[1] - a[1] - b[1]] as const;
      const shut = cut([...a, ...b], (h + w) / 2 - p.ground, p.gaps).reduce((s, q) => s + Math.hypot(q[2] - q[0], q[3] - q[1]), 0) > Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
      const up1 = shut ? RAILING : 0.02;
      k.paint(wall); k.face([up(c, h - SLAB), up(d, w - SLAB), up(d, w + up1), up(c, h + up1)], out);
      if (!shut) continue;
      k.face([up(a, h), up(b, w), up(b, w + up1), up(a, h + up1)], [-out[0], 0, -out[2]]);
      k.face([up(a, h + up1), up(b, w + up1), up(d, w + up1), up(c, h + up1)], [0, 1, 0]);
    }
  }
  if (r.cap) { const i = r.cap === 'end' ? n - 1 : 0; const [a, b] = [left[i], right[i]]; k.paint({ color: p.accent }); k.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, b[0] - a[0], b[1] - a[1], r.half * 2, 0.2, y(i) - SLAB, y(i) + RAILING, true); }
}

/** Adds a car park to a model; what cars feel is `carParkSite` */
export function drawCarPark(k: Kit, p: CarPark): void {
  const G = p.ground;
  for (const f of p.floors) drawFloor(k, f, p);
  for (const r of p.ramps) drawRamp(k, r, p);
  for (const s of p.shells ?? []) for (const [a, b] of edges(pairs(s.ring))) {
    const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (const [lo, hi] of closedAt(mx, mz, s.y0, s.y1, p.gaps)) {
      if (s.slats) { k.paint({ color: p.accent, glow: '#1a140b' }); k.box(a[0], a[1], b[1] - a[1], a[0] - b[0], 0.45, 0.16, G + lo, G + hi, true); }
      else { k.paint(INSIDE); k.wall(b, a, G + lo, G + hi); }
    }
  }
  for (const r of p.roofs ?? []) {
    const ring = outward(pairs(r.ring));
    const hole = r.hole ? [pairs(r.hole)] : [];
    const y = G + r.y;
    k.paint({ color: r.color, glow: '#0e0d0a' }); k.slab(ring, y + 0.25, true, hole);
    for (const [a, b] of edges(ring)) k.wall(a, b, y, y + 0.25);
    for (const h of hole) for (const [a, b] of edges(h)) k.wall(b, a, y, y + 0.25);
    k.paint(UNDER); k.slab(ring, y, false, hole);
    if (!r.posts) continue;
    k.paint(CONCRETE, 0.8);
    const low = Math.max(0, ...p.floors.filter((f) => f.y < r.y).map((f) => f.y));
    for (const [a, b] of edges(ring)) { const m = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8)); for (let i = 0; i < m; i++) k.column(a[0] + ((b[0] - a[0]) * i) / m, a[1] + ((b[1] - a[1]) * i) / m, 0.1, 0.1, G + low, y, 5, false); }
  }
}

/** A car park that is a building of its own */
export function carPark(p: CarPark): Model {
  const k = new Kit(p.x, p.z);
  drawCarPark(k, p);
  const signs = p.signs?.map(({ from, to, y, text }) => letters(from, to, Math.hypot(to[0] - from[0], to[1] - from[1]) / 2, p.ground + y, text, 1, '#ffffff', 1, 0.3));
  return { near: k.arrays(), ground: p.ground, signs };
}

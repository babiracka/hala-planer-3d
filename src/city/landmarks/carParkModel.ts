import { BAY, BAY_DEPTH, baysOf, closedAt, cut, pillarsOf, RAILING, segments, side, SLAB, type CarPark, type Floor, type Ramp } from './carPark';
import { inside } from './footprints';
import { Kit, outward, type P2, type Paint } from './kit';
import type { Ring } from '../tileFormat';
import { UNDER_CLEAR } from '../underpass';
import { letters } from './facade';
import type { Model } from './model';
import { edges, up } from './parts';
import { GLOW } from '../../utils/palette';

const CONCRETE: Paint = { color: '#b9b7b1', glow: '#1c1912' };
const FLOOR: Paint = { color: '#8f9192', glow: '#2a251a', day: 0.3 };
const DECK: Paint = { color: '#7b7e80', glow: '#15130e' };
const RAMP: Paint = { color: '#66696b', glow: '#2a251a' };
const UNDER: Paint = { color: '#d2d1cc', glow: '#3a3323' };
const CEILING: Paint = { ...UNDER, day: 0.3 };
const BEAM: Paint = { color: '#b4b3ae', glow: '#2f2a1d', day: 0.25 };
const INSIDE: Paint = { color: '#c3c2bd', glow: '#332d20', day: 0.3 };
const PILLAR: Paint = { color: '#b9b7b1', glow: '#332d20', day: 0.2 };
const LINE: Paint = { color: '#e9e9e4', glow: '#3a3323' };
const LAMP: Paint = { color: '#fbf6e6', glow: GLOW.bright, day: 1 };
/** Every level has a colour of its own, on its pillars and along its walls */
const LEVELS: Paint[] = [['#3f8f86', '#12302c'], ['#d08a2e', '#3f290c'], ['#3d72b0', '#122338'], ['#b3473f', '#381513'], ['#6d9a3c', '#202e11']].map(([color, glow]) => ({ color, glow, day: 0.3 }));
/** Strokes of the digits on a grid of 2 x 4: x, y, x, y ... */
const DIGITS = ['0,0 2,0 2,4 0,4 0,0', '0,3 1,4 1,0', '0,4 2,4 2,2 0,2 0,0 2,0', '0,4 2,4 2,2 0,2 2,2 2,0 0,0', '0,4 0,2 2,2 2,4 2,0'].map((t) => t.split(' ').map((q) => q.split(',').map(Number)));
const PILLAR_HALF = 0.22;
const GLASS: Paint = { color: '#86a7b2', glow: '#6b5836', gloss: 0.85 };

const pairs = (r: Ring): P2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]] as const);

/** Painted band with the number of the level on all four sides of a pillar */
function drawLevel(k: Kit, x: number, z: number, y: number, level: number): void {
  k.paint(LEVELS[Math.abs(level) % LEVELS.length]);
  k.box(x, z, 1, 0, 2 * PILLAR_HALF + 0.03, 2 * PILLAR_HALF + 0.03, y + 1.15, y + 2.25, true);
  k.paint({ ...LINE, day: 0.5 });
  const [cell, w, off] = [0.13, 0.035, PILLAR_HALF + 0.03];
  const digit = DIGITS[Math.abs(level)] ?? [];
  // Narrower and to the side: room for the minus sign
  const [wide, shift] = level < 0 ? [0.09, 0.07] : [cell, 0];
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    // To the right of somebody who looks at this side
    const at = (u: number, v: number) => up([x + nx * off + nz * (u + shift), z + nz * off - nx * (u + shift)], y + 1.44 + v);
    if (level < 0) k.face([at(-0.28, 0.225), at(-0.17, 0.225), at(-0.17, 0.295), at(-0.28, 0.295)], [nx, 0, nz]);
    for (let i = 1; i < digit.length; i++) {
      const [[a, b], [c, d]] = [digit[i - 1], digit[i]];
      const [u0, u1, v0, v1] = [(Math.min(a, c) - 1) * wide - w, (Math.max(a, c) - 1) * wide + w, Math.min(b, d) * cell - w, Math.max(b, d) * cell + w];
      // The one slanted stroke, of the 1, is a bar like the others
      if (a !== c && b !== d) k.face([at((a - 1) * wide, b * cell - w), at((c - 1) * wide, d * cell - w), at((c - 1) * wide, d * cell + w), at((a - 1) * wide, b * cell + w)], [nx, 0, nz]);
      else k.face([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], [nx, 0, nz]);
    }
  }
}

/** Beams under the ceiling, over the pillars and across the lanes, as far as there is a ceiling */
function drawBeams(k: Kit, f: Floor, top: number, pillars: ReturnType<typeof pillarsOf>, bays: ReturnType<typeof baysOf>): void {
  const none = [...(f.above ?? []), ...(f.holes ?? []), ...(f.blocks ?? []).map((b) => b.ring)];
  const free = (x: number, z: number) => inside(x, z, f.ring) && !none.some((r) => inside(x, z, r));
  k.paint(BEAM);
  for (const [x, z] of pillars) {
    const near = bays.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
    const [s, c] = [Math.sin(near.yaw), Math.cos(near.yaw)];
    const reach = (e: number) => { let d = 0; while (d < 8 && free(x + s * e * (d + 0.5), z + c * e * (d + 0.5))) d += 0.5; return d; };
    const [a, b] = [reach(1), reach(-1)];
    k.box(x + (s * (a - b)) / 2, z + (c * (a - b)) / 2, s, c, a + b, 0.36, top - 0.3, top, true);
  }
}

function drawFloor(k: Kit, f: Floor, p: CarPark): void {
  const y = p.ground + f.y;
  const ring = outward(pairs(f.ring));
  const holes = (f.holes ?? []).map(pairs);
  const roofed = f.ceil !== undefined;
  const ys = [...new Set(p.floors.map((o) => o.y))].sort((a, b) => a - b);
  // Below the ground they count downwards from -1
  const level = p.under ? ys.indexOf(f.y) - ys.length : ys.indexOf(f.y);
  const own = LEVELS[Math.abs(level) % LEVELS.length];
  k.paint(roofed ? FLOOR : DECK); k.slab(ring, f.y > 0 ? y : y + 0.03, true, holes);
  const top = roofed ? y + f.ceil! : 0;
  // The driveways are higher than the floor they lead to: what is left of their end
  if (p.under && level === -1) { k.paint(INSIDE); for (const [a, b] of edges(ring)) k.wall(a, b, top, y + UNDER_CLEAR + 0.1); }
  if (roofed) { k.paint(CEILING); k.slab(ring, top, false, (f.above ?? []).map(pairs)); }
  if (f.y > 0 && f.edge === 'rail') { k.paint(CONCRETE); for (const [a, b] of edges(ring)) k.wall(a, b, y - SLAB - 0.15, y + 0.1); }
  for (const h of holes) { k.paint(CONCRETE); for (const [a, b] of edges(h)) k.wall(b, a, y - SLAB, y); }

  const parapet = (s: readonly [number, number, number, number]) => k.box((s[0] + s[2]) / 2, (s[1] + s[3]) / 2, s[2] - s[0], s[3] - s[1], Math.hypot(s[2] - s[0], s[3] - s[1]) + 0.1, 0.18, y, y + RAILING, true);
  k.paint({ color: p.parapet, glow: '#1c1912' });
  for (const [a, b] of edges(ring)) for (const s of cut([...a, ...b], f.y, p.gaps)) {
    if (f.edge === 'rail') parapet(s);
    else if (f.edge === 'wall') {
      k.paint(own); k.wall([s[2], s[3]], [s[0], s[1]], y, y + 0.9);
      k.paint(INSIDE); k.wall([s[2], s[3]], [s[0], s[1]], y + 0.9, roofed ? top : y + 3);
    }
  }
  k.paint({ color: p.accent, glow: '#1c1912' });
  for (const h of f.holes ?? []) for (const e of segments(h, true)) for (const s of cut(e, f.y, p.gaps)) parapet(s);

  for (const b of f.blocks ?? []) {
    const r = pairs(b.ring);
    k.paint({ color: b.color, glow: '#14120f', day: roofed ? 0.25 : 0 }); k.block(r, y, y + b.h - (b.glass ? 0.4 : 0));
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
  const line: Paint = { ...LINE, day: roofed ? 0.3 : 0 };
  k.paint(line);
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
    k.paint(line);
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
  k.paint(LAMP);
  for (let i = 0; i < (f.lamps?.length ?? 0); i += 2) k.box(f.lamps![i], f.lamps![i + 1], 1, 0, 2.4, 0.3, top - 0.12, top - 0.03, true);
  if (roofed) {
    const pillars = pillarsOf(f, bays);
    k.paint(PILLAR); for (const [x, z] of pillars) k.box(x, z, 1, 0, 2 * PILLAR_HALF, 2 * PILLAR_HALF, y, top);
    for (const [x, z] of pillars) drawLevel(k, x, z, y, level);
    drawBeams(k, f, top, pillars, bays);
    return;
  }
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

/** Lines along both sides of a ramp; arrows on a one-way one, a broken line down the middle of a wide one */
function drawRampLines(k: Kit, r: Ramp, ground: number, day: number): void {
  const LIFT = 0.03;
  k.paint({ ...LINE, day });
  const strip = (from: number, to: number) => {
    const [a, b] = [pairs(side(r.pts, from)), pairs(side(r.pts, to))];
    const y = (i: number) => ground + r.pts[i * 3 + 2] + LIFT;
    for (let i = 0; i + 1 < a.length; i++) k.face([up(a[i], y(i)), up(a[i + 1], y(i + 1)), up(b[i + 1], y(i + 1)), up(b[i], y(i))], [0, 1, 0]);
  };
  strip(r.half - 0.3, r.half - 0.18); strip(-r.half + 0.18, -r.half + 0.3);
  const wide = r.half > 3;
  let left = wide ? 1 : 4;
  for (let i = 3; i < r.pts.length; i += 3) {
    const [ax, az, ay, bx, bz, by] = r.pts.slice(i - 3, i + 3);
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.1) continue;
    const at = (s: number, t: number) => up([ax + ((bx - ax) * s + (bz - az) * t) / len, az + ((bz - az) * s - (bx - ax) * t) / len], ground + ay + ((by - ay) * s) / len + LIFT);
    const size = wide ? 1.2 : 1.7;
    for (; left < len; left += wide ? 3 : 9) {
      // Never over a bend, where it would leave the surface
      const s = Math.max(0, Math.min(left, len - size));
      if (len < size) continue;
      if (wide) k.face([at(s, -0.06), at(s, 0.06), at(s + size, 0.06), at(s + size, -0.06)], [0, 1, 0]);
      else for (const e of [-1, 1]) k.face([at(s, e * 0.8), at(s + 0.5, e * 0.8), at(s + size, 0), at(s + size - 0.5, 0)], [0, 1, 0]);
    }
    left -= len;
  }
}

function drawRamp(k: Kit, r: Ramp, p: CarPark): void {
  const n = r.pts.length / 3;
  const y = (i: number) => p.ground + r.pts[i * 3 + 2];
  const [left, right] = [pairs(side(r.pts, r.half)), pairs(side(r.pts, -r.half))];
  const [outer, other] = [pairs(side(r.pts, r.half + 0.18)), pairs(side(r.pts, -r.half - 0.18))];
  const mid = Math.floor(n / 2) * 3;
  // Under lamps only where something is above it
  const day = p.floors.some((f) => f.y > r.pts[mid + 2] && inside(r.pts[mid], r.pts[mid + 1], f.ring)) || p.roofs?.some((o) => inside(r.pts[mid], r.pts[mid + 1], o.ring)) ? 0.25 : 0;
  const wall: Paint = { color: p.parapet, glow: '#1c1912', day: day / 2 };
  for (let i = 0; i + 1 < n; i++) {
    const [h, w] = [y(i), y(i + 1)];
    k.paint({ ...RAMP, day }); k.face([up(left[i], h + 0.01), up(left[i + 1], w + 0.01), up(right[i + 1], w + 0.01), up(right[i], h + 0.01)], [0, 1, 0]);
    if (p.under || Math.max(h, w) > p.ground + 0.4) { k.paint({ ...UNDER, day }); k.face([up(left[i], h - SLAB), up(left[i + 1], w - SLAB), up(right[i + 1], w - SLAB), up(right[i], h - SLAB)], [0, -1, 0]); }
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
  if (!r.open) drawRampLines(k, r, p.ground, day);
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
    k.paint({ ...UNDER, day: 0.2 }); k.slab(ring, y, false, hole);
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

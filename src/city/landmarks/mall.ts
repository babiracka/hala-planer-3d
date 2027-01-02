import type { CarPark } from './carPark';
import { drawCarPark } from './carParkModel';
import { inside } from './footprints';
import { letters } from './facade';
import { Kit, noise, outward, type P2, type Paint } from './kit';
import type { Model, Sign } from './model';
import { axis, edges, up } from './parts';
import type { Ring } from '../tileFormat';
import { GLOW } from '../../utils/palette';

/**
 * Kit for shopping centres: a glass shop floor under a lit band, clad upper walls, tall glass entrances with a
 * canopy, delivery gates where nobody looks, and a roof with skylights and machines. malls.ts says where what goes.
 */
export interface Entrance { at: P2; width: number; height: number; sign?: string; /** Height of the letters */ letter?: number }
export interface MallSpec {
  ground: number;
  outline: Ring;
  /** Heights above the ground: head of the shop floor, top of the walls */
  shop: number;
  top: number;
  /** Colours of the cladding, picked panel by panel; `accent` = fins, frames of the entrances and the band */
  cladding: readonly string[];
  accent: string;
  sign: string;
  panel: { w: number; h: number };
  /** Share of upper wall that is glass, in bands of several panels */
  glazed: number;
  /** Distance between upright fins (m), 0 = none */
  fins: number;
  entrances: readonly Entrance[];
  /** Delivery gates and driveways: the nearest wall gets a dark gate */
  gates?: readonly P2[];
  /** Middle lines of the glass roofs and how wide these are */
  skylights: ReadonlyArray<readonly [P2, P2, number]>;
  /** Set-back floors on top */
  upper?: ReadonlyArray<{ ring: Ring; from: number; to: number }>;
  /** The car park inside and on the roof (carParks.ts), and the ways into it through the walls */
  park?: CarPark;
  portals?: readonly Portal[];
}
/** Opening in the outer wall: its middle, width, foot and head above the ground */
export interface Portal { at: P2; width: number; y0: number; y1: number; sign?: string }

const GLASS: Paint = { color: '#5f7680', glow: GLOW.warm, gloss: 0.75 };
const TALL: Paint = { color: '#6d8791', glow: GLOW.bright, gloss: 0.85 };
const FRAME: Paint = { color: '#33373a' };
const PLINTH: Paint = { color: '#6b6a67' };
const DOOR: Paint = { color: '#262a2d', glow: '#8a7450', gloss: 0.5 };
const ROOF: Paint = { color: '#83868a' };
const MACHINE: Paint = { color: '#b3b8bb' };
const LIT: Paint = { color: '#f1ead8', glow: GLOW.bright };

export const pairs = (r: Ring): P2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]] as const);

/** Beyond this from any entrance the wall has no shop windows (m) */
const BUSY = 70;

/** The wall nearest to a point, long enough for something `width` metres wide where there is one */
function wallAt(walls: ReadonlyArray<readonly [P2, P2]>, p: P2, width: number): { a: P2; b: P2; s: number } {
  let best = { a: walls[0][0], b: walls[0][1], s: 0 };
  let least = Infinity;
  for (const [a, b] of walls) {
    const l = axis(a, b);
    if (l.length < 1) continue;
    const m = Math.min(width / 2 + 0.3, l.length / 2);
    const s = Math.max(m, Math.min(l.length - m, l.of(p)[0]));
    const q = l.at(s);
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]) + Math.max(0, width - l.length) * 2;
    if (d < least) { least = d; best = { a, b, s }; }
  }
  return best;
}

function cladding(k: Kit, a: P2, b: P2, y0: number, y1: number, s: MallSpec, seed: number): void {
  const l = axis(a, b);
  const n = Math.max(1, Math.round(l.length / s.panel.w));
  const rows = Math.max(1, Math.round((y1 - y0) / s.panel.h));
  const w = l.length / n;
  const h = (y1 - y0) / rows;
  for (let i = 0; i < n; i++) {
    const [p, q] = [l.at(i * w), l.at((i + 1) * w)];
    // Whole groups of panels are glass, all the way up but for the top row
    const glass = l.length > s.panel.w * 3 && noise(Math.floor(i / 4) + 1, seed) < s.glazed;
    if (glass) {
      const top = rows > 1 ? y1 - h : y1 - 0.5;
      const [c, d] = [l.at(i * w, -0.15), l.at((i + 1) * w, -0.15)];
      for (let y = y0, j = 0; y < top - 0.1; y += 3, j++) {
        const e = Math.min(top, y + 3);
        k.paint(GLASS, 0.85 + 0.3 * noise(i, seed + j), noise(i * 3.1, seed + j) < 0.55 ? 0.7 : 0.05);
        k.wall(c, d, y, e - 0.12);
        k.paint(FRAME); k.wall(c, d, e - 0.12, e);
      }
      k.paint(FRAME); k.bar(up(l.at(i * w, -0.08), y0), up(l.at(i * w, -0.08), top), 0.12);
      k.paint({ color: s.cladding[0], glow: '#14120f' }); k.wall(p, q, top, y1);
      k.paint(FRAME, 0.8); k.face([up(p, top), up(q, top), up(d, top), up(c, top)], [0, -1, 0]);
      continue;
    }
    for (let j = 0; j < rows; j++) {
      const t = noise(i * 1.7 + j * 5.3, seed);
      k.paint({ color: s.cladding[Math.floor(t * s.cladding.length)], glow: '#14120f' }, 0.95 + 0.08 * noise(j, i + seed));
      k.wall(p, q, y0 + j * h, y0 + (j + 1) * h);
    }
  }
  if (!s.fins || l.length < s.fins) return;
  const f = Math.round(l.length / s.fins);
  k.paint({ color: s.accent, glow: '#1a140b', gloss: 0.2 });
  for (let i = 0; i < f; i++) { const c = l.at(((i + 0.5) * l.length) / f, 0.2); k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], 0.16, 0.4, y0 + 0.2, y1 - 0.3, true); }
}

export function entrance(k: Kit, a: P2, b: P2, s: number, y: number, e: Entrance, accent: Paint, wall: string, roof: number): void {
  const l = axis(a, b);
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const w = Math.min(e.width, l.length - 0.4);
  const [s0, s1] = [s - w / 2, s + w / 2];
  const out = 0.7;
  // Glass box in a frame that stands out of the wall
  for (const m of [s0, s1]) { const c = l.at(m, 0.35); k.paint(accent); k.box(c[0], c[1], dx, dz, 0.5, 1.1, y, y + e.height); }
  const top = l.at(s, 0.35);
  k.paint(accent); k.box(top[0], top[1], dx, dz, w + 0.5, 1.1, y + e.height, y + e.height + 0.7, true);
  const n = Math.max(2, Math.round(w / 2));
  const rows = Math.max(1, Math.round((e.height - 3) / 2.4));
  for (let i = 0; i < n; i++) {
    const [p, q] = [l.at(s0 + (i * w) / n, out), l.at(s0 + ((i + 1) * w) / n, out)];
    k.paint(DOOR); k.wall(p, q, y, y + 2.7);
    for (let j = 0; j < rows; j++) {
      const h = (e.height - 3) / rows;
      k.paint(TALL, 0.9 + 0.2 * noise(i, j + s), 0.65 + 0.35 * noise(j, i));
      k.wall(p, q, y + 3 + j * h, y + 3 + (j + 1) * h - 0.1);
      k.paint(FRAME); k.wall(p, q, y + 3 + (j + 1) * h - 0.1, y + 3 + (j + 1) * h);
    }
    k.paint(FRAME); k.wall(p, q, y + 2.7, y + 3);
    k.bar(up(l.at(s0 + (i * w) / n, out + 0.04), y), up(l.at(s0 + (i * w) / n, out + 0.04), y + e.height), 0.1);
  }
  if (e.sign) { // no glass behind the letters
    k.paint({ color: wall, glow: '#14120f' }); k.wall(l.at(s0, 0.03), l.at(s1, 0.03), y + e.height + 0.7, Math.max(y + e.height + 0.7, roof - 0.4));
  }
  // Canopy, lit from below
  const c = l.at(s, out + 1.5);
  k.paint(accent); k.box(c[0], c[1], dx, dz, w + 1.6, 3, y + 3.1, y + 3.4);
  const [g, h] = [l.at(s0 - 0.8, out), l.at(s1 + 0.8, out)];
  const [u, v] = [l.at(s0 - 0.8, out + 3), l.at(s1 + 0.8, out + 3)];
  k.paint(LIT); k.face([up(g, y + 3.1), up(h, y + 3.1), up(v, y + 3.1), up(u, y + 3.1)], [0, -1, 0]);
}

/** Ridge of glass along a line on the roof */
function skylight(k: Kit, a: P2, b: P2, width: number, y: number): void {
  const l = axis(a, b);
  const n = Math.max(1, Math.round(l.length / 3));
  const half = width / 2;
  const [foot, ridge] = [y + 0.7, y + 0.7 + width * 0.22];
  k.paint({ color: '#c9cdcf' });
  const m = l.at(l.length / 2);
  k.box(m[0], m[1], b[0] - a[0], b[1] - a[1], l.length + 0.4, width + 0.4, y, foot);
  for (let i = 0; i < n; i++) {
    const [s, t] = [(i * l.length) / n + 0.08, ((i + 1) * l.length) / n - 0.08];
    for (const e of [-1, 1]) {
      k.paint({ color: '#86a7b2', glow: '#6b5836', gloss: 0.85 }, 0.9 + 0.2 * noise(i, e));
      k.face([up(l.at(s, e * half), foot + 0.03), up(l.at(t, e * half), foot + 0.03), up(l.at(t), ridge), up(l.at(s), ridge)], [0, 1, 0]);
    }
  }
  k.paint(TALL);
  for (const [s, o] of [[0, l.length], [l.length, 0]]) { const [p, q] = [l.at(s), l.at(o)]; k.face([up(l.at(s, -half), foot), up(l.at(s, half), foot), up(p, ridge)], [p[0] - q[0], 0, p[1] - q[1]]); }
}

/** Machines on the flat roof, clear of its edge, the skylights and whatever else stands there */
function machines(k: Kit, s: MallSpec, y: number, taken: readonly Ring[]): void {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, z] of pairs(s.outline)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const free = (x: number, z: number) => [-7, 0, 7].every((i) => [-7, 0, 7].every((j) => inside(x + i, z + j, s.outline) && !s.upper?.some((u) => inside(x + i, z + j, u.ring)) && !taken.some((r) => inside(x + i, z + j, r))))
    && !s.skylights.some(([a, b, w]) => { const l = axis(a, b); const [p, t] = l.of([x, z]); return p > -8 && p < l.length + 8 && Math.abs(t) < w / 2 + 7; });
  const turn = axis(s.skylights[0][0], s.skylights[0][1]);
  const [dx, dz] = [turn.at(1)[0] - turn.at(0)[0], turn.at(1)[1] - turn.at(0)[1]];
  for (let x = x0; x < x1; x += 17) for (let z = z0; z < z1; z += 17) {
    const t = noise(x, z);
    const [px, pz] = [x + 6 * noise(z, x), z + 6 * t];
    if (t > 0.62 || !free(px, pz)) continue;
    const [l, w, h] = [3 + 5 * noise(px), 2 + 1.5 * noise(pz), 1.4 + 1.2 * t];
    k.paint(MACHINE, 0.85 + 0.25 * noise(px, 2)); k.box(px, pz, dx, dz, l, w, y, y + h);
    // Fans on top, or a duct that runs along
    if (t < 0.35) { k.paint(FRAME); for (const e of [-0.25, 0.25]) k.column(px + dx * l * e, pz + dz * l * e, 0.6, 0.6, y + h, y + h + 0.25, 8); }
    else { k.paint(MACHINE, 1.1); k.box(px + dx * (l / 2 + 2.5), pz + dz * (l / 2 + 2.5), dx, dz, 5, 0.9, y + 0.4, y + 1.1); }
  }
}

/** Cuts a wall at the portals in it: pieces from s0 to s1 metres, with the heights that stay open */
function pieces(a: P2, b: P2, portals: readonly Portal[]): Array<{ a: P2; b: P2; open?: Portal }> {
  const l = axis(a, b);
  const holes = portals.map((p) => ({ p, at: l.of(p.at) })).filter(({ at }) => Math.abs(at[1]) < 1.2)
    .map(({ p, at }) => ({ p, s0: Math.max(0, at[0] - p.width / 2), s1: Math.min(l.length, at[0] + p.width / 2) })).filter((h) => h.s1 - h.s0 > 0.05).sort((p, q) => p.s0 - q.s0);
  const out: Array<{ a: P2; b: P2; open?: Portal }> = [];
  let s = 0;
  for (const h of holes) {
    if (h.s0 - s > 0.02) out.push({ a: l.at(s), b: l.at(h.s0) });
    out.push({ a: l.at(h.s0), b: l.at(h.s1), open: h.p });
    s = h.s1;
  }
  if (l.length - s > 0.02) out.push({ a: l.at(s), b: l.at(l.length) });
  return out;
}

export function mall(s: MallSpec, x: number, z: number): Model {
  const G = s.ground;
  const k = new Kit(x, z);
  const accent: Paint = { color: s.accent, glow: '#1a140b', gloss: 0.2 };
  const walls = edges(pairs(s.outline));
  const signs: Sign[] = [];
  walls.forEach((w, i) => pieces(w[0], w[1], s.portals ?? []).forEach(({ a, b, open }) => {
    const l = axis(a, b);
    if (l.length < 0.02) return;
    const m = l.at(l.length / 2);
    const busy = s.entrances.some((e) => Math.hypot(e.at[0] - m[0], e.at[1] - m[1]) < BUSY + l.length / 2);
    const roofY = G + s.top;
    const [y0, y1] = open ? [open.y0, open.y1] : [0, 0];
    if (!y0) {
      if (!open) { k.paint(PLINTH); k.wall(a, b, G - 1.2, G + 0.35); }
      if (open) {
        k.paint(accent); k.wall(a, b, G + y1, G + Math.max(y1, s.shop));
        // Once, though the way in may cross a bend of the wall
        const [at] = l.of(open.at);
        if (open.sign && at >= 0 && at < l.length) signs.push(letters(a, b, at, G + Math.max(y1, s.shop) + 0.7, open.sign, 1, s.sign, 1, 0.3));
      }
      else if (busy) {
        k.windows(a, b, G + 0.35, G + s.shop - 0.7, FRAME, { bay: 5, w: 4.6, y0: G + 0.5, y1: G + s.shop - 1, glass: GLASS, frame: FRAME, bars: [3, 1], lit: 0.9, deep: 0.35 }, i);
        k.paint({ color: s.accent, glow: '#5a4522' }); k.wall(a, b, G + s.shop - 0.7, G + s.shop);
      } else cladding(k, a, b, G + 0.35, G + s.shop, { ...s, glazed: 0, fins: 0 }, i + 0.5);
      cladding(k, a, b, G + Math.max(y1, s.shop), roofY - 0.4, busy ? s : { ...s, glazed: s.glazed * 0.3 }, i);
    } else {
      cladding(k, a, b, G + 0.35, G + y0, { ...s, glazed: 0, fins: 0 }, i);
      if (y1 < s.top - 1) cladding(k, a, b, G + y1, roofY - 0.4, { ...s, glazed: 0, fins: 0 }, i);
    }
    if (y1 > s.top) return;
    // Coping and the inner side of the parapet
    const [c, d, e, f] = [l.at(0, 0.15), l.at(l.length, 0.15), l.at(0, -0.4), l.at(l.length, -0.4)];
    k.paint(accent); k.wall(c, d, roofY - 0.4, roofY); k.face([up(c, roofY), up(d, roofY), up(f, roofY), up(e, roofY)], [0, 1, 0]);
    k.face([up(a, roofY - 0.4), up(b, roofY - 0.4), up(d, roofY - 0.4), up(c, roofY - 0.4)], [0, -1, 0]);
    k.paint(ROOF, 0.9); k.wall(f, e, roofY - 1, roofY);
  }));
  const flat = G + s.top - 0.9;
  const onRoof = s.park?.floors.filter((f) => f.ceil === undefined).map((f) => f.ring) ?? [];
  k.paint(ROOF); k.slab(outward(pairs(s.outline)), flat, true, onRoof.map(pairs));

  for (const e of s.entrances) {
    const w = wallAt(walls, e.at, e.width);
    entrance(k, w.a, w.b, w.s, G, e, accent, s.cladding[0], G + s.top);
    if (e.sign) signs.push(letters(w.a, w.b, w.s, G + e.height + 0.7 + (e.letter ?? 1.6) * 0.75, e.sign, e.letter ?? 1.6, s.sign, 1, 0.95));
  }
  for (const p of s.gates ?? []) {
    const { a, b, s: at } = wallAt(walls, p, 6);
    const l = axis(a, b);
    const wide = Math.min(6, l.length);
    const c = l.at(at, 0.1);
    k.paint(PLINTH); k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], wide, 0.6, G - 0.6, G + 5);
    for (let i = 0; i < 8; i++) { k.paint({ color: '#7f868b' }, i % 2 ? 0.82 : 1); k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], wide - 0.9, 0.8, G - 0.5 + i * 0.62, G + 0.12 + i * 0.62); }
  }
  for (const [a, b, w] of s.skylights) skylight(k, a, b, w, flat);
  if (s.skylights.length) machines(k, s, flat, onRoof);
  for (const u of s.upper ?? []) {
    const r = pairs(u.ring);
    edges(r).forEach(([a, b], i) => { cladding(k, a, b, G + u.from - 1, G + u.to - 0.4, { ...s, glazed: s.glazed * 1.5 }, i + 40); k.paint(accent); k.wall(a, b, G + u.to - 0.4, G + u.to); });
    k.paint(ROOF, 1.05); k.slab(r, G + u.to);
  }
  if (s.park) drawCarPark(k, s.park);
  return { near: k.arrays(), ground: G, signs };
}

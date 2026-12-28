import { centre, Kit, lerp, noise, outward, resample, type Openings, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { between, OLYMPIC, olympicColumns, olympicFence, shift, stations } from './plans';
import type { Ring } from '../tileFormat';
import { GLOW } from '../../utils/palette';

/**
 * Stadion Olimpijski (1928, Richard Konwiarz): a brick gallery with arches around the whole stadium, the clock tower
 * in the east, a white membrane roof over the western stand and four lattice masts leaning in. Outlines and heights from
 * OpenStreetMap, the rest from photographs.
 */
const { ground: G, field: F } = OLYMPIC;
const BRICK: Paint = { color: '#a3705d' };
const DARK_BRICK: Paint = { color: '#80584a' };
const CONCRETE: Paint = { color: '#b1aea6' };
const WHITE: Paint = { color: '#e9e7e0' };
const STEEL: Paint = { color: '#b9c0c4' };
const GLASS: Paint = { color: '#2e3a42', glow: GLOW.warm, gloss: 0.6 };
const TOP = G + 8.6;
const MAST = 67;

const pairs = (r: Ring): P2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]] as const);
const line = (r: Ring, n: number, smooth = false) => resample(pairs(r), n, false, smooth);

export function olympic(far: boolean): Model {
  const k = new Kit(OLYMPIC.x, OLYMPIC.z);
  for (const [x, z] of OLYMPIC.masts) mast(k, x, z, far);
  if (far) { tower(k); return { near: k.arrays(), ground: G }; }

  // --- gallery: brick wall with arched windows, brick piers inside, one flat roof over both
  const arch: Openings = { bay: 5.5, w: 2.4, y0: G + 2.6, y1: G + 6.6, rise: 1.2, deep: 0.5, glass: { color: '#3a2f2a', glow: '#c98a4a' }, lit: 0.3, frame: DARK_BRICK, bars: [3, 3] };
  const upper: Openings = { bay: 11, w: 2.4, y0: G + 5.4, y1: G + 6.9, deep: 0.25, glass: GLASS, lit: 0.5, frame: WHITE, bars: [3, 1] };
  const lower: Openings = { bay: 5.5, w: 1.9, y0: G + 0.3, y1: G + 3.2, deep: 0.3, glass: GLASS, lit: 0.6, frame: WHITE, bars: [2, 2] };
  OLYMPIC.walls.forEach((w, n) => {
    const p = pairs(w);
    const inner = pairs(shift(w, 7));
    for (let i = 0; i + 1 < p.length; i++) {
      // The gallery is on the left of the line, so the street is on its right
      if (n < 4) {
        k.windows(p[i], p[i + 1], G - 1, G + 4.3, BRICK, lower, i);
        k.windows(p[i], p[i + 1], G + 4.3, TOP, BRICK, upper, i + 9);
      } else {
        k.paint(DARK_BRICK);
        k.wall(p[i], p[i + 1], G - 1, G + 1);
        k.windows(p[i], p[i + 1], G + 1, TOP, BRICK, arch, i);
      }
      k.paint(BRICK, 0.8);
      k.wall(p[i + 1], p[i], G - 1, TOP);
      const quad = [p[i], p[i + 1], inner[i + 1], inner[i]];
      k.paint({ color: '#77736c' });
      k.face(quad.map(([x, z]) => [x, TOP + 0.35, z] as const), [0, 1, 0]);
      k.paint(CONCRETE, 0.7);
      k.face(quad.map(([x, z]) => [x, TOP - 0.45, z] as const), [0, -1, 0]);
      k.paint(CONCRETE);
      k.wall(p[i], p[i + 1], TOP, TOP + 0.35);
      k.wall(inner[i + 1], inner[i], TOP - 0.45, TOP + 0.35);
    }
    for (const j of [0, p.length - 1]) { k.paint(BRICK); const [a, b] = [p[j], inner[j]]; k.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, b[0] - a[0], b[1] - a[1], 7, 0.5, G - 1, TOP); }
  });
  const piers = OLYMPIC.walls.reduce((n, w) => n + stations(shift(w, 6.5), 5.5).length, 0);
  olympicColumns().forEach(([x, z], i) => {
    if (i < piers) { k.paint(BRICK); k.box(x, z, 1, 0.1, 0.9, 0.9, G - 1.5, TOP - 0.4); return; }
    k.paint(WHITE);
    k.column(x, z, 0.28, 0.28, G - 0.5, G + 4.7, 8, false);
  });

  // --- stands
  const stand = ([foot, rear]: Ring[], n: number, rows: number, y0: number, y1: number, seat: (i: number, r: number) => string) => {
    const [a, b] = [line(foot, n + 1, true), line(rear, n + 1, true)];
    const at = (i: number, t: number, y: number): P3 => [lerp(a[i][0], b[i][0], t), y, lerp(a[i][1], b[i][1], t)];
    for (let i = 0; i < n; i++) {
      const to: P3 = [a[i][0] - b[i][0], 0, a[i][1] - b[i][1]];
      for (let r = 0; r < rows; r++) {
        const [s, t] = [r / rows, (r + 1) / rows];
        const [y, below] = [lerp(y0, y1, s), r ? lerp(y0, y1, (r - 1) / rows) : F - 0.5];
        const aisle = i % 7 === 3;
        k.paint(aisle ? CONCRETE : { color: seat(i, r) }, 0.93 + 0.12 * noise(i, r));
        k.face([at(i, s, y), at(i + 1, s, y), at(i + 1, t, y), at(i, t, y)], [0, 1, 0]);
        // From the pitch mostly this is seen: the backs of the seats
        k.paint(aisle ? CONCRETE : { color: seat(i, r) }, 0.8);
        k.face([at(i, s, below), at(i + 1, s, below), at(i + 1, s, y), at(i, s, y)], to);
      }
      k.paint(CONCRETE, 0.85);
      k.face([at(i, 1, F - 1), at(i + 1, 1, F - 1), at(i + 1, 1, y1), at(i, 1, y1)], [-to[0], 0, -to[2]]);
    }
    for (const i of [0, n]) {
      const side: P3 = i ? [b[n][0] - b[n - 1][0], 0, b[n][1] - b[n - 1][1]] : [b[0][0] - b[1][0], 0, b[0][1] - b[1][1]];
      k.paint(CONCRETE, 0.8);
      k.face([at(i, 0, F - 1), at(i, 1, F - 1), at(i, 1, y1), at(i, 0, y0)], side);
    }
    return at;
  };
  stand(OLYMPIC.west, 70, 20, F + 1.4, G + 10.6, (i, r) => (r + 3 * noise(i >> 2, 7) < 11 ? '#dda722' : '#ad2a2c'));
  // Red and yellow, the colours of Sparta
  const east = stand(OLYMPIC.east, 63, 13, F + 1, G + 5.4, (i) => (Math.floor(i / 7) % 2 ? '#c2272d' : '#e8b921'));

  // --- roof: arched white membrane between steel ribs, on columns behind the stand
  const bays = 20;
  const cut = 4;
  const [rear, front] = [line(OLYMPIC.roof[0], bays * cut + 1, true), line(OLYMPIC.roof[1], bays * cut + 1, true)];
  const sag = (i: number) => 1.5 * Math.sin(((i % cut) / cut) * Math.PI);
  const eave = (i: number, t: number): P3 => [lerp(rear[i][0], front[i][0], t), G + 13.2 + t * 2.6 + sag(i) * (0.4 + 0.6 * t), lerp(rear[i][1], front[i][1], t)];
  for (let i = 0; i < bays * cut; i++) for (let j = 0; j < 2; j++) {
    const quad = [eave(i, j / 2), eave(i + 1, j / 2), eave(i + 1, (j + 1) / 2), eave(i, (j + 1) / 2)];
    k.paint({ color: '#f3f2ee', glow: '#5a646c' });
    k.face(quad, [0, 1, 0]);
    k.paint({ color: '#d5d6d4', glow: '#a8adb0' });
    k.face(quad.map(([x, y, z]) => [x, y - 0.25, z] as const), [0, -1, 0], true);
  }
  for (let i = 0; i <= bays * cut; i += cut) {
    k.paint(STEEL);
    k.bar(eave(i, 0), eave(i, 1), 0.35);
    const foot = eave(i, 0.12);
    const seat = eave(i, 0.5);
    k.bar([foot[0], G - 0.5, foot[2]], foot, 0.45);
    k.bar([foot[0], G + 9.5, foot[2]], seat, 0.25);
  }
  // Floodlights under the front edge
  for (let i = 2; i < bays * cut; i += cut) { const e = eave(i, 0.97); k.paint({ color: '#e8ecee', glow: GLOW.bright }); k.box(e[0], e[2], front[i + 1][0] - front[i - 1][0], front[i + 1][1] - front[i - 1][1], 1.6, 0.5, e[1] - 0.6, e[1] - 0.15, true); }

  // --- boards around the track
  for (const run of olympicFence()) {
    const p = pairs(run);
    for (let i = 0; i + 1 < p.length; i++) { k.paint({ color: ['#f1f1ee', '#e7c22e', '#f1f1ee', '#b92b2f'][i % 4] }); k.sheet([[p[i][0], F - 0.4, p[i][1]], [p[i + 1][0], F - 0.4, p[i + 1][1]], [p[i + 1][0], F + 1.15, p[i + 1][1]], [p[i][0], F + 1.15, p[i][1]]], [p[i + 1][1] - p[i][1], 0, p[i][0] - p[i + 1][0]]); }
  }

  // --- tower and gates
  tower(k);
  k.paint(BRICK);
  k.block(pairs(OLYMPIC.towerBase), G - 1, G + 8.8, { color: '#77736c' });
  const gate = pairs(OLYMPIC.northGate);
  facade(k, gate, G + 10.4, BRICK, { ...arch, bay: 3.2, w: 2, y0: G + 5.6, y1: G + 9, rise: 1 });
  for (const s of OLYMPIC.gateSides) facade(k, pairs(s), G + 8.6, BRICK, { ...arch, bay: 3 });
  // Archway in the north gate, closed with a wooden door
  const [gx, gz] = [-10201.05, -1370.55];
  k.paint({ color: '#3a2a20' });
  k.face([[gx - 0.12, G - 0.5, gz - 1.9], [gx - 0.12, G - 0.5, gz + 1.9], [gx - 0.12, G + 3.4, gz + 1.9], [gx - 0.12, G + 4.7, gz + 1.1], [gx - 0.12, G + 5.1, gz], [gx - 0.12, G + 4.7, gz - 1.1], [gx - 0.12, G + 3.4, gz - 1.9]], [-1, 0, 0]);

  // --- south front: white middle block with a screen towards the track, halls and canopies left and right
  gateHouse(k);
  for (const h of OLYMPIC.halls) facade(k, pairs(h), G + 7.2, WHITE, { bay: 3, w: 1.8, y0: G + 0.8, y1: G + 3.4, deep: 0.25, glass: GLASS, lit: 0.5 });
  for (const c of OLYMPIC.canopies) { k.paint(WHITE); k.block(pairs(c), G + 4.7, G + 5.6, { color: '#8a8984' }); k.paint(CONCRETE, 0.8); k.slab(pairs(c), G + 4.7, false); }
  for (const arcs of OLYMPIC.colonnade) for (const c of arcs) {
    const p = pairs(between(shift(c, 2.1), shift(c, -2.1)));
    k.paint(WHITE);
    k.block(p, G + 4.7, G + 5.6, { color: '#8a8984' });
    k.paint(CONCRETE, 0.8);
    k.slab(p, G + 4.7, false);
  }
  const [cx, cz] = centre(pairs(OLYMPIC.middle));
  k.paint(STEEL, 0.6);
  k.box(cx - 5.6, cz + 0.4, -0.13, 0.99, 13, 0.8, G + 10.7, G + 18.2, true);
  k.paint({ color: '#10161c', glow: '#3f7fd0' });
  k.box(cx - 6.05, cz + 0.45, -0.13, 0.99, 12.2, 0.1, G + 11.1, G + 17.8);

  const [p, q, m] = [east(27, 0.55, 0), east(36, 0.55, 0), east(31, 0.55, lerp(F + 1, G + 5.4, 0.55) + 0.75)];
  const l = Math.hypot(q[0] - p[0], q[2] - p[2]);
  return {
    near: k.arrays(), ground: G,
    signs: [
      { text: 'SPARTA', at: m, along: [(p[0] - q[0]) / l, (p[2] - q[2]) / l], tilt: 1.23, height: 9, color: '#ffffff', glow: 0.2 },
      { text: 'STADION OLIMPIJSKI', at: [-9920.6, G + 9.75, -1406.95], along: [-0.126, -0.992], height: 0.7, color: '#3c3c3a', glow: 0.1 },
    ],
  };
}

/** Middle block of the south front, with the gateway through it, a balcony and slit windows over that */
function gateHouse(k: Kit): void {
  const [ax, az, bx, bz] = OLYMPIC.gate.pts;
  const l = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
  const w = OLYMPIC.gate.half + 0.2;
  const [roof, top] = [G + OLYMPIC.gate.height, G + 10.7];
  const slits: Openings = { bay: 1.7, w: 0.8, y0: G + 5.4, y1: G + 9, deep: 0.35, glass: GLASS, lit: 0.6, bars: [1, 2] };
  const side: Openings = { bay: 3.4, w: 1.4, y0: G + 6.6, y1: G + 8, deep: 0.2, glass: GLASS, lit: 0.5 };
  const o = outward(pairs(OLYMPIC.middle));
  const mouths: P2[][] = [];
  o.forEach((a, i) => {
    const b = o[(i + 1) % o.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [dx, dz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    if (Math.abs(dx * ux + dz * uz) > 0.5) { k.windows(a, b, G - 1, top, WHITE, side, i); return; }
    // Where the axis of the gateway meets this wall
    const m = ((a[0] - ax) * uz - (a[1] - az) * ux) / (ux * dz - uz * dx);
    const at = (t: number): P2 => [a[0] + dx * t, a[1] + dz * t];
    k.paint(WHITE);
    k.wall(a, at(m - w), G - 1, roof);
    k.wall(at(m + w), b, G - 1, roof);
    k.windows(a, b, roof, top, WHITE, slits, i);
    mouths.push([at(m - w), at(m + w)]);
    k.paint(CONCRETE);
    const mid = at(m);
    k.box(mid[0] + dz * 0.6, mid[1] - dx * 0.6, dx, dz, 2 * w + 0.6, 1.2, roof + 0.15, roof + 0.4, true);
    k.paint(STEEL, 0.8);
    k.bar([mid[0] + dz * 1.15 - dx * w, roof + 1.4, mid[1] - dx * 1.15 - dz * w], [mid[0] + dz * 1.15 + dx * w, roof + 1.4, mid[1] - dx * 1.15 + dz * w], 0.08);
    for (let j = -4; j <= 4; j++) { const [px, pz] = [mid[0] + dz * 1.15 + (dx * w * j) / 4, mid[1] - dx * 1.15 + (dz * w * j) / 4]; k.bar([px, roof + 0.4, pz], [px, roof + 1.4, pz], 0.05); }
  });
  const [[a, b], [c, d]] = mouths;
  const y = (p: P2, h: number): P3 => [p[0], h, p[1]];
  k.paint(WHITE, 0.7);
  k.sheet([y(b, G - 0.5), y(c, G - 0.5), y(c, roof), y(b, roof)], [1, 0, 0]);
  k.sheet([y(d, G - 0.5), y(a, G - 0.5), y(a, roof), y(d, roof)], [1, 0, 0]);
  k.face([y(a, roof), y(b, roof), y(c, roof), y(d, roof)], [0, -1, 0]);
  k.paint({ color: '#ffffff', glow: GLOW.bright });
  k.box((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, ux, uz, 5, 0.3, roof - 0.1, roof - 0.02, true);
  k.paint({ color: '#8a8984' });
  k.slab(o, top);
}

function facade(k: Kit, r: P2[], top: number, wall: Paint, ...rows: Openings[]): void {
  const o = outward(r);
  rows.sort((a, b) => a.y0 - b.y0);
  o.forEach((a, i) => {
    const b = o[(i + 1) % o.length];
    let y = G - 1;
    rows.forEach((row, j) => { const next = j + 1 < rows.length ? (row.y1 + rows[j + 1].y0) / 2 : top; k.windows(a, b, y, next, wall, row, i * 5 + j); y = next; });
  });
  k.paint({ color: '#7d7a73' });
  k.slab(o, top);
}

/** Brick clock tower of 23 m with a bowl for the flame on its roof */
function tower(k: Kit): void {
  const r = outward(pairs(OLYMPIC.tower));
  const [cx, cz] = centre(r);
  const grow = (s: number): P2[] => r.map(([x, z]) => [cx + (x - cx) * s, cz + (z - cz) * s]);
  k.paint(DARK_BRICK);
  k.block(grow(1.04), G - 1, G + 2);
  r.forEach((a, i) => {
    const b = r[(i + 1) % 4];
    k.windows(a, b, G + 2, G + 17.4, BRICK, { bay: 1.9, w: 0.55, y0: G + 4, y1: G + 15.5, deep: 0.4, glass: { color: '#2a2220', glow: GLOW.amber }, lit: 0.8 }, i);
    k.paint(BRICK);
    k.wall(a, b, G + 17.4, G + 22.4);
    const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n: P2 = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    const disc = (q: number, out: number, m = 16) => k.face(Array.from({ length: m }, (_, j) => { const t = (j / m) * 2 * Math.PI; return [mx + n[0] * out - n[1] * Math.sin(t) * q, G + 19.8 + Math.cos(t) * q, mz + n[1] * out + n[0] * Math.sin(t) * q] as const; }), [n[0], 0, n[1]]);
    k.paint({ color: '#1f1d1b' });
    disc(1.75, 0.06);
    k.paint({ color: '#f2efe4', glow: GLOW.bright });
    disc(1.55, 0.16);
    k.paint({ color: '#1f1d1b' });
    for (const [t, q] of [[-0.9, 0.9], [1.05, 1.3]]) {
      const at = (a1: number, q1: number): P3 => [mx + n[0] * 0.24 - n[1] * Math.sin(a1) * q1, G + 19.8 + Math.cos(a1) * q1, mz + n[1] * 0.24 + n[0] * Math.sin(a1) * q1];
      k.face([at(t - 1.57, 0.09), at(t, q), at(t + 1.57, 0.09)], [n[0], 0, n[1]]);
    }
  });
  k.paint(CONCRETE);
  k.block(grow(1.08), G + 22.4, G + 23);
  k.paint({ color: '#4c4a46' });
  k.column(cx, cz, 0.35, 1.5, G + 23, G + 24.6, 10);
}

/** Lattice mast, leaning towards the pitch, with a frame of lamps */
function mast(k: Kit, x: number, z: number, far: boolean): void {
  const l = Math.hypot(OLYMPIC.x - x, OLYMPIC.z - z);
  const [dx, dz] = [(OLYMPIC.x - x) / l, (OLYMPIC.z - z) / l];
  const n = far ? 5 : 14;
  const at = (i: number, u: number, v: number): P3 => {
    const t = i / n;
    const w = lerp(2.3, 1.1, t) + 2.2 * (1 - t) ** 5;
    const lean = 7 * t;
    return [x + dx * (lean + u * w) - dz * v * w, G + MAST * t * 0.94, z + dz * (lean + u * w) + dx * v * w];
  };
  k.paint(STEEL);
  const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < n; i++) legs.forEach(([u, v], j) => {
    k.bar(at(i, u, v), at(i + 1, u, v), far ? 0.9 : 0.34);
    if (far) return;
    const [p, q] = legs[(j + 1) % 4];
    k.bar(at(i, u, v), at(i + 1, p, q), 0.16);
    k.bar(at(i + 1, u, v), at(i + 1, p, q), 0.16);
  });
  // Lamps: a panel facing down to the field
  const c = at(n, 0, 0);
  const panel = (u: number, v: number, out: number): P3 => [c[0] + dx * (out + v * 0.12) - dz * u, c[1] + v, c[2] + dz * (out + v * 0.12) + dx * u];
  k.paint(STEEL, 0.7);
  k.sheet([panel(-2.9, -6, 1.6), panel(2.9, -6, 1.6), panel(2.9, 4, 1.6), panel(-2.9, 4, 1.6)], [dx, -0.5, dz]);
  k.paint({ color: '#eef2f4', glow: GLOW.bright });
  if (far) { k.face([panel(-2.7, -5.7, 2), panel(2.7, -5.7, 2), panel(2.7, 3.7, 2), panel(-2.7, 3.7, 2)], [dx, -0.5, dz]); return; }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 7; j++) {
    const [u, v] = [-2.1 + i * 1.4, -5.2 + j * 1.4];
    k.face([panel(u - 0.55, v - 0.55, 1.85), panel(u + 0.55, v - 0.55, 1.85), panel(u + 0.55, v + 0.55, 1.85), panel(u - 0.55, v + 0.55, 1.85)], [dx, -0.5, dz]);
  }
}

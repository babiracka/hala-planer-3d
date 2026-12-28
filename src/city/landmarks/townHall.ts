import { centre, Kit, lerp, noise, ring, type Openings, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { axis, band, circle, dome, edges, helm, mid, stepped, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The gothic town hall: a tall middle aisle with the patterned roof and the great eastern gable with the clock, lower
 * aisles with stepped gables on either side, three oriels with copper spires towards the south and the tower.
 */
const G = -9.7;
const BRICK: Paint = { color: '#8f5f50', glow: '#2c1409' };
const DARKER: Paint = { color: '#7a5146', glow: '#241007' };
const STONE: Paint = { color: '#cdb692', glow: '#33260f' };
const CREAM: Paint = { color: '#e2cb98', glow: '#4a3512' };
const COPPER: Paint = { color: '#7fa99b', glow: '#0d1c18' };
const TILE: Paint = { color: '#80584b' };
const GREEN: Paint = { color: '#5c6f45' };
const YELLOW: Paint = { color: '#c0a65a' };
const GLASS: Paint = { color: '#2d3844', glow: GLOW.amber, gloss: 0.6 };
const GOLD: Paint = { color: '#d9b24a', glow: '#6a4d12' };

// Corners: east end from north to south, then the west end
const [NE1, NE2, SE1, SE2]: P2[] = [[-8747.8, 3047.7], [-8741, 3050.4], [-8727.3, 3056.1], [-8718.6, 3059.2]];
const [NW1, NW2, SW1, SW2]: P2[] = [[-8762.5, 3086.3], [-8757.2, 3095], [-8743.6, 3100.8], [-8735.6, 3103.7]];
const TOWER = ring('-8755,3089.2 -8754.7,3087.9 -8747.9,3090.2 -8749.9,3097.7 -8756.6,3095.1');
const ORIELS = [ring('-8720.8,3058.3 -8719.3,3055.1 -8715.1,3056.8 -8718.6,3065.7 -8720.7,3064.8'), ring('-8726,3079.3 -8723.6,3080 -8725.6,3085.6 -8727.9,3084.8'), ring('-8732.5,3097.1 -8730.5,3098.7 -8732.9,3104.9 -8735.6,3103.7')];

export function townHall(far: boolean): Model {
  const k = new Kit(-8738, 3076);
  tower(k, far);
  // Middle aisle: roof with lozenges of green and yellow tiles
  const [ridgeE, ridgeW] = [mid(NE2, SE1), mid(NW2, SW1)];
  const [eave, ridge] = [G + 17.5, G + 30];
  const [across, down] = far ? [1, 1] : [44, 13];
  for (const [e, w] of [[SE1, SW1], [NE2, NW2]]) for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) {
    const p = (u: number, v: number): P3 => { const [a, b] = [mid(e, w, u), mid(ridgeE, ridgeW, u)]; const q = mid(a, b, v); return [q[0], lerp(eave, ridge, v), q[1]]; };
    const lozenge = Math.abs(((i + j) % 6) - 3) < 1 || Math.abs((((i - j) % 6) + 6) % 6 - 3) < 1;
    k.paint(lozenge ? YELLOW : GREEN, 0.9 + 0.2 * noise(i, j));
    k.face([p(i / across, j / down), p((i + 1) / across, j / down), p((i + 1) / across, (j + 1) / down), p(i / across, (j + 1) / down)], [0, 1, 0]);
  }
  // Aisles lean their roofs on it
  k.paint(TILE);
  k.face([up(SE2, G + 13.2), up(SW2, G + 13.2), up(SW1, G + 20.5), up(SE1, G + 20.5)], [0, 1, 0]);
  k.face([up(NE1, G + 14), up(NW1, G + 14), up(NW2, G + 20.5), up(NE2, G + 20.5)], [0, 1, 0]);
  const wall = (a: P2, b: P2, y0: number, y1: number, rows: Array<Partial<Openings> & { w: number; y0: number; y1: number }> , bay: number, paint = BRICK) => {
    if (far) { k.paint(paint); k.wall(a, b, G + y0, G + y1); return; }
    let y = y0;
    rows.forEach((r, i) => {
      const top = i + 1 < rows.length ? (r.y1 + rows[i + 1].y0) / 2 : y1;
      k.windows(a, b, G + y, G + top, paint, { bay, glass: GLASS, frame: STONE, bars: [2, 3], lit: 0.45, deep: 0.35, ...r, y0: G + r.y0, y1: G + r.y1 }, i * 9 + a[0]);
      y = top;
    });
    k.paint(STONE);
    const l = axis(a, b);
    for (const h of [y0 + 0.9, y1 - 0.4]) { const c = l.at(l.length / 2, 0.1); k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], l.length, 0.3, G + h, G + h + 0.35, true); }
  };
  const SOUTH = [{ w: 1.2, y0: 1.3, y1: 2.9 }, { w: 1.7, y0: 4.4, y1: 6.9 }, { w: 2, y0: 8.4, y1: 11.9 }];
  wall(SE2, SW2, 0, 13.2, SOUTH, 3.6);
  wall(NW1, NE1, 0, 14, SOUTH, 4.2);
  // Eastern front
  wall(NE2, SE1, 0, 17.5, [{ w: 1.6, y0: 0.4, y1: 3.4, rise: 1.2, pointed: true }, { w: 1.7, y0: 6.4, y1: 11.4, rise: 1.5, pointed: true }], 4.7);
  wall(NE1, NE2, 0, 14, [{ w: 1.3, y0: 4, y1: 6.4 }, { w: 1.4, y0: 8, y1: 11.4, rise: 1.1, pointed: true }], 2.9);
  wall(SE1, SE2, 0, 14, [{ w: 1.3, y0: 4, y1: 6.4 }, { w: 1.4, y0: 8, y1: 11.4, rise: 1.1, pointed: true }], 2.9);
  // Western front
  wall(SW2, SW1, 0, 14, [{ w: 1.3, y0: 4, y1: 6.4 }, { w: 1.4, y0: 8, y1: 11.4, rise: 1.1, pointed: true }], 2.9);
  wall(SW1, NW2, 0, 17.5, [{ w: 1.8, y0: 0.3, y1: 4, rise: 1.4, pointed: true }, { w: 1.6, y0: 7, y1: 11.4, rise: 1.3, pointed: true }], 4.7);
  wall(NW2, NW1, 0, 14, SOUTH, 3.6);
  greatGable(k, NE2, SE1, far);
  if (far) {
    k.paint(BRICK); k.face([up(NW2, eave), up(SW1, eave), up(ridgeW, ridge)], [-1, 0, 3]);
    return { near: k.arrays(), ground: G };
  }
  stepped(k, NE1, NE2, G + 14, G + 23.5, 5, BRICK, CREAM);
  stepped(k, SE1, SE2, G + 14, G + 23.5, 5, BRICK, CREAM);
  stepped(k, SW2, SW1, G + 14, G + 23.5, 5, BRICK, CREAM);
  stepped(k, SW1, NW2, G + 17.5, G + 32, 9, BRICK, CREAM);

  // Oriels: the big corner one stands on the ground, the others hang
  ORIELS.forEach((r, i) => {
    const base = i === 1 ? 4 : 0;
    const top = i ? 14 : 16.5;
    if (i === 1) { k.paint(STONE, 0.85); const c = centre(r); for (const [a, b] of edges(r)) k.face([up(a, G + 4), up(b, G + 4), up(mid(c, b, 0.5), G + 2.4), up(mid(c, a, 0.5), G + 2.4)], [b[1] - a[1], -0.5, a[0] - b[0]]); }
    for (const [a, b] of edges(r)) {
      let y = base;
      for (const h of i === 1 ? [9, 14] : [4.6, 9.3, top]) { k.windows(a, b, G + y, G + h, STONE, { bay: 2.1, w: 1.35, y0: G + h - 3.2, y1: G + h - 0.9, glass: GLASS, frame: STONE, bars: [2, 2], lit: 0.7, deep: 0.25 }, y + i); y = h; }
    }
    k.paint(STONE, 1.1);
    for (const h of i === 1 ? [4, 9, 14] : [4.6, 9.3, top]) band(k, r, G + h - 0.2, G + h + 0.2, 1.07);
    const c = centre(r);
    // Small gables around the foot of the spire
    for (const [a, b] of edges(r)) { const l = axis(a, b); if (l.length < 2.4) continue; k.paint(STONE); k.face([up(a, G + top), up(b, G + top), up(l.at(l.length / 2), G + top + 2.8)], [b[1] - a[1], 0, a[0] - b[0]]); }
    k.paint(COPPER);
    helm(k, r, G + top + 0.2, G + top + (i ? 9.5 : 12.5), 1.02);
    k.paint(GOLD);
    k.column(c[0], c[1], 0.12, 0, G + top + (i ? 9.2 : 12), G + top + (i ? 11.5 : 14.5), 4);
  });
  // Steps and the door in the middle of the south side
  const south = axis(SE2, SW2);
  const d = south.at(south.length * 0.7, 1.2);
  k.paint(STONE, 0.9);
  for (let i = 0; i < 4; i++) k.box(d[0], d[1], SE2[0] - SW2[0], SE2[1] - SW2[1], 6 - i, 2.4 - i * 0.5, G, G + 0.3 * (i + 1));
  return { near: k.arrays(), ground: G };
}

/** Eastern gable: pale tracery between brick ribs, pinnacles up both sides and the astronomical clock under it */
function greatGable(k: Kit, a: P2, b: P2, far: boolean): void {
  const l = axis(a, b);
  const [y0, y1] = [G + 17.5, G + 31.5];
  const h = (s: number) => y1 - (y1 - y0) * Math.abs((2 * s) / l.length - 1);
  k.paint(BRICK);
  k.face([up(l.at(0), y0), up(l.at(l.length), y0), up(l.at(l.length / 2), y1)], [b[1] - a[1], 0, a[0] - b[0]]);
  if (far) return;
  const m = l.length / 2;
  k.paint(CREAM);
  k.face([up(l.at(2.2, 0.06), y0 + 0.7), up(l.at(l.length - 2.2, 0.06), y0 + 0.7), up(l.at(m, 0.06), y1 - 2.6)], [b[1] - a[1], 0, a[0] - b[0]]);
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const s = 1 + ((l.length - 2) * i) / n;
    const c = l.at(s, 0.12);
    k.paint(DARKER);
    k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], 0.34, 0.34, y0, h(s) + 0.4);
    k.paint(STONE);
    k.column(c[0], c[1], 0.26, 0, h(s) + 0.4, h(s) + 2.4, 4);
  }
  // Tracery: arches between the ribs, row over row
  k.paint(DARKER);
  for (let row = 0; row < 5; row++) for (let i = 0; i < n; i++) {
    const [s0, s1] = [1 + ((l.length - 2) * i) / n, 1 + ((l.length - 2) * (i + 1)) / n];
    const y = y0 + 1.6 + row * 2.3;
    if (y + 1.1 > Math.min(h(s0), h(s1)) - 0.8) continue;
    k.bar(up(l.at(s0, 0.12), y), up(l.at((s0 + s1) / 2, 0.12), y + 0.9), 0.16);
    k.bar(up(l.at(s1, 0.12), y), up(l.at((s0 + s1) / 2, 0.12), y + 0.9), 0.16);
  }
  const y = G + 14.6;
  const c = l.at(m, 0.2);
  const box = (w: number, d: number, p: Paint, lo: number, hi: number) => { k.paint(p); k.box(c[0], c[1], b[0] - a[0], b[1] - a[1], w, d, lo, hi, true); };
  box(4.6, 0.5, STONE, y - 2.3, y + 2.3);
  box(5.4, 1.5, DARKER, y + 2.3, y + 2.7);
  dial(k, l.at(m, 0.48), [b[1] - a[1], a[0] - b[0]], y, 1.9, { color: '#5d3034', glow: '#2a1210' }, { color: '#a9bccb', glow: '#5b6a78' });
}

/** Clock face looking along `to` */
function dial(k: Kit, at: P2, to: P2, y: number, r: number, rim: Paint, face: Paint): void {
  const l = Math.hypot(to[0], to[1]);
  const [nx, nz] = [to[0] / l, to[1] / l];
  const p = (w: number, q: number, out: number): P3 => [at[0] + nx * out - nz * Math.cos(w) * q, y + Math.sin(w) * q, at[1] + nz * out + nx * Math.cos(w) * q];
  const disc = (q: number, out: number, paint: Paint) => { k.paint(paint); k.face(Array.from({ length: 24 }, (_, i) => p((i / 24) * 2 * Math.PI, q, out)), [nx, 0, nz]); };
  disc(r, 0, GOLD);
  disc(r * 0.95, 0.05, rim);
  disc(r * 0.62, 0.1, face);
  k.paint(GOLD);
  for (let i = 0; i < 12; i++) { const w = (i / 12) * 2 * Math.PI; k.bar(p(w, r * 0.7, 0.08), p(w, r * 0.9, 0.08), r * 0.05); }
  k.bar(p(1.1, 0, 0.18), p(1.1, r * 0.82, 0.18), r * 0.07);
  k.bar(p(-0.6, 0, 0.18), p(-0.6, r * 0.52, 0.18), r * 0.09);
}

function tower(k: Kit, far: boolean): void {
  const c = centre(TOWER.slice(1));
  const u = axis([-8754.7, 3087.9], [-8747.9, 3090.2]);
  const sq = (h: number): P2[] => { const o = u.of(c); return [u.at(o[0] - h, o[1] - h), u.at(o[0] + h, o[1] - h), u.at(o[0] + h, o[1] + h), u.at(o[0] - h, o[1] + h)]; };
  const turn = Math.atan2(2.3, 6.8) / (2 * Math.PI) * 8 + 0.5;
  const oct = (r: number) => circle(c[0], c[1], r, 8, turn);
  const wall = (r: P2[], y0: number, y1: number, o?: Omit<Openings, 'bay' | 'glass'>) => {
    edges(r).forEach(([a, b], i) => {
      if (far || !o) { k.paint(BRICK); k.wall(a, b, G + y0, G + y1); return; }
      k.windows(a, b, G + y0, G + y1, BRICK, { bay: 9, max: 1, glass: GLASS, frame: STONE, lit: 0.6, ...o, y0: G + o.y0, y1: G + o.y1 }, i);
    });
  };
  wall(sq(4.1), 0, 12, { w: 1.3, y0: 6, y1: 9, rise: 1, pointed: true });
  wall(sq(4.05), 12, 22, { w: 1.2, y0: 15.5, y1: 18.5, rise: 1, pointed: true });
  wall(sq(4), 22, 32, { w: 1.2, y0: 25.5, y1: 28.5, rise: 1, pointed: true });
  // Shoulders from the square to the eight sides
  k.paint(STONE); band(k, sq(4.1), G + 31.6, G + 32.1, 1.04);
  k.paint(DARKER); helm(k, sq(4), G + 32.1, G + 40, 1);
  wall(oct(4), 32, 39.5);
  wall(oct(3.95), 39.5, 46, { w: 1, y0: 41, y1: 44.3, rise: 0.8, pointed: true });
  if (!far) {
    k.paint(STONE); band(k, oct(4), G + 39.3, G + 39.8, 1.08);
    const d = u.at(1), o = u.at(0);
    const [ex, ez] = [d[0] - o[0], d[1] - o[1]];
    for (const [x, z] of [[ex, ez], [-ex, -ez], [ez, -ex], [-ez, ex]]) dial(k, [c[0] + x * 3.95, c[1] + z * 3.95], [x, z], G + 36, 1.95, { color: '#5f8f80', glow: '#2c4a40' }, { color: '#7fa899', glow: '#486a5c' });
  }
  // Gallery and the renaissance lantern in copper
  k.paint(STONE); band(k, oct(4), G + 46, G + 47.1, 1.15);
  k.paint(COPPER);
  const lantern = (r: number, y0: number, y1: number) => {
    const p = oct(r);
    if (far) { edges(p).forEach(([a, b]) => k.wall(a, b, G + y0, G + y1)); return; }
    for (const [x, z] of p) k.column(x, z, r * 0.13, r * 0.13, G + y0, G + y1, 6);
    k.paint({ color: '#2c4038', glow: '#a07030' }); k.column(c[0], c[1], r * 0.45, r * 0.45, G + y0, G + y1, 8);
    k.paint(COPPER);
    band(k, p, G + y0 - 0.3, G + y0 + 0.9, 1.05);
    band(k, p, G + y1, G + y1 + 0.6, 1.12);
  };
  lantern(2.8, 47.2, 51.8);
  dome(k, c[0], c[1], 2.8, G + 52.4, 2.4, COPPER, COPPER);
  k.paint(COPPER);
  lantern(1.5, 54.9, 58);
  k.paint(COPPER);
  k.column(c[0], c[1], 1.7, 0.5, G + 58.6, G + 60.2, 8);
  k.column(c[0], c[1], 0.5, 0.05, G + 60.2, G + 66, 8);
  k.paint(GOLD);
  k.column(c[0], c[1], 0.28, 0.28, G + 65.2, G + 65.8, 6);
}

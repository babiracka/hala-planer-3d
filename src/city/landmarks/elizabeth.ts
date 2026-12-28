import { Kit, lerp, noise, ring, type Openings, type P2, type P3, type Paint } from './kit';
import { hipped } from './facade';
import type { Model } from './model';
import { axis, band, circle, dome, edges, helm, mid, pitched, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * St Elizabeth's by the market square: the brick tower of 91 m with its dark copper crown, and the high nave with green
 * and red tiles, ending in an apse. Sacristy and chapels lean on it from both sides.
 */
const G = -8.95;
const BRICK: Paint = { color: '#96604c', glow: '#2c1409' };
const OLD: Paint = { color: '#7f5444', glow: '#241008' };
const STONE: Paint = { color: '#c4ad8c', glow: '#33260f' };
const COPPER: Paint = { color: '#56706a', glow: '#0c1513' };
const TILE: Paint = { color: '#a9553b' };
const GREEN: Paint = { color: '#3f6650' };
const RED: Paint = { color: '#7d4239' };
/** Both kinds of tiles from afar */
const DULL: Paint = { color: '#575645' };
const WHITE: Paint = { color: '#e4ddd0', glow: '#2c2a26' };
const GLASS: Paint = { color: '#27313c', glow: GLOW.amber, gloss: 0.5 };

const NAVE: P2[] = ring('-8955.4,3240.2 -8947.8,3173.9 -8951.4,3170 -8957,3169.4 -8960.4,3172.2 -8967.4,3237.3');
const RIDGE: readonly [P2, P2] = [[-8961.4, 3238.7], [-8954.6, 3176.4]];
const LINE = axis(...RIDGE);
const [EAVES, TOP] = [27, 43];
const SOUTH = ring('-8947.8,3173.9 -8954.2,3229.6 -8949.8,3230.3 -8949.7,3228.7 -8947.2,3228 -8943.1,3227.9 -8941.3,3211.9 -8946.9,3211.1 -8943.3,3178.9 -8941.4,3178.1 -8942.8,3175.2');
const NORTH = ring('-8960.4,3172.2 -8967.4,3237.3 -8974.9,3235.5 -8973.9,3225.2 -8977.7,3224.9 -8976.7,3215.8 -8975.3,3202.6 -8971.6,3202.8 -8967.9,3176.1 -8967.5,3173.1 -8964,3172.1');
const SACRISTY = [[-8967.9, 3176.1], [-8971.6, 3202.8], [-8977.4, 3202.2], [-8975.5, 3174.7]] as const;
const PORCH = [[-8980.8, 3224.5], [-8973.9, 3225.2], [-8974.9, 3235.5], [-8982, 3234.2]] as const;
const CHAPEL = [[-8943.2, 3197.1], [-8939, 3197.6], [-8937.1, 3179.8], [-8941.3, 3179.3]] as const;
const LINK = ring('-8943.3,3178.9 -8946.9,3211.1 -8945.4,3211.3 -8941.3,3179.3');
const MIDDLE = ring('-8945.4,3211.3 -8941.3,3211.9 -8940.8,3205.4 -8938.7,3206.7 -8936.5,3204.5 -8935.9,3203.6 -8935.8,3200.8 -8937.2,3198.5 -8939.8,3198.4 -8943.9,3198');
const TOWER = ring('-8950.9,3241.4 -8949.6,3229.2 -8935.9,3230.4 -8937.8,3243.9');
const CROWN: P2 = [-8943.9, 3236.4];

export function elizabeth(far: boolean): Model {
  const k = new Kit(-8958, 3207);
  type Look = Omit<Openings, 'glass'>;
  const wall = (a: P2, b: P2, y0: number, y1: number, o?: Look, paint = BRICK, seed = 0) => {
    if (far || !o) { k.paint(paint); k.wall(a, b, G + y0, G + y1); return; }
    k.windows(a, b, G + y0, G + y1, paint, { glass: GLASS, frame: STONE, lit: 0.5, deep: 0.45, pointed: true, ...o, y0: G + o.y0, y1: G + o.y1 }, seed + a[0]);
  };
  const long = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  // Nave: clerestory over the aisles, tall windows around the apse
  for (const [a, b] of edges(NAVE)) {
    const l = long(a, b);
    if (l > 30) wall(a, b, -1.5, EAVES, { bay: 7.2, w: 2.3, y0: 20.6, y1: 26, rise: 2, bars: [3, 3] });
    else if (l > 10) wall(a, b, -1.5, EAVES, { bay: 13, max: 1, w: 4.4, y0: 9, y1: 23, rise: 3.6, bars: [4, 6], deep: 0.8 });
    else wall(a, b, -1.5, EAVES, { bay: 6, max: 1, w: 1.9, y0: 5.5, y1: 25, rise: 1.8, bars: [3, 10] });
  }
  roof(k, far);
  // West gable
  const [w0, w1] = [NAVE[0], NAVE[NAVE.length - 1]];
  k.paint(BRICK); k.face([up(w0, G + EAVES), up(w1, G + EAVES), up(RIDGE[0], G + TOP + 0.4)], [w0[1] - LINE.at(5)[1] > 0 ? -0.1 : 0.1, 0, 1]);
  if (!far) {
    k.paint(STONE);
    for (let i = 1; i < 6; i++) { const p = mid(w0, w1, i / 6); k.column(p[0], p[1] + 0.2, 0.28, 0.28, G + EAVES, G + EAVES + 14 * (1 - Math.abs(i - 3) / 3) + 1.4, 4); }
  }

  // Aisles lean on it
  const across = (p: P2) => Math.abs(LINE.of(p)[1]);
  for (const [r, reach] of [[SOUTH, 13], [NORTH, 15]] as const) {
    const top = (x: number, z: number) => G + lerp(19.8, 11.2, Math.min(1, Math.max(0, (across([x, z]) - 6.2) / (reach - 6.2))));
    for (const [a, b] of edges(r)) {
      if (across(a) < 6.9 && across(b) < 6.9 && long(a, b) > 20) continue;
      const h = 11.2;
      wall(a, b, -1.5, h, long(a, b) > 4 ? { bay: 5.6, w: 2, y0: 3.4, y1: 9.8, rise: 1.7, bars: [3, 4] } : undefined);
      k.paint(BRICK); k.face([up(a, G + h), up(b, G + h), up(b, top(b[0], b[1])), up(a, top(a[0], a[1]))], [b[1] - a[1], 0, a[0] - b[0]]);
    }
    k.paint(TILE); k.slab(r, top);
  }

  // Sacristy, northern porch and the southern chapel, each under a roof with brick gables
  const house = ([a, b, c, d]: readonly [P2, P2, P2, P2], h: number, ridge: number, o: Look, blind: boolean) => {
    for (const [p, q] of edges([a, b, c, d])) wall(p, q, -1.5, h, long(p, q) > 3.4 ? o : undefined);
    const gables: readonly [P2, P2, P2, P2] = [d, a, b, c];
    pitched(k, gables, G + h, G + ridge, TILE, BRICK);
    if (far || !blind) return;
    for (const [p, q] of [[d, a], [b, c]] as const) {
      // Steps of brick and pale blind windows in the gable
      const l = axis(p, q);
      const side = l.of(mid(mid(a, b), mid(c, d)))[1] < 0 ? 1 : -1;
      for (const [s, e] of [[0.5, 0.62], [0.32, 0.3], [0.68, 0.3]]) {
        const w = l.at(s * l.length, 0.06 * side);
        k.paint(WHITE); k.box(w[0], w[1], q[0] - p[0], q[1] - p[1], l.length * 0.09, 0.1, G + h + 0.4, G + h + 0.4 + (ridge - h) * e);
      }
      for (let i = 0; i < 7; i++) {
        const s = (i + 0.5) / 7;
        const y = h + (ridge - h) * (1 - Math.abs(s * 2 - 1));
        const m = l.at(s * l.length);
        k.paint(BRICK, 1.05); k.box(m[0], m[1], q[0] - p[0], q[1] - p[1], l.length / 10, 0.6, G + y - 1, G + y + 0.9);
      }
    }
  };
  const LOW: Look = { bay: 5.5, w: 1.7, y0: 5, y1: 9.8, rise: 1.4, bars: [3, 3] };
  house(SACRISTY, 11.5, 19, LOW, true);
  house(PORCH, 11, 19, { bay: 8, max: 1, w: 2.6, y0: 2.6, y1: 9, rise: 2.1, bars: [3, 3] }, true);
  house(CHAPEL, 13, 17, LOW, true);
  for (const [a, b] of edges(LINK)) wall(a, b, -1.5, 15);
  k.paint(COPPER); k.slab(LINK, G + 15);
  for (const [a, b] of edges(MIDDLE)) wall(a, b, -1.5, 12, long(a, b) > 2.4 ? { bay: 4.4, w: 1.2, y0: 4.6, y1: 10, rise: 1.1, bars: [2, 3] } : undefined);
  k.paint(TILE); helm(k, MIDDLE, G + 12, G + 17.4, 1.05);
  if (!far) {
    buttresses(k);
    dormers(k);
  }
  tower(k, far, wall);
  return { near: k.arrays(), ground: G };
}

/** Lozenges of green and red tiles on both slopes and around the apse */
function roof(k: Kit, far: boolean): void {
  const [n, m] = far ? [6, 1] : [54, 12];
  const [sw, se, , , ne, nw] = NAVE;
  const [r0, r1] = RIDGE;
  for (const [w, e] of [[sw, se], [nw, ne]]) for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const p = (u: number, v: number): P3 => up(mid(mid(w, e, u), mid(r0, r1, u), v), G + lerp(EAVES - 0.2, TOP, v));
    const lozenge = Math.abs((i % 6) - 3) + Math.abs((j % 6) - 3) < 3;
    k.paint(far ? DULL : lozenge ? RED : GREEN, 0.85 + 0.25 * noise(i, j));
    k.face([p(i / n, j / m), p((i + 1) / n, j / m), p((i + 1) / n, (j + 1) / m), p(i / n, (j + 1) / m)], [0, 1, 0]);
  }
  k.paint(far ? DULL : GREEN, 1.05);
  hipped(k, NAVE, RIDGE, G + EAVES - 0.2, G + TOP, (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 10);
  if (far) return;
  k.paint(COPPER, 0.8); k.bar(up(r0, G + TOP), up(r1, G + TOP), 0.35);
  k.paint({ color: '#d2ab48' }); k.bar(up(r1, G + TOP), up(r1, G + TOP + 3), 0.12); k.bar([r1[0] - 0.7, G + TOP + 2.2, r1[1]], [r1[0] + 0.7, G + TOP + 2.2, r1[1]], 0.12);
}

/** White dormers at the foot of the nave roof */
function dormers(k: Kit): void {
  const u = LINE.at(1), v = LINE.at(0);
  const [dx, dz] = [u[0] - v[0], u[1] - v[1]];
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const s = 6 + i * 10;
    const at = (t: number, along = 0): P2 => LINE.at(s + along, side * t);
    const [y, h] = [G + EAVES + 0.6, 2.3];
    const c = at(4.9);
    k.paint(WHITE); k.box(c[0], c[1], dx, dz, 1.5, 1.7, y, y + h);
    k.paint(COPPER);
    const [a, b, d, e] = [at(5.9, -0.95), at(5.9, 0.95), at(3.2, 0.95), at(3.2, -0.95)];
    pitched(k, [a, b, d, e], y + h, y + h + 1.7, COPPER, WHITE);
    const g = at(5.78);
    k.paint(GLASS, 1, 0.2); k.box(g[0], g[1], dx, dz, 0.7, 0.05, y + 0.5, y + 1.9);
  }
}

function buttresses(k: Kit): void {
  const prop = (p: P2, dx: number, dz: number, h: number) => {
    k.paint(BRICK, 0.94); k.box(p[0], p[1], dx, dz, 1.6, 0.95, G - 1.4, G + h);
    k.paint(STONE); k.box(p[0], p[1], dx, dz, 1.8, 1.1, G + h, G + h + 0.3);
    k.paint(BRICK); const l = Math.hypot(dx, dz); k.box(p[0] - (dx / l) * 0.4, p[1] - (dz / l) * 0.4, dx, dz, 0.9, 0.9, G + h, G + h + 2.4);
  };
  // Around the apse, up to the eaves
  const c = RIDGE[1];
  for (const p of NAVE.slice(1, 5)) { const [dx, dz] = [p[0] - c[0], p[1] - c[1]]; const l = Math.hypot(dx, dz); prop([p[0] + (dx / l) * 0.5, p[1] + (dz / l) * 0.5], dx, dz, 23); }
  // Between the windows of the clerestory
  for (const side of [-1, 1]) for (let i = 1; i < 9; i++) { const p = LINE.at(i * 7.2 - 1, side * 6.5), q = LINE.at(i * 7.2 - 1, side * 7.5); k.paint(BRICK, 0.92); k.box(p[0], p[1], q[0] - p[0], q[1] - p[1], 1.1, 0.8, G + 17.5, G + 26.2); }
}

function tower(k: Kit, far: boolean, wall: (a: P2, b: P2, y0: number, y1: number, o?: Omit<Openings, 'glass'>, paint?: Paint, seed?: number) => void): void {
  const at = (f: number): P2[] => TOWER.map((p) => mid(CROWN, p, f));
  // Foot, top, size; the windows of the stage
  const stages = [[-1.5, 14, 1, 4, 11, 2.4, 14], [14, 28, 0.98, 17, 26, 1.5, 5.6], [28, 41, 0.97, 30, 39, 1.5, 5.6], [41, 53, 0.95, 43, 51, 1.6, 5.6], [53, 63, 0.94, 55, 61.4, 1.9, 5.6]];
  stages.forEach(([y0, y1, f, w0, w1, w, bay], i) => {
    for (const [a, b] of edges(at(f))) wall(a, b, y0, y1, { bay, max: i ? 2 : 1, w, y0: w0, y1: w1, rise: w * 0.9, bars: [2, 4], deep: 0.7, lit: i > 3 ? 0.9 : 0.2 }, i % 2 ? OLD : BRICK, i);
    if (far) return;
    k.paint(STONE); band(k, at(f), G + y1 - 0.4, G + y1 + 0.1, 1.05);
    if (i < 4) for (const p of at(f)) { const d = 2.6 - i * 0.35; k.paint(OLD, 0.95 + 0.1 * noise(i, p[0])); k.box(p[0], p[1], TOWER[1][0] - TOWER[0][0], TOWER[1][1] - TOWER[0][1], d, d, G + y0, G + y1 - 2); k.paint(STONE); k.column(p[0], p[1], d * 0.68, 0.2, G + y1 - 2, G + y1 + 0.3, 4); }
  });
  // Gallery with a stone balustrade
  const rail = at(1.02);
  k.paint(STONE); band(k, rail, G + 63, G + 64, 1.04);
  for (const [a, b] of edges(at(1.03))) {
    k.paint(STONE); k.wall(a, b, G + 64, G + 65.3); k.wall(b, a, G + 64, G + 65.3);
    if (!far) { const l = axis(a, b); for (let i = 0; i < 6; i++) { const p = l.at((i * l.length) / 6); k.box(p[0], p[1], b[0] - a[0], b[1] - a[1], 0.5, 0.5, G + 64, G + 66); } }
  }
  // Stair turret at the corner of the nave
  const turret = circle(-8948.2, 3229.6, 1.9, 8);
  for (const [a, b] of edges(turret)) wall(a, b, -1.5, 59.8);
  k.paint(COPPER); helm(k, turret, G + 59.8, G + 63.5, 1.1);
  // Octagon, dome and lantern of copper
  const oct = circle(CROWN[0], CROWN[1], 5.1, 8, 0.5);
  for (const [a, b] of edges(oct)) {
    wall(a, b, 64, 76.5, { bay: 4, max: 1, w: 1.5, y0: 67.5, y1: 73.5, rise: 0.7, pointed: false, frame: COPPER, bars: [2, 3] }, COPPER, 9);
  }
  k.paint(COPPER, 1.15);
  if (!far) band(k, oct, G + 66.2, G + 66.6, 1.05);
  band(k, oct, G + 76.4, G + 77.2, 1.12);
  if (far) { k.paint(COPPER); k.column(CROWN[0], CROWN[1], 4.8, 1.9, G + 77.2, G + 83, 8); k.column(CROWN[0], CROWN[1], 1.6, 1.4, G + 83, G + 87.5, 6); k.column(CROWN[0], CROWN[1], 1.7, 0, G + 87.5, G + 91.5, 6); return; }
  dome(k, CROWN[0], CROWN[1], 5, G + 77.2, 5.4, COPPER, COPPER);
  k.paint(COPPER, 0.9);
  for (let i = 0; i < 6; i++) { const w = (i / 6) * 2 * Math.PI; k.bar([CROWN[0] + Math.cos(w) * 1.6, G + 82.2, CROWN[1] + Math.sin(w) * 1.6], [CROWN[0] + Math.cos(w) * 1.5, G + 86.6, CROWN[1] + Math.sin(w) * 1.5], 0.4); }
  k.paint(COPPER); k.column(CROWN[0], CROWN[1], 2.1, 2.1, G + 86.6, G + 87.2, 8); k.column(CROWN[0], CROWN[1], 1.8, 0.9, G + 87.2, G + 88.6, 8); k.column(CROWN[0], CROWN[1], 0.8, 0.05, G + 88.6, G + 91.5, 6);
  k.paint({ color: '#d2ab48', glow: '#4a3510' }); k.column(CROWN[0], CROWN[1], 0.3, 0.3, G + 90.6, G + 91.2, 6);
}

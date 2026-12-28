import { Kit, ring, type P2, type Paint } from './kit';
import type { Model } from './model';
import { band, circle, edges, helm, mid, scale, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The water tower at Wiśniowa: a square foot of red brick with a deep arch in every side, the round-shouldered tank
 * storey under a steep tiled roof, a copper lantern 62 m up and the slim stair turret with its little bridge.
 */
const G = -5;
const BRICK: Paint = { color: '#a4513c', glow: '#30120a' };
const DEEP: Paint = { color: '#7d3d2f', glow: '#1c0a06' };
const STONE: Paint = { color: '#d0bf9e', glow: '#35290f' };
const TILE: Paint = { color: '#b9613f' };
const COPPER: Paint = { color: '#8fb3a6', glow: '#0e1a16' };
const GLASS: Paint = { color: '#26303a', glow: GLOW.amber, gloss: 0.5 };
const FOOT = ring('-6005.5,3973.1 -6002.1,3955.7 -5984.6,3959 -5987.9,3976.5');
const TANK = ring('-6000.6,3974.9 -6004.9,3967.9 -6003.2,3960.1 -5996.7,3956.5 -5988.8,3958.1 -5985.2,3964.2 -5987.1,3972.2 -5993.8,3976.1');
const MID: P2 = [-5995.1, 3966];
const TURRET: P2 = [-5992.6, 3955];

export function waterTower(far: boolean): Model {
  const k = new Kit(...MID);
  for (const [a, b] of edges(FOOT)) {
    if (far) { k.paint(BRICK); k.wall(a, b, G - 1.5, G + 30); continue; }
    k.windows(a, b, G - 1.5, G + 30, BRICK, { bay: 18, max: 1, w: 8.4, y0: G + 3.2, y1: G + 25, rise: 4.2, deep: 1.5, glass: DEEP, frame: STONE, lit: 1 });
    // Slits in the recess and piers beside it
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dz);
    const at = (s: number, d: number): P2 => { const p = mid(a, b, s); return [p[0] + (dz / l) * d, p[1] - (dx / l) * d]; };
    for (const s of [0.41, 0.5, 0.59]) for (const y of [5.5, 10.5, 15.5]) {
      const p = at(s, -1.45);
      k.paint(STONE); k.box(p[0], p[1], dx, dz, 1.1, 0.14, G + y - 0.3, G + y, true);
      k.paint(GLASS, 1, (s * 100 + y) % 3 < 1.5 ? 0.9 : 0.05); k.box(p[0], p[1], dx, dz, 0.85, 0.12, G + y, G + y + 3);
    }
    for (const s of [0.18, 0.82]) {
      const p = at(s, 0.5);
      k.paint(BRICK, 0.95); k.box(p[0], p[1], dx, dz, 2, 1.1, G - 1.5, G + 24);
      k.paint(STONE); k.box(p[0], p[1], dx, dz, 2.3, 1.4, G + 24, G + 24.6); k.column(p[0], p[1], 1, 0, G + 24.6, G + 27.4, 4);
    }
    k.paint(STONE); const c = at(0.5, 0.12);
    for (const y of [2.4, 27]) k.box(c[0], c[1], dx, dz, l, 0.3, G + y, G + y + 0.5, true);
  }
  k.paint(BRICK); k.slab(FOOT, G + 30);
  k.paint(STONE); band(k, FOOT, G + 29.4, G + 30.2, 1.03);
  if (!far) for (const p of FOOT) { k.paint(BRICK); const q = mid(MID, p, 0.93); k.column(q[0], q[1], 1.5, 1.3, G + 30, G + 34, 8); k.paint(COPPER); k.column(q[0], q[1], 1.7, 0, G + 34, G + 38, 8); }

  // Tank storey
  for (const [a, b] of edges(TANK)) {
    if (far) { k.paint(BRICK); k.wall(a, b, G + 30, G + 43); continue; }
    k.windows(a, b, G + 30, G + 37, BRICK, { bay: 2.7, w: 1.1, y0: G + 32, y1: G + 35.6, rise: 0.55, glass: GLASS, frame: STONE, lit: 0.5 });
    k.windows(a, b, G + 37, G + 43, BRICK, { bay: 2.7, w: 1.4, y0: G + 38.2, y1: G + 41.6, rise: 0.7, glass: GLASS, frame: STONE, lit: 0.8, bars: [2, 2] });
  }
  k.paint(STONE); band(k, TANK, G + 36.7, G + 37.2, 1.03); band(k, TANK, G + 42.8, G + 43.6, 1.07);
  // Steep roof up to the lantern
  const rings: Array<[number, number]> = [[1.07, 43.6], [0.82, 50], [0.42, 54.5]];
  for (let i = 1; i < rings.length; i++) {
    const [[f0, y0], [f1, y1]] = [rings[i - 1], rings[i]];
    const [lo, hi] = [edges(scale(TANK, f0, MID)), edges(scale(TANK, f1, MID))];
    k.paint(TILE);
    lo.forEach(([a, b], j) => k.face([up(a, G + y0), up(b, G + y0), up(hi[j][1], G + y1), up(hi[j][0], G + y1)], [b[1] - a[1], 0.5, a[0] - b[0]]));
  }
  if (!far) for (const [a, b] of edges(scale(TANK, 0.93, MID))) {
    // Dormers
    const p = mid(a, b);
    k.paint(BRICK); k.box(p[0], p[1], b[0] - a[0], b[1] - a[1], 1.9, 2.4, G + 44, G + 47.4);
    k.paint(COPPER); k.column(p[0], p[1], 1.8, 0, G + 47.4, G + 50, 4);
  }
  const deck = scale(TANK, 0.42, MID);
  k.paint(COPPER); k.slab(deck, G + 54.5); band(k, deck, G + 54.4, G + 54.9, 1.1);
  const lantern = circle(MID[0], MID[1], 2.6, 8, 0.5);
  for (const [a, b] of edges(lantern)) k.windows(a, b, G + 54.5, G + 58, COPPER, { bay: 2, max: 1, w: 1.4, y0: G + 55, y1: G + 57.5, rise: 0.6, glass: GLASS, lit: 1 });
  k.paint(COPPER); helm(k, lantern, G + 58, G + 62, 1.25);
  k.bar([MID[0], G + 61.6, MID[1]], [MID[0], G + 64, MID[1]], 0.14);

  // Stair turret and the bridge from it
  const t = circle(TURRET[0], TURRET[1], 2.2, far ? 6 : 10);
  for (const [a, b] of edges(t)) { k.paint(BRICK); k.wall(a, b, G - 1.5, G + 55); }
  if (!far) {
    k.paint(STONE); for (const y of [29.6, 42.8, 50]) band(k, t, G + y, G + y + 0.5, 1.08);
    k.paint(GLASS, 1, 0.7); for (let i = 0; i < 9; i++) k.box(TURRET[0], TURRET[1] - 2.12, 1, 0, 0.6, 0.25, G + 4 + i * 5, G + 5.6 + i * 5);
    k.paint(DEEP); k.box((TURRET[0] + MID[0]) / 2, 3960, MID[0] - TURRET[0], MID[1] - TURRET[1], 8, 1.6, G + 53.4, G + 53.9, true);
    k.paint(COPPER); k.box((TURRET[0] + MID[0]) / 2, 3960, MID[0] - TURRET[0], MID[1] - TURRET[1], 8, 1.5, G + 55.9, G + 56.2, true);
  }
  k.paint(COPPER); helm(k, t, G + 55, G + 62, 1.2);
  return { near: k.arrays(), ground: G };
}

import { storeys } from './facade';
import { Kit, outward, ring, type P2, type Paint } from './kit';
import type { Model } from './model';
import { band, edges, mid, scale, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * Kredka and Ołówek, "the crayon" and "the pencil": two tall halls of residence with cut corners whose tops narrow to a
 * point. The passage between them stays that of the map.
 */
const WALL: Paint = { color: '#d5dcd8', glow: '#1b1f1f' };
const FRAME: Paint = { color: '#e8ebe8' };
const GLASS: Paint = { color: '#36434e', glow: GLOW.warm, gloss: 0.6 };
const FOOT: Paint = { color: '#8b9195', glow: '#24262a' };
const ROOF: Paint = { color: '#eef0ee', glow: '#2a2c2c' };
const PIER: Paint = { color: '#aeb6b4', glow: '#141717' };
const RED: Paint = { color: '#7a1712', glow: GLOW.red };

interface Tower { ring: P2[]; ground: number; height: number; floors: number }
const TOWERS: Tower[] = [
  { ring: ring('-9400.1,612.6 -9405.9,601.4 -9422.6,601.6 -9432.1,615 -9426.2,626.5 -9409.8,627'), ground: -11.5, height: 85, floors: 24 },
  { ring: ring('-9341.2,621 -9347,609.6 -9364,609.8 -9373.3,623.1 -9367.3,634.4 -9350.6,634'), ground: -11.9, height: 70, floors: 19 },
];

export function kredka(far: boolean): Model {
  const k = new Kit(-9387, 617);
  for (const { ring: r, ground: g, height, floors } of TOWERS) {
    const top = height - 13.5;
    const ys = Array.from({ length: floors + 1 }, (_, i) => g + 4 + ((top - 4) * i) / floors);
    edges(r).forEach(([a, b], i) => {
      if (far) { k.paint(WALL); k.wall(a, b, g, g + top); } else {
        k.windows(a, b, g - 1, g + 4, FOOT, { bay: 3, w: 2.2, y0: g + 0.4, y1: g + 3.3, glass: GLASS, frame: FRAME, lit: 0.9 }, i);
        storeys(k, a, b, ys, WALL, { bay: 2.8, w: 1.7, sill: 0.95, head: 2.35, glass: GLASS, frame: FRAME, lit: 0.5, deep: 0.18 }, i * 11 + height);
      }
      // A pale pier at every edge
      k.paint(PIER); k.box(a[0], a[1], b[0] - a[0], b[1] - a[1], 1.5, 1.5, g - 1, g + top + 0.6);
    });
    k.paint(FRAME); band(k, r, g + top - 0.2, g + top + 0.7, 1.02);
    // The sharpened end: a skirt, the shaft of the lift and the tip on it
    const [lo, hi] = [outward(scale(r, 0.97)), outward(scale(r, 0.5))];
    lo.forEach((p, i) => {
      const j = (i + 1) % lo.length;
      k.paint(ROOF, i % 2 ? 1 : 0.92);
      k.face([up(p, g + top + 0.7), up(lo[j], g + top + 0.7), up(hi[j], g + top + 7.5), up(hi[i], g + top + 7.5)], [lo[j][1] - p[1], 0.8, p[0] - lo[j][0]]);
    });
    k.paint(ROOF); k.slab(hi, g + top + 7.5);
    const c = mid(mid(r[0], r[2]), mid(r[3], r[5]));
    k.paint(ROOF, 0.85); k.column(c[0], c[1], 5.4, 0.9, g + top + 7.4, g + height - 0.5, 6);
    k.paint(RED); k.box(c[0], c[1], 1, 0, 0.5, 0.5, g + height - 0.6, g + height + 0.2);
  }
  return { near: k.arrays(), ground: TOWERS[0].ground };
}

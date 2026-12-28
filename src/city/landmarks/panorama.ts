import { Kit, lerp, noise, ring, type P2, type P3, type Paint } from './kit';
import type { Model } from './model';
import { circle, edges, helm, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The rotunda of the Racławice Panorama: a basket of raw concrete, narrower at its waist and open at the top like a
 * crown, with the low entrance pavilion and the small rotunda beside it.
 */
const G = -8.55;
const CONCRETE: Paint = { color: '#aaa294', glow: '#2c251a' };
const RIB: Paint = { color: '#bdb5a5', glow: '#3d3423' };
const DARK: Paint = { color: '#57534c', glow: '#120f0a' };
const ROOF: Paint = { color: '#6f716e' };
const GRASS: Paint = { color: '#64773f' };
const GLASS: Paint = { color: '#2b343b', glow: GLOW.warm, gloss: 0.6 };
const C: P2 = [-8841.4, 2218];
const PAVILION = ring('-8846.9,2193.2 -8861.5,2192.4 -8861.3,2187.3 -8861.1,2181.6 -8860.5,2169.8 -8859.7,2151.3 -8845.1,2152.2 -8832.2,2152.7 -8833.2,2176.5 -8833.8,2191');
/** Height and radius of the outer edge of the ribs */
const PROFILE = [[-2, 22], [0, 21.8], [5, 20.6], [10, 19.9], [14, 20.6], [18, 22.4]] as const;

export function panorama(): Model {
  const k = new Kit(...C);
  const N = 24;
  const p3 = (w: number, r: number, y: number): P3 => [C[0] + Math.cos(w) * r, G + y, C[1] + Math.sin(w) * r];
  for (let i = 0; i < N; i++) {
    const [w0, w1] = [(i / N) * 2 * Math.PI, ((i + 1) / N) * 2 * Math.PI];
    const m = (w0 + w1) / 2;
    const out: P3 = [Math.cos(m), 0, Math.sin(m)];
    for (let j = 1; j < PROFILE.length; j++) {
      const [[y0, r0], [y1, r1]] = [PROFILE[j - 1], PROFILE[j]];
      // Sunken panel, each as the boards left it
      k.paint(j === 1 ? DARK : CONCRETE, 0.9 + 0.16 * noise(i, j));
      k.face([p3(w0, r0 - 0.9, y0), p3(w1, r0 - 0.9, y0), p3(w1, r1 - 0.9, y1), p3(w0, r1 - 0.9, y1)], out);
      // Rib: outer face and both sides
      const h = 0.022;
      k.paint(RIB, 0.96 + 0.08 * noise(j, i));
      k.face([p3(w0 - h, r0 + 0.3, y0), p3(w0 + h, r0 + 0.3, y0), p3(w0 + h, r1 + 0.3, y1), p3(w0 - h, r1 + 0.3, y1)], [Math.cos(w0), 0, Math.sin(w0)]);
      for (const e of [-1, 1]) k.face([p3(w0 + e * h, r0 + 0.3, y0), p3(w0 + e * h, r0 - 1, y0), p3(w0 + e * h, r1 - 1, y1), p3(w0 + e * h, r1 + 0.3, y1)], [-Math.sin(w0) * e, 0, Math.cos(w0) * e]);
      // Rough horizontal seam
      if (j > 1) { k.paint(DARK); k.bar(p3(w0, r0 - 0.92, y0), p3(w1, r0 - 0.92, y0), 0.16); }
    }
    // The rim folds inwards
    k.paint(RIB, 1.05);
    k.face([p3(w0, 22.7, 18), p3(w1, 22.7, 18), p3(w1, 19.6, 18.5), p3(w0, 19.6, 18.5)], [0, 1, 0]);
    k.face([p3(w0, 22.7, 17.2), p3(w1, 22.7, 17.2), p3(w1, 22.7, 18), p3(w0, 22.7, 18)], out);
    k.face([p3(w0, 22.7, 17.2), p3(w1, 22.7, 17.2), p3(w1, 21, 17), p3(w0, 21, 17)], [0, -1, 0]);
    k.paint(DARK);
    k.face([p3(w0, 19.6, 18.5), p3(w1, 19.6, 18.5), p3(w1, 19.2, 16), p3(w0, 19.2, 16)], [-out[0], 0, -out[2]]);
    k.paint(ROOF);
    k.face([p3(w0, 19.2, 16), p3(w1, 19.2, 16), p3(w1, 7, 18.2), p3(w0, 7, 18.2)], [0, 1, 0]);
    // Skylight
    k.paint(GLASS, 1, 0.5); k.face([p3(w0, 7, 18.2), p3(w1, 7, 18.2), p3(w0, 0, 20)], [0, 1, 0]);
  }

  for (const [a, b] of edges(PAVILION)) k.windows(a, b, G - 2.4, G + 3.9, CONCRETE, { bay: 4.2, w: 3.4, y0: G - 1, y1: G + 2.7, deep: 0.8, glass: GLASS, lit: 0.8, bars: [3, 1], frame: DARK }, a[0]);
  k.paint(RIB);
  for (const [a, b] of edges(PAVILION)) k.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, b[0] - a[0], b[1] - a[1], Math.hypot(b[0] - a[0], b[1] - a[1]) + 1, 1.6, G + 3.1, G + 4.4, true);
  k.paint(GRASS); k.slab(PAVILION, G + 4.2);

  // Small rotunda
  const s = circle(-8857.1, 2251.3, 6.2, 16);
  for (const [a, b] of edges(s)) k.windows(a, b, G - 3, G + 4.4, CONCRETE, { bay: 2.4, max: 1, w: 1, y0: G - 0.6, y1: G + 2.2, deep: 0.5, glass: GLASS, lit: 0.6 });
  s.forEach((p) => { const q: P2 = [lerp(-8857.1, p[0], 1.04), lerp(2251.3, p[1], 1.04)]; k.paint(RIB); k.bar(up(q, G - 3), up(q, G + 5), 0.4); });
  k.paint(ROOF); helm(k, s, G + 4.4, G + 6, 1.08);
  return { near: k.arrays(), ground: G };
}

import { letters, storeys } from './facade';
import { Kit, ring, type P2, type Paint } from './kit';
import type { Model } from './model';
import { axis, band, edges, scale } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The main post office on Krasińskiego: dark clinker of the twenties, sharp ribs that run all the way up between the
 * windows, and one of the first tower blocks of the city at its northern end.
 */
const G = -9.5;
const CLINKER: Paint = { color: '#7b4a3b', glow: '#28120a' };
const RIB: Paint = { color: '#935a45', glow: '#3a1b0f' };
const STONE: Paint = { color: '#b9a88a', glow: '#3f3215' };
const ROOF: Paint = { color: '#5f6062' };
const GLASS: Paint = { color: '#2b343c', glow: GLOW.warm, gloss: 0.5 };
const DOOR: Paint = { color: '#33241a', glow: GLOW.amber };
const BODY = ring('-8544.5,2234.2 -8641.8,2197.4 -8644.1,2210.4 -8639.4,2213.8 -8611,2224.8 -8548.7,2248.6');
const BACK = ring('-8580.2,2236.6 -8585.6,2250.4 -8616.9,2245.7 -8610.8,2228.9 -8609,2225.6');
const YARD = ring('-8651,2219.6 -8654,2222.6 -8651.5,2240.6 -8666.5,2239 -8669.2,2214.6');
const TOWER = ring('-8664.2,2192.8 -8645,2197.2 -8644.1,2210.4 -8646.5,2220.9 -8669.4,2215.2');
const END = ring('-8530,2239.1 -8544.4,2233.9 -8549.2,2249.4 -8547.2,2256.1 -8535.8,2257.8');

export function poczta(far: boolean): Model {
  const k = new Kit(-8600, 2224);
  const part = (r: readonly P2[], top: number, floors: number, ribs: boolean) => {
    const ys = [G + 5, ...Array.from({ length: floors }, (_, i) => G + 5 + ((top - 6.6) * (i + 1)) / floors)];
    edges(r).forEach(([a, b], i) => {
      if (far) { k.paint(CLINKER); k.wall(a, b, G - 1, G + top); return; }
      k.windows(a, b, G - 1, G + 5, CLINKER, { bay: 3.1, w: 1.7, y0: G + 1.2, y1: G + 4, glass: GLASS, frame: STONE, lit: 0.6, bars: [2, 2], deep: 0.4 }, i);
      storeys(k, a, b, ys, CLINKER, { bay: 3.1, w: 1.5, sill: 0.9, head: 2.8, glass: GLASS, frame: CLINKER, lit: 0.4, bars: [2, 3], deep: 0.3 }, i * 9 + top);
      k.paint(CLINKER); k.wall(a, b, ys[ys.length - 1], G + top);
      if (!ribs) return;
      // The same bays as the windows between them
      const l = axis(a, b), n = Math.floor((l.length + 0.93) / 3.1);
      k.paint(RIB);
      for (let j = 0; j <= n; j++) {
        const s = (j * l.length) / n;
        const [p, q, t] = [l.at(s - 0.45), l.at(s + 0.45), l.at(s, 0.75)];
        k.wall(p, t, G - 1, G + top + 0.7); k.wall(t, q, G - 1, G + top + 0.7);
        k.slab([p, t, q], G + top + 0.7);
      }
    });
    k.paint(ROOF); k.slab(r, G + top);
    k.paint(CLINKER); for (const [a, b] of edges(r)) { k.wall(a, b, G + top, G + top + 0.7); k.wall(b, a, G + top, G + top + 0.7); }
    if (!far) { k.paint(STONE); for (const [a, b] of edges(r)) { const l = axis(a, b); k.box(...l.at(l.length / 2, 0.05), b[0] - a[0], b[1] - a[1], l.length, 0.3, G + 4.7, G + 5.1, true); } }
  };
  part(TOWER, 40, 9, true);
  // The top steps back
  const crown = scale(TOWER, 0.8);
  k.paint(CLINKER); k.block(crown, G + 40, G + 43, ROOF);
  if (!far) { k.paint(ROOF); band(k, crown, G + 42.7, G + 43.1, 1.03); }
  part(END, 27, 5, true);
  part(BODY, 21.4, 4, true);
  if (far) return { near: k.arrays(), ground: G };
  part(BACK, 14, 2, false); part(YARD, 14, 2, false);
  // Doors in the middle of the street front
  const [a, b] = edges(BODY).find(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1]) > 90)!;
  const l = axis(a, b), m = l.length / 2;
  k.paint(STONE); k.box(...l.at(m, 0.5), b[0] - a[0], b[1] - a[1], 13, 1.6, G - 1, G + 6);
  for (const s of [-4, 0, 4]) { k.paint(DOOR, 1, 0.9); k.box(...l.at(m + s, 0.8), b[0] - a[0], b[1] - a[1], 2.4, 1.3, G - 0.5, G + 4); }
  return { near: k.arrays(), ground: G, signs: [letters(a, b, m, G + 5, 'POCZTA', 0.9, '#3a2a1c', 0.6, 1.5)] };
}

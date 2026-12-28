import { Kit, type P2, type Paint } from './kit';
import type { Model } from './model';
import { band, circle, edges, helm, scale, up } from './parts';
import { GLOW } from '../../utils/palette';

/**
 * The water tower Na Grobli of 1871, a brick cube as wide as it is high: buttresses between tall blind arches, turrets
 * at the corners and a second, smaller storey for the tanks under a copper roof.
 */
const G = -8.8;
const BRICK: Paint = { color: '#9a5b45', glow: '#30150b' };
const DARK: Paint = { color: '#7f4838', glow: '#22100a' };
const STONE: Paint = { color: '#c9b591', glow: '#3a2c12' };
const COPPER: Paint = { color: '#7ba594', glow: '#0c1a16' };
const ROOF: Paint = { color: '#6b6f70' };
const GLASS: Paint = { color: '#2b343c', glow: GLOW.warm, gloss: 0.5 };
const DOOR: Paint = { color: '#3a271a', glow: GLOW.amber };
const BODY: P2[] = [[-8248.4, 1239.3], [-8277.7, 1231.3], [-8285.3, 1260], [-8256.1, 1267.9]];

export function grobla(): Model {
  const k = new Kit(-8266.8, 1249.6);
  const EAVES = 25;
  edges(BODY).forEach(([a, b], i) => {
    k.windows(a, b, G - 1.5, G + 6, DARK, { bay: 5, w: 2, y0: i ? G + 1.4 : G, y1: G + 4.8, rise: 1, deep: 0.6, glass: i ? GLASS : DOOR, frame: STONE, lit: 0.6, bars: [2, 3] }, i);
    k.windows(a, b, G + 6, G + 17.5, BRICK, { bay: 5, w: 2.3, y0: G + 7.4, y1: G + 15.8, rise: 1.15, deep: 0.7, glass: GLASS, frame: STONE, lit: 0.4, bars: [2, 5] }, i + 4);
    k.windows(a, b, G + 17.5, G + EAVES, BRICK, { bay: 2.5, w: 1.1, y0: G + 19, y1: G + 22.6, rise: 0.55, deep: 0.4, glass: GLASS, frame: STONE, lit: 0.3 }, i + 8);
    // Buttresses between the arches
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(dx, dz), n = Math.floor((l + 1.5) / 5);
    for (let j = 1; j < n; j++) {
      const s = j / n, c = (o: number) => [a[0] + dx * s + (dz / l) * o, a[1] + dz * s - (dx / l) * o] as const;
      k.paint(BRICK, 0.95); k.box(...c(0.55), dx, dz, 1.3, 1.1, G - 1.5, G + 17); k.paint(STONE); k.box(...c(0.6), dx, dz, 1.5, 1.3, G + 17, G + 17.35);
      k.paint(BRICK, 0.95); k.box(...c(0.2), dx, dz, 0.9, 0.5, G + 17.3, G + 24);
    }
  });
  k.paint(STONE); band(k, BODY, G + 5.8, G + 6.2, 1.012); band(k, BODY, G + 17.3, G + 17.7, 1.012); band(k, BODY, G + 23.8, G + 24.3, 1.03);
  k.paint(ROOF); k.slab(BODY, G + EAVES);
  // Battlements
  for (const [a, b] of edges(scale(BODY, 1.02))) for (let i = 0; i < 15; i++) { const t = (i + 0.5) / 15; k.paint(BRICK); k.box(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, b[0] - a[0], b[1] - a[1], 1.1, 0.6, G + 24.3, G + EAVES + 1.2, true); }
  for (const p of BODY) {
    const r = circle(p[0], p[1], 2.1, 8, 0.5);
    for (const [a, b] of edges(r)) { k.paint(BRICK); k.wall(a, b, G - 1.5, G + 22); k.windows(a, b, G + 22, G + 28.5, BRICK, { bay: 1.6, max: 1, w: 0.7, y0: G + 24, y1: G + 27, rise: 0.35, glass: GLASS, frame: STONE, lit: 0.5 }, a[0]); }
    k.paint(STONE); band(k, r, G + 21.8, G + 22.3, 1.12); band(k, r, G + 28.4, G + 29, 1.15);
    k.paint(COPPER); helm(k, r, G + 29, G + 34, 1.12);
  }
  const top = scale(BODY, 0.62);
  for (const [a, b] of edges(top)) k.windows(a, b, G + EAVES, G + 32.5, BRICK, { bay: 3, w: 1.4, y0: G + 27.6, y1: G + 31, rise: 0.7, glass: GLASS, frame: STONE, lit: 0.4, bars: [2, 2] }, a[0]);
  k.paint(STONE); band(k, top, G + 32.2, G + 32.8, 1.05);
  k.paint(COPPER); helm(k, top, G + 32.8, G + 38, 1.06);
  const c: P2 = [-8266.9, 1249.6];
  k.paint(BRICK); k.column(c[0], c[1], 1.5, 1.3, G + 34, G + 39.4, 8); k.paint(STONE); k.column(c[0], c[1], 1.6, 1.6, G + 39.4, G + 40, 8);
  k.paint(COPPER); k.bar(up(c, G + 40), up(c, G + 43), 0.14);
  return { near: k.arrays(), ground: G };
}

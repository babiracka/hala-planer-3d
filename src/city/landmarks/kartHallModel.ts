import type { Ring } from '../tileFormat';
import { cut } from './carPark';
import { drawCarPark } from './carParkModel';
import { letters } from './facade';
import { GATE, KART_HALLS, outOf, type KartHall } from './kartHalls';
import { Kit, noise, outward, type P2, type Paint } from './kit';
import type { Model } from './model';
import { axis, edges, up } from './parts';

const pairs = (r: Ring): P2[] => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]] as const);
const DARK: Paint = { color: '#24272a', glow: '#2c2618' };
const ROOF: Paint = { color: '#7d8184' };
const INSIDE: Paint = { color: '#c3c2bd', glow: '#332d20', day: 0.3 };

/** The building of an indoor kart track: its walls with one gate, and the hall behind it */
function kartHall(h: KartHall): Model {
  const G = h.park.ground;
  const k = new Kit(h.park.x, h.park.z);
  const floor = h.park.floors[0].y;
  const lintel = floor + GATE.height;
  const [wall, second, accent] = h.colors.map((color): Paint => ({ color, glow: '#14120f' }));
  const [x0, z0, x1, z1] = h.way;
  const [ux, uz] = outOf(h);
  const gate = [{ x: x1, z: z1, r: GATE.half, y: 0 }];
  const sheet = h.style === 'sheet';

  for (const [a, b] of edges(pairs(h.outline))) {
    const l = axis(a, b);
    if (l.length < 0.05) continue;
    /** One band all along the wall, `out` metres in front of it, in panels of two shades */
    const band = (y0: number, y1: number, paint: Paint, other: Paint = paint, out = 0) => {
      const n = Math.max(1, Math.round(l.length / 3));
      for (let i = 0; i < n; i++) { k.paint(i % 2 ? paint : other, 0.96 + 0.06 * noise(i, a[0])); k.wall(l.at((i * l.length) / n, out), l.at(((i + 1) * l.length) / n, out), G + y0, G + y1); }
    };
    // Down into the bank the building stands on
    k.paint({ color: '#6b6a67' });
    for (const s of cut([...a, ...b], 0, gate)) { k.wall([s[0], s[1]], [s[2], s[3]], G - 4.5, G + 0.4); k.paint(wall); k.wall([s[0], s[1]], [s[2], s[3]], G + 0.4, G + lintel); k.paint({ color: '#6b6a67' }); }
    if (sheet) {
      band(lintel, h.top - 0.9, wall, second);
      band(h.top - 0.9, h.top, accent);
    } else {
      band(lintel, lintel + 1.3, wall, second);
      // Open decks above: a dark gap, a parapet
      for (let y = lintel + 1.3; y < h.top - 1; y += 3.2) {
        band(y, y + 1.9, DARK, DARK, -0.5);
        const [c, d, e, f] = [l.at(0, -0.5), l.at(l.length, -0.5), up(a, G + y), up(b, G + y)];
        k.paint(wall, 0.9); k.face([e, f, up(d, G + y), up(c, G + y)], [0, 1, 0]);
        k.paint(wall, 0.6); k.face([up(a, G + y + 1.9), up(b, G + y + 1.9), up(d, G + y + 1.9), up(c, G + y + 1.9)], [0, -1, 0]);
        band(y + 1.9, Math.min(y + 3.2, h.top), wall, second);
      }
    }
  }
  // The gateway: sides, ceiling and floor from the outer wall to the inner one, with a step out
  const side = (e: number, x: number, z: number): P2 => [x - uz * GATE.half * e, z + ux * GATE.half * e];
  const deep = Math.max(0.3, Math.hypot(x1 - x0, z1 - z0));
  const [ix, iz] = [x1 - ux * deep, z1 - uz * deep];
  const [p, q, r, s] = [side(1, ix, iz), side(1, x1, z1), side(-1, x1, z1), side(-1, ix, iz)];
  k.paint(INSIDE);
  k.face([up(p, G), up(q, G), up(q, G + lintel), up(p, G + lintel)], [uz, 0, -ux]);
  k.face([up(s, G), up(r, G), up(r, G + lintel), up(s, G + lintel)], [-uz, 0, ux]);
  k.face([up(p, G + lintel), up(q, G + lintel), up(r, G + lintel), up(s, G + lintel)], [0, -1, 0]);
  k.paint({ color: '#8f9192', glow: '#2a251a', day: 0.3 });
  const [t, v] = [side(1, x1 + ux * 0.8, z1 + uz * 0.8), side(-1, x1 + ux * 0.8, z1 + uz * 0.8)];
  k.face([up(p, G + floor), up(q, G + floor), up(r, G + floor), up(s, G + floor)], [0, 1, 0]);
  k.face([up(q, G + floor), up(t, G), up(v, G), up(r, G + floor)], [0, 1, 0]);
  // A frame around it that is seen from the street
  k.paint(accent);
  for (const e of [-1, 1]) { const [x, z] = side(e * 1.06, x1 + ux * 0.1, z1 + uz * 0.1); k.box(x, z, -uz, ux, 0.4, 0.5, G - 0.3, G + lintel + 0.4); }
  k.box(x1 + ux * 0.1, z1 + uz * 0.1, -uz, ux, GATE.half * 2 + 0.8, 0.5, G + lintel, G + lintel + 0.4, true);

  const flat = G + h.top - 0.5;
  const holes = h.hole ? [pairs(h.hole)] : [];
  k.paint(ROOF); k.slab(outward(pairs(h.outline)), flat, true, holes);
  for (const [a, b] of edges(pairs(h.outline))) { k.paint(wall, 0.8); k.wall(b, a, flat, G + h.top); }
  for (const o of holes) for (const [a, b] of edges(o)) { k.paint(wall, 0.8); k.wall(b, a, G, flat); }
  drawCarPark(k, h.park);
  // Letters over the gate, for those who come up to it
  const [a, b]: [P2, P2] = [[x1 + uz * 5, z1 - ux * 5], [x1 - uz * 5, z1 + ux * 5]];
  const right = (b[1] - a[1]) * ux - (b[0] - a[0]) * uz > 0;
  const height = sheet ? 1 : 1.05;
  return { near: k.arrays(), ground: G, signs: [letters(right ? a : b, right ? b : a, 5, G + lintel + (sheet ? 1.15 : 0.95), h.sign, height, '#ffffff', 1, 0.75)] };
}

export const kartLemans = (): Model => kartHall(KART_HALLS.kartLemans);
export const kartTop1 = (): Model => kartHall(KART_HALLS.kartTop1);
export const kartBuforowa = (): Model => kartHall(KART_HALLS.kartBuforowa);

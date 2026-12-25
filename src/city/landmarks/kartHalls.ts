import type { Ring } from '../tileFormat.ts';
import { kartRoom, type KartSiteId } from '../../utils/kartTracks.ts';
import { widened, type CarPark } from './carPark';
import type { Site } from './footprints';
import { points } from './plans';

/**
 * The buildings around the indoor kart tracks (utils/kartTracks.ts): one bare floor each, described like a car park.
 * Outlines and heights come from the map, everything else is a free rendering. No three.js in here.
 */
export interface KartHall {
  park: CarPark;
  outline: Ring;
  /** Courtyard */
  hole?: Ring;
  /** Top of the walls above the ground */
  top: number;
  /** Floors of a car park above it, or sheet metal all the way up */
  style: 'decks' | 'sheet';
  colors: readonly [wall: string, second: string, accent: string];
  sign: string;
  /** The way in: middle of the gate in the inner wall and in the outer one */
  way: readonly [number, number, number, number];
}
/** Half of the gate's width, and its height above the floor */
export const GATE = { half: 3.2, height: 3 };
const PILLAR = 0.25;

/** One room as a car park without bays; its floor lies `y` above the ground */
export function kartFloor(id: KartSiteId, ground: number, parapet: string, accent: string, under = false): CarPark {
  const r = kartRoom(id);
  const xs = r.ring.filter((_, i) => !(i % 2));
  const zs = r.ring.filter((_, i) => i % 2);
  return {
    x: Math.round((Math.min(...xs) + Math.max(...xs)) / 2), z: Math.round((Math.min(...zs) + Math.max(...zs)) / 2), ground, under, parapet, accent, ramps: [],
    floors: [{
      y: Math.round((r.y - ground) * 100) / 100, ring: r.ring, lanes: [], edge: 'wall', ceil: r.ceil, bare: true, lamps: r.lamps.flat(),
      blocks: r.pillars.map(([x, z]) => ({ ring: [x - PILLAR, z - PILLAR, x + PILLAR, z - PILLAR, x + PILLAR, z + PILLAR, x - PILLAR, z + PILLAR], h: r.ceil, color: accent })),
    }],
    gaps: [{ x: r.gate[0], z: r.gate[1], r: under ? 3.7 : GATE.half + 0.1, y: Math.round((r.y - ground) * 100) / 100 }],
  };
}

/** Point of an outline closest to (x, z) */
function onto(r: Ring, x: number, z: number): [number, number] {
  let best: [number, number] = [x, z];
  let least = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [dx, dz] = [r[i] - r[j], r[i + 1] - r[j + 1]];
    const t = Math.max(0, Math.min(1, ((x - r[j]) * dx + (z - r[j + 1]) * dz) / (dx * dx + dz * dz || 1e-9)));
    const p: [number, number] = [r[j] + dx * t, r[j + 1] + dz * t];
    const d = Math.hypot(p[0] - x, p[1] - z);
    if (d < least) { least = d; best = p; }
  }
  return best;
}

function hall(id: KartSiteId, ground: number, o: Omit<KartHall, 'park' | 'way'>): KartHall {
  const park = kartFloor(id, ground, o.colors[0], o.colors[2]);
  const g = kartRoom(id).gate;
  return { ...o, park, way: [...g, ...onto(o.outline, ...g)] as unknown as KartHall['way'] };
}

export const KART_HALLS = {
  /** Multi-storey car park beside the stadium: the track takes its ground floor */
  kartLemans: hall('lemans', -13.95, {
    outline: points(`-12147.8,9313 -12146.9,9317.5 -12144.7,9333.2 -12144.4,9349 -12144.4,9364.4 -12144.2,9374.7 -12143.4,9387.4 -12142.1,9397.4 -12140.9,9407.2
      -12138,9423.3 -12133.3,9442 -12127.2,9460.8 -12122.2,9471.2 -12117.5,9480.2 -12112.1,9488.2 -12106.3,9496.1 -12095.2,9508.1 -12086.3,9516.1 -12075,9524.6
      -12060.9,9533 -12062,9535.9 -12069.8,9556.8 -12070.6,9558.9 -12189.8,9511.7 -12214.8,9498.1 -12219.1,9495.5 -12218.1,9492.8 -12200.2,9446.9 -12156.8,9336.2 -12148.4,9315.7`),
    hole: points('-12099.7,9540 -12112.3,9535.1 -12104.4,9514.8 -12091.9,9519.9'),
    top: 10.1, style: 'decks', colors: ['#b7b5ae', '#a7a59f', '#1d3f8f'], sign: 'LE MANS KARTING',
  }),
  kartTop1: hall('top1', -8.35, {
    outline: points('-7002,10158.3 -7052.1,10154.4 -7082.5,10152 -7079.4,10111.2 -6998.8,10117.5'),
    top: 7, style: 'sheet', colors: ['#c9ccce', '#bfc3c6', '#c5211f'], sign: 'TOP1 KARTING',
  }),
  kartBuforowa: hall('buforowa', -6.95, {
    outline: points(`-4457.3,1006.2 -4457.2,1007.7 -4457.1,1012.5 -4450.7,1012.3 -4443.8,1126.4 -4439.8,1192.8 -4465.5,1194.3 -4478.7,1194.7 -4512.6,1196.9 -4514.8,1157.4
      -4516.4,1130.9 -4523.8,1010.9 -4522.9,1010.4 -4493.3,1008.7 -4480.7,1007.8 -4461.8,1006.5`),
    top: 9, style: 'sheet', colors: ['#b9b3a6', '#aea89b', '#e0a21b'], sign: 'WROCŁAW RACING CENTER',
  }),
} satisfies Record<string, KartHall>;

/** What the tiles and physics need of such a building; `level`: the terrain under it is evened out */
export function kartHallSite(h: KartHall, park: Site['park'], level?: { x: number; z: number; rx: number; rz: number }): Site {
  const { ground, floors: [{ ring }] } = h.park;
  const [x0, z0, x1, z1] = h.way;
  const l = Math.hypot(x1 - x0, z1 - z0) || 1;
  // The way in is short: the direction comes from the wall it goes through
  const [ux, uz] = outOf(h);
  return {
    within: widened(h.outline, 0.5), open: true, closed: true, park,
    solid: [{ rings: [h.outline, ring], y: ground, height: h.top }],
    passages: [{ half: GATE.half, pts: [x0 - ux * 2, z0 - uz * 2, x0 + ux * (l + 2), z0 + uz * (l + 2)] }],
    taken: [h.outline], clear: h.outline,
    level: level && { ...level, fade: 18, y: ground },
  };
}

/** Direction of the way out through the gate */
export function outOf({ outline: r, way: [, , x, z] }: KartHall): [number, number] {
  let area = 0;
  let best: [number, number] = [0, 0];
  let least = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    area += r[j] * r[i + 1] - r[i] * r[j + 1];
    const [dx, dz] = [r[i] - r[j], r[i + 1] - r[j + 1]];
    const l = Math.hypot(dx, dz) || 1;
    const t = Math.max(0, Math.min(1, ((x - r[j]) * dx + (z - r[j + 1]) * dz) / (l * l)));
    const d = Math.hypot(x - r[j] - dx * t, z - r[j + 1] - dz * t);
    if (d < least) { least = d; best = [dz / l, -dx / l]; }
  }
  return area > 0 ? best : [-best[0], -best[1]];
}

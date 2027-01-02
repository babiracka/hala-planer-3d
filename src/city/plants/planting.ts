import { poznanClear } from '../../utils/poznanTrack';
import { isInKrzywa, isLevel, isOnSite } from '../bounds';
import type { Greenery } from '../greenery';
import { AREA, type CityTile, TILE_SIZE } from '../tileFormat';
import { clearingsOf } from './clearings';
import { COVER, COVER_CELL, COVER_N, TREE } from './kinds';

/** Puts the trees and crops seen from space (greenery.ts) onto a tile. In the tile worker */
const HALF = TILE_SIZE / 2;

const hash = (x: number, z: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** The fields take the place of the map's farmland, which is one sheet for hundreds of them. Houses and woods go on top */
export function layFields(tile: CityTile, green: Greenery): void {
  tile.areas = [
    ...green.fields.map((f) => ({ kind: f.crop === COVER.meadow ? AREA.grass : AREA.farmland, rings: f.rings, photo: f.colour, crop: f.crop })),
    ...tile.areas.filter((a) => a.kind !== AREA.farmland),
  ];
}

export interface Site {
  tile: CityTile;
  ix: number;
  iz: number;
  green: Greenery | null;
  mountains: boolean;
  /** Is there nothing but grass at a point */
  lawn: (x: number, z: number) => boolean;
  /** May a tree stand in the paving there: a square or a yard, no street */
  paved: (x: number, z: number) => boolean;
  /** Kind of the ground on top, -1 = none */
  areaAt: (x: number, z: number) => number;
}

/** Free all around, `r` metres */
const around = (free: (x: number, z: number) => boolean, x: number, z: number, r: number): boolean =>
  free(x, z) && free(x + r, z) && free(x - r, z) && free(x, z + r) && free(x, z - r) && free(x + r * 0.7, z + r * 0.7) && free(x - r * 0.7, z - r * 0.7) && free(x + r * 0.7, z - r * 0.7) && free(x - r * 0.7, z + r * 0.7);

/** Crowns hang over streets and roofs, trunks do not: where to move them (m), nearest first */
const NUDGES = [0, 1.5, 3].flatMap((r) => (r ? Array.from({ length: 8 }, (_, a) => [Math.cos(a * 0.785) * r, Math.sin(a * 0.785) * r] as const) : [[0, 0] as const]));

function kindOf(x: number, z: number, height: number, needles: boolean, mountains: boolean): number {
  const h = hash(x, z);
  // Stands of one kind, a few of the others in between
  const stand = hash(Math.floor(x / 90) + 0.5, Math.floor(z / 90) + 0.5) * 0.7 + h * 0.3;
  if (needles) return stand < (mountains ? 0.12 : 0.72) && height > 7 ? TREE.pine : TREE.spruce;
  return stand < 0.52 ? TREE.oak : stand < 0.78 ? TREE.ash : TREE.birch;
}

/** x, z, height, kind ...; `fallback`: trees of the map, for where nobody has looked from space */
export function plantTrees(s: Site, fallback: () => number[]): number[] {
  const { tile, green, mountains, lawn, paved, areaAt } = s;
  const out: number[] = [];
  const clear = clearingsOf(s.ix, s.iz);
  const [ox, oz] = [(s.ix + 0.5) * TILE_SIZE, (s.iz + 0.5) * TILE_SIZE];
  const kept = (x: number, z: number) => isOnSite(x + ox, z + oz) || isInKrzywa(x + ox, z + oz) || (isLevel(x + ox, z + oz) && poznanClear(x + ox, z + oz, 14)) || clear.some(([a, b, r]) => (a - x) ** 2 + (b - z) ** 2 < r * r);
  const add = (x: number, z: number, height: number, needles: boolean) => out.push(x, z, height, kindOf(x + ox, z + oz, height, needles, mountains));
  if (!green) {
    const spots = fallback();
    for (let i = 0; i < spots.length; i += 2) add(spots[i], spots[i + 1], 6 + hash(spots[i], spots[i + 1]) * 5, mountains);
  } else {
    const near = new Set<number>();
    const cell = (x: number, z: number) => Math.floor((x + HALF) / 4) * 256 + Math.floor((z + HALF) / 4);
    for (let i = 0; i < green.trees.length; i += 4) {
      const [x0, z0, height, needles] = green.trees.slice(i, i + 4);
      // No longer in rows of the picture
      const [jx, jz] = [x0 + hash(x0, z0) - 0.5, z0 + hash(z0, x0) - 0.5];
      for (const [dx, dz] of NUDGES) {
        const [x, z] = [jx + dx, jz + dz];
        if (Math.abs(x) >= HALF || Math.abs(z) >= HALF || !(around(lawn, x, z, 1.1) || around(paved, x, z, 1.5)) || kept(x, z)) continue;
        add(x, z, height, needles === 1);
        near.add(cell(x, z));
        break;
      }
    }
    // Trees the map has one by one, where the picture is older than they are. In the woods its trees are made up
    for (let i = 0; i < tile.trees.length; i += 2) {
      const [x, z] = [tile.trees[i], tile.trees[i + 1]];
      if (areaAt(x, z) === AREA.wood) continue;
      let seen = false;
      for (let a = -1; a <= 1 && !seen; a++) for (let b = -1; b <= 1; b++) seen ||= near.has(cell(x + a * 4, z + b * 4));
      if (!seen) add(x, z, 4.5 + hash(x, z) * 2.5, false);
    }
  }
  // Bushes at the feet of some, clear of streets and walls
  const n = out.length;
  const share = n > 1500 * 4 ? 0.14 : 0.4;
  for (let i = 0; i < n; i += 4) {
    const h = hash(out[i], out[i + 1]);
    if (h > share) continue;
    const [turn, away] = [h * 90, 1.4 + hash(out[i + 1], out[i]) * 1.8];
    const [x, z] = [out[i] + Math.cos(turn) * away, out[i + 1] + Math.sin(turn) * away];
    if (Math.abs(x) < HALF - 2 && Math.abs(z) < HALF - 2 && around(lawn, x, z, 1.3) && !kept(x, z)) out.push(x, z, 0.9 + hash(x, z) * 0.9, TREE.bush);
  }
  return out;
}

/** Kind of the plants on the ground per cell. `top`: index of the area on top at a point, -1 = none */
export function coverOf({ tile, green, areaAt }: Site, top: (x: number, z: number) => number): Uint8Array {
  const out = new Uint8Array(COVER_N * COVER_N);
  for (let i = 0; i < COVER_N; i++) for (let j = 0; j < COVER_N; j++) {
    const [x, z] = [(i + 0.5) * COVER_CELL - HALF, (j + 0.5) * COVER_CELL - HALF];
    const [kind, k] = [areaAt(x, z), top(x, z)];
    const crop = k < 0 ? 0 : (tile.areas[k].crop ?? 0);
    out[i * COVER_N + j] = crop || (kind === AREA.wood ? COVER.wood
      : (kind < 0 || kind === AREA.grass || kind === AREA.scrub || kind === AREA.wetland) && green?.wild(x, z) ? COVER.meadow : COVER.lawn);
  }
  return out;
}

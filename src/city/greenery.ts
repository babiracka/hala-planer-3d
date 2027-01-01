import { type Ring, TILE_SIZE } from './tileFormat.ts';

/**
 * What grows where, seen from space: written by `scripts/city/build-greenery.py` in squares of 2 km, read by the tile
 * worker. Only erasable TypeScript and no other imports: Node runs this file as is.
 *
 * Little endian, gzipped: magic, version (u16); 1000 x 1000 cells of 2 m (row = x): height of the tree that stands
 * there (m), 0 = none, +128 = needles; 100 x 100 cells of 20 m: 1 = grass that nobody mows; then the fields of each of
 * the 4 x 4 tiles: their number (u16), for each its kind (u8), colour (RGB565), number of rings (u8), for each ring the
 * number of points (u16) and x, z in metres from the corner of the square (i16).
 */
export const SQUARE = 2000;
const PER = SQUARE / TILE_SIZE;
const TREES = SQUARE / 2;
const WILD = SQUARE / 20;
const MAGIC = 0x5247; // "GR"

export const CROP = { none: 0, cereal: 1, rape: 2, corn: 3, meadow: 4 } as const;

export interface Field { crop: number; colour: number; rings: Ring[] }
export interface Greenery {
  /** x, z from the tile's centre, height (m), 1 = needles ... */
  trees: number[];
  fields: Field[];
  /** Grass that nobody mows, at a point of the tile */
  wild: (x: number, z: number) => boolean;
}

/** Square a tile belongs to */
export const squareOf = (ix: number, iz: number): string => `${Math.floor(ix / PER)}_${Math.floor(iz / PER)}`;

/** `data`: the unpacked square. Null if it is not one of this version */
export function decodeGreenery(data: ArrayBuffer, ix: number, iz: number): Greenery | null {
  const buf = new DataView(data);
  if (buf.getUint16(0, true) !== MAGIC || buf.getUint16(2, true) !== 1) return null;
  const [ti, tj] = [((ix % PER) + PER) % PER, ((iz % PER) + PER) % PER];
  const [cx, cz] = [(ti + 0.5) * TILE_SIZE, (tj + 0.5) * TILE_SIZE];
  const cells = new Uint8Array(data, 4, TREES * TREES);
  const wild = new Uint8Array(data, 4 + TREES * TREES, WILD * WILD);
  const trees: number[] = [];
  const n = TREES / PER;
  for (let a = ti * n; a < (ti + 1) * n; a++) for (let b = tj * n; b < (tj + 1) * n; b++) {
    const v = cells[a * TREES + b];
    if (v) trees.push(a * 2 + 1 - cx, b * 2 + 1 - cz, v & 127, v >> 7);
  }
  let o = 4 + TREES * TREES + WILD * WILD;
  const fields: Field[] = [];
  for (let t = 0; t <= ti * PER + tj; t++) {
    const count = buf.getUint16(o, true);
    o += 2;
    for (let k = 0; k < count; k++) {
      const field: Field = { crop: buf.getUint8(o), colour: buf.getUint16(o + 1, true), rings: [] };
      const rings = buf.getUint8(o + 3);
      o += 4;
      for (let r = 0; r < rings; r++) {
        const points = buf.getUint16(o, true);
        o += 2;
        if (t === ti * PER + tj) field.rings.push(Array.from({ length: points * 2 }, (_, i) => buf.getInt16(o + i * 2, true) - (i % 2 ? cz : cx)));
        o += points * 4;
      }
      if (field.rings.length) fields.push(field);
    }
  }
  return {
    trees, fields,
    wild: (x, z) => wild[Math.max(0, Math.min(WILD - 1, Math.floor((x + cx) / 20))) * WILD + Math.max(0, Math.min(WILD - 1, Math.floor((z + cz) / 20)))] === 1,
  };
}

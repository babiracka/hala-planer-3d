import { POINT_STEP, TILE_SIZE } from './tileFormat.ts';

/**
 * public/lamps-city.bin: the street lamps of the whole city by tile, written by scripts/city/build-lamps.mjs.
 * Little endian: u16 magic, u16 tiles; per tile i16 ix, i16 iz, u16 lamps; per lamp x, z from the middle of the
 * tile (int16, 2 cm), height of its foot above the yard of the hall (int16, cm), direction of its arm (256 = once
 * round), kind. No dependencies and only erasable TypeScript: Node runs this file as is.
 */
export const LAMP = { street: 0, tall: 1, old: 2 } as const;
/** Height of the light above the foot, and how far it hangs out over the street (m) */
export const LAMP_SIZE: ReadonlyArray<{ height: number; arm: number }> = [
  { height: 8, arm: 1.5 }, { height: 11, arm: 2.2 }, { height: 4.2, arm: 0 },
];
/** Numbers per lamp: x, z (world), y, heading of the arm (x = sin, z = cos), kind */
export const LAMP_N = 5;
const MAGIC = 0x504c; // "LP"

/** Lamps by tile, "ix_iz" */
export function encodeLamps(tiles: Map<string, number[]>): Uint8Array {
  let size = 4;
  tiles.forEach((l) => { size += 6 + (l.length / LAMP_N) * 8; });
  const buf = new DataView(new ArrayBuffer(size));
  buf.setUint16(0, MAGIC, true);
  buf.setUint16(2, tiles.size, true);
  let o = 4;
  tiles.forEach((l, key) => {
    const [ix, iz] = key.split('_').map(Number);
    buf.setInt16(o, ix, true); buf.setInt16(o + 2, iz, true); buf.setUint16(o + 4, l.length / LAMP_N, true); o += 6;
    for (let i = 0; i < l.length; i += LAMP_N, o += 8) {
      buf.setInt16(o, Math.round((l[i] - (ix + 0.5) * TILE_SIZE) / POINT_STEP), true);
      buf.setInt16(o + 2, Math.round((l[i + 1] - (iz + 0.5) * TILE_SIZE) / POINT_STEP), true);
      buf.setInt16(o + 4, Math.round(l[i + 2] * 100), true);
      buf.setUint8(o + 6, Math.round((l[i + 3] / (Math.PI * 2)) * 256) & 255);
      buf.setUint8(o + 7, l[i + 4]);
    }
  });
  return new Uint8Array(buf.buffer);
}

export function decodeLamps(data: ArrayBuffer): Map<string, Float64Array> {
  const buf = new DataView(data);
  if (buf.getUint16(0, true) !== MAGIC) throw new Error('not a list of lamps');
  const out = new Map<string, Float64Array>();
  let o = 4;
  for (let t = buf.getUint16(2, true); t > 0; t--) {
    const [ix, iz, n] = [buf.getInt16(o, true), buf.getInt16(o + 2, true), buf.getUint16(o + 4, true)];
    o += 6;
    const l = new Float64Array(n * LAMP_N);
    for (let i = 0; i < l.length; i += LAMP_N, o += 8) {
      l[i] = (ix + 0.5) * TILE_SIZE + buf.getInt16(o, true) * POINT_STEP;
      l[i + 1] = (iz + 0.5) * TILE_SIZE + buf.getInt16(o + 2, true) * POINT_STEP;
      l[i + 2] = buf.getInt16(o + 4, true) / 100;
      l[i + 3] = (buf.getUint8(o + 6) / 256) * Math.PI * 2;
      l[i + 4] = buf.getUint8(o + 7);
    }
    out.set(`${ix}_${iz}`, l);
  }
  return out;
}

/** Finished tiles of a folder, to be changed in place and written back. Whatever is not touched stays the same byte for byte. */
import fs from 'node:fs';
import path from 'node:path';
import { appendPhoto, decodeTile, encodeTile, TILE_SIZE as T } from '../../src/city/tileFormat.ts';

const encode = (t) => { const b = encodeTile(t); return t.areas.some((a) => a.photo !== undefined) || t.buildings.some((q) => q.photo !== undefined) ? appendPhoto(b, t.areas.map((a) => a.photo ?? 0), t.buildings.map((q) => q.photo ?? 0)) : b; };

/** "ix_iz" -> the tile and the middle it is measured from */
export function readTiles(dir) {
  const tiles = new Map();
  for (const f of fs.readdirSync(dir)) {
    const m = /^(-?\d+)_(-?\d+)\.bin$/.exec(f);
    if (!m) continue;
    const data = fs.readFileSync(path.join(dir, f)), t = decodeTile(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
    if (t.base) throw new Error('not for mountain tiles');
    delete t.base; delete t.step; // encodeTile takes tiles without them for ordinary ones
    // Written as whole steps, cut off rather than rounded: 0.3 must not come out as 2 of them
    const up = (list, ...keys) => { for (const q of list) for (const key of keys) q[key] += 1e-6; };
    up(t.lines, 'width'); up(t.decks, 'width'); up(t.buildings, 'drop'); up(t.passages, 'half'); up(t.bumps, 'dir', 'half', 'length');
    if (!Buffer.from(encode(t)).equals(data)) throw new Error(`${f}: does not come out as it went in`);
    tiles.set(`${m[1]}_${m[2]}`, { t, ox: (+m[1] + 0.5) * T, oz: (+m[2] + 0.5) * T });
  }
  return tiles;
}

/** Writes the tiles named by `keys`, and a new version so that browsers fetch them again */
export function writeTiles(dir, tiles, keys) {
  for (const k of keys) fs.writeFileSync(path.join(dir, `${k}.bin`), Buffer.from(encode(tiles.get(k).t)));
  if (!keys.length) return;
  const f = path.join(dir, 'index.json'), list = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...list, v: `${list.v.split('-')[0]}-${Date.now().toString(36)}` }));
}

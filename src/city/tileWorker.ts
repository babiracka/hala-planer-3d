import { withLandmarks } from './landmarks/sites';
import { decodeTile } from './tileFormat';
import { buildTile, type MeshArrays, type TileResult } from './tileMesh';

/** Fetches a tile and turns it into vertex arrays off the main thread */
export type TileRequest = { key: number; url: string };
export type TileReply = { key: number; tile: TileResult | null; bytes: number; ms: number };

self.onmessage = async (e: MessageEvent<TileRequest>) => {
  const { key, url } = e.data;
  try {
    const res = await fetch(url);
    // A dev server answers unknown paths with index.html
    if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(`HTTP ${res.status}`);
    const data = await res.arrayBuffer();
    const t0 = performance.now();
    const tile = buildTile(withLandmarks(decodeTile(data), Math.floor(key / 1024) - 512, (key % 1024) - 512));
    const moved: ArrayBufferLike[] = [tile.trees.buffer, tile.raster.buffer, tile.heights.buffer, tile.walls.buffer, tile.wallY.buffer, tile.wallStart.buffer, tile.wallItems.buffer,
      tile.decks.buffer, tile.deckStart.buffer, tile.deckItems.buffer, tile.bumps.buffer, tile.kerbs.buffer, tile.kerbStart.buffer, tile.kerbItems.buffer];
    for (const m of [tile.base, tile.overlay, tile.buildings] as Array<MeshArrays | null>) {
      if (m) moved.push(m.pos.buffer, m.norm.buffer, m.color.buffer, m.uv.buffer, m.index.buffer);
    }
    const reply: TileReply = { key, tile, bytes: data.byteLength, ms: performance.now() - t0 };
    (self as unknown as Worker).postMessage(reply, moved as Transferable[]);
  } catch {
    (self as unknown as Worker).postMessage({ key, tile: null, bytes: 0, ms: 0 } satisfies TileReply);
  }
};

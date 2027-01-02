import stops from '../travel/stops.json';
import { assetUrl, folderVersion } from '../utils/assetUrl';
import { isLandmarkGround, setRentableSites, withLandmarks } from './landmarks/sites';
import { withPolicePlots } from '../police/cutPlots';
import { isOnPolicePlot } from '../police/stations';
import { decodeDitches } from './ditches';
import { decodeGreenery, squareOf } from './greenery';
import { decodeTile, shapeLines, TILE_SIZE } from './tileFormat';
import { decodeRoad, RoadIndex, VERGE } from './mountainRoad';
import { SIGNAL_FILES, type SignalFile } from '../traffic/signalPlan';
import { withPoznanPiers, withSiteGround } from './siteGround';
import { decodeRelief, withRelief } from './relief';
import { trailsOnTile } from '../offroad/trailGround';
import { buildTile, type MeshArrays, type TileResult } from './tileMesh';

/** Fetches a tile and turns it into vertex arrays off the main thread */
export type TileRequest = {
  key: number;
  url: string;
  /** The road of a mountain region: it is not part of the tiles, but nothing may grow on it */
  road?: string;
  /** Folders of the squares of greenery.ts and relief.ts */
  green: string;
  relief: string;
  /** The rentable halls stand in their places (normal mode): only the main thread knows */
  rent: boolean;
};
export type TileReply = { key: number; tile: TileResult | null; bytes: number; ms: number };

const SHELTERS = (stops as unknown as Array<[unknown, unknown, unknown, number[]]>).flatMap(([, , , p]) => Array.from({ length: p.length / 3 }, (_, i) => p.slice(i * 3, i * 3 + 3)));

/** Posts where buses stop, for painting */
const BUSES = (stops as unknown as Array<[unknown, unknown, number, number[]]>).flatMap(([, , kind, p]) => (kind & 1 ? Array.from({ length: p.length / 3 }, (_, i) => p.slice(i * 3, i * 3 + 2)) : []));

let ditches: Promise<Map<string, number[]>> | null = null;
/** Ditches of all regions, fetched once. A server without the file: none; a lost connection: the tile is asked for again */
function getDitches(): Promise<Map<string, number[]>> {
  ditches ??= fetch(assetUrl('ditches-city.bin'))
    .then(async (r) => (!r.ok || r.headers.get('content-type')?.includes('text/html') ? new Map<string, number[]>() : decodeDitches(await r.arrayBuffer())))
    .catch((e) => { ditches = null; throw e; });
  return ditches;
}

let lights: Promise<number[][]> | null = null;
/** Stop lines at the lights, for painting: x, z, height, direction ... Fetched once; without the file there are none */
function getLights(): Promise<number[][]> {
  lights ??= Promise.all(SIGNAL_FILES.map((f) => fetch(assetUrl(f))
    .then(async (r) => (!r.ok || r.headers.get('content-type')?.includes('text/html') ? [] : ((await r.json()) as SignalFile).lines))))
    .then((all) => all.flat())
    .catch((e) => { lights = null; throw e; });
  return lights;
}

let road: { url: string; index: Promise<RoadIndex> } | null = null;
/** The browser has the file already: the game loads it before the tiles. Without it the tile is asked for again */
function getRoad(url: string): Promise<RoadIndex> {
  if (road?.url !== url) {
    const index = fetch(url).then(async (r) => {
      if (!r.ok || r.headers.get('content-type')?.includes('text/html')) throw new Error(`HTTP ${r.status}`);
      return new RoadIndex(decodeRoad(await r.arrayBuffer()));
    });
    index.catch(() => { if (road?.index === index) road = null; });
    road = { url, index };
  }
  return road.index;
}

/** The last few squares of trees and fields and of finer ground, unpacked: each holds 16 tiles */
const squares = new Map<string, Promise<ArrayBuffer | null>>();
/** Without its square a tile has the trees of the map and the coarse ground; a lost connection: the tile is asked for again */
function getSquare(folder: string, square: string): Promise<ArrayBuffer | null> {
  const name = folder + square;
  let found = squares.get(name);
  if (!found) {
    found = fetch(`${name}.bin${folderVersion(folder.endsWith('/green/') ? 'green' : 'relief')}`).then(async (r) => {
      if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (!r.ok || r.headers.get('content-type')?.includes('text/html')) return null;
      const packed = new Uint8Array(await r.arrayBuffer());
      // Some servers say that the file is packed, then the browser has unpacked it already
      if (packed[0] !== 0x1f || packed[1] !== 0x8b) return packed.buffer;
      return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    });
    found.catch(() => { squares.delete(name); });
  }
  squares.delete(name);
  squares.set(name, found);
  if (squares.size > 12) squares.delete(squares.keys().next().value!);
  return found;
}

self.onmessage = async (e: MessageEvent<TileRequest>) => {
  const { key, url, road: roadUrl, green, relief, rent } = e.data;
  setRentableSites(rent);
  try {
    const at = [Math.floor(key / 1024) - 512, (key % 1024) - 512] as const;
    const [res, dug, waits, strip, plants, fine] = await Promise.all([fetch(url), getDitches(), getLights(), roadUrl ? getRoad(roadUrl) : null, getSquare(green, squareOf(...at)), getSquare(relief, squareOf(...at))]);
    // A dev server answers unknown paths with index.html
    if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(`HTTP ${res.status}`);
    const data = await res.arrayBuffer();
    const t0 = performance.now();
    const [ix, iz] = [Math.floor(key / 1024) - 512, (key % 1024) - 512];
    const [ox, oz] = [(ix + 0.5) * TILE_SIZE, (iz + 0.5) * TILE_SIZE];
    // The shelters stand on either side of their signs
    const shelters = SHELTERS.filter(([x, z]) => Math.abs(x - ox) < TILE_SIZE / 2 + 5 && Math.abs(z - oz) < TILE_SIZE / 2 + 5);
    const onRoad = (x: number, z: number) => {
      if (!strip) return false;
      const { i, d } = strip.locate(x, z);
      return i >= 0 && Math.abs(d) < strip.road.half[i] + VERGE;
    };
    const bare = (x: number, z: number) => isLandmarkGround(x + ox, z + oz) || isOnPolicePlot(x + ox, z + oz) || onRoad(x + ox, z + oz) || shelters.some(([a, b]) => Math.hypot(x + ox - a, z + oz - b) < 4.6);
    const stops = waits.filter(([x, z]) => Math.abs(x - ox) < TILE_SIZE / 2 + 30 && Math.abs(z - oz) < TILE_SIZE / 2 + 30).flatMap(([x, z, , yaw]) => [x - ox, z - oz, Math.sin(yaw), Math.cos(yaw)]);
    const buses = BUSES.filter(([x, z]) => Math.abs(x - ox) < TILE_SIZE / 2 + 30 && Math.abs(z - oz) < TILE_SIZE / 2 + 30).flatMap(([x, z]) => [x - ox, z - oz]);
    const whole = withPolicePlots(withPoznanPiers(withLandmarks(withSiteGround(shapeLines(decodeTile(data)), ix, iz), ix, iz), ix, iz), ix, iz);
    const tile = buildTile(withRelief(whole, fine && decodeRelief(fine, ix, iz)), dug.get(`${ix}_${iz}`), ix, iz, bare, stops, plants && decodeGreenery(plants, ix, iz), trailsOnTile(ix, iz), buses);
    const moved: ArrayBufferLike[] = [tile.trees.buffer, tile.cover.buffer, tile.raster.buffer, tile.heights.buffer, tile.walls.buffer, tile.wallY.buffer, tile.wallStart.buffer, tile.wallItems.buffer,
      tile.decks.buffer, tile.deckStart.buffer, tile.deckItems.buffer, tile.bumps.buffer, tile.kerbs.buffer, tile.kerbStart.buffer, tile.kerbItems.buffer,
      tile.ditches.buffer, tile.ditchStart.buffer, tile.ditchItems.buffer, tile.parked.buffer, tile.walks.buffer];
    for (const m of [tile.base, tile.overlay, tile.buildings] as Array<MeshArrays | null>) {
      if (m) moved.push(m.pos.buffer, m.norm.buffer, m.color.buffer, m.uv.buffer, m.index.buffer);
    }
    const reply: TileReply = { key, tile, bytes: data.byteLength, ms: performance.now() - t0 };
    (self as unknown as Worker).postMessage(reply, moved as Transferable[]);
  } catch {
    (self as unknown as Worker).postMessage({ key, tile: null, bytes: 0, ms: 0 } satisfies TileReply);
  }
};

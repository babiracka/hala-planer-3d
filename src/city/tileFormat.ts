/**
 * Binary city tile: 500 x 500 m, written by `scripts/city/build-tiles.mjs`, read by the tile worker.
 *
 * Little endian. Points are int16 pairs (x, z) in steps of 2 cm from the tile's CENTRE, so a building may
 * reach 400 m past the edge of its tile. Heights are int16 centimetres above the ground at the hall. No dependencies and only erasable TypeScript: Node runs this file as is.
 */
export const TILE_SIZE = 500;
export const POINT_STEP = 0.02;
/** Terrain grid: a height every 20 m, 26 x 26 per tile, edges shared with the neighbours */
export const HEIGHT_STEP = 20;
export const HEIGHT_N = TILE_SIZE / HEIGHT_STEP + 1;
const MAGIC = 0x3257; // "W2"
/** The same with a grid of its own (u8, metres) and a base height (int16, metres) that all heights in it start from */
const MAGIC_REGION = 0x5257; // "WR"

/** Ground areas, in painting order (later ones cover earlier ones) */
export const AREA = {
  residential: 0, built: 1, farmland: 2, wetland: 3, park: 4, grass: 5, scrub: 6, wood: 7,
  sand: 8, pitch: 9, parking: 10, plaza: 11, water: 12, bridge: 13,
} as const;

/** Lines, in painting order */
export const LINE = {
  stream: 0, rail: 1, tram: 2, path: 3, footway: 4, cycleway: 5, track: 6, service: 7, living: 8,
  residential: 9, tertiary: 10, secondary: 11, primary: 12, trunk: 13, motorway: 14,
} as const;

/** What a line is made of: setts = natural stone, pavers = concrete blocks and bricks (part of `setts` in older tiles) */
export const PAVE = { asphalt: 0, concrete: 1, setts: 2, gravel: 3, pavers: 4 } as const;

export const BUILDING = {
  block: 0, tenement: 1, house: 2, industrial: 3, garage: 4, public: 5, office: 6, church: 7, plain: 8,
  /** One storey with gates, whatever its height. Never in the file: only for sites that are built by hand */
  workshop: 9,
} as const;

/** Building flags */
export const B_GABLE = 1;
/** Stands on posts (petrol station roof, raised storey): no collision, open underneath */
export const B_RAISED = 2;
/** Collision only: drawn by a neighbouring tile or by a landmark model */
export const B_HIDDEN = 4;
/** Drawn only: a part of a building whose outline does the colliding */
export const B_SHELL = 8;
/** Roof rises to a point over the middle (spires, domes, tents) */
export const B_PYRAMID = 16;

export const L_ONEWAY = 1;
export const L_MARKED = 2;
export const L_BRIDGE = 4;
/** Street with a pavement beside it: drawn with kerbs (older tiles lack this flag and the next two) */
export const L_KERB = 8;
/** Footway across a street with a zebra on it; with traffic lights */
export const L_CROSSING = 16;
export const L_SIGNALS = 32;

/** Speed bumps, `traffic_calming` in OpenStreetMap; `wave`: earth on an off-road trail, never in the file */
export const BUMP = { bump: 0, hump: 1, table: 2, cushion: 3, rumble: 4, wave: 5 } as const;

export type Ring = number[]; // x0, z0, x1, z1 ... in metres from the tile centre, not closed

export interface TileArea {
  kind: number;
  rings: Ring[];
  /** RGB565 from the aerial photo, 0 = the usual colour of its kind */
  photo?: number;
  /** What grows on it: CROP in greenery.ts. Never in the file */
  crop?: number;
  /** Newly laid asphalt. Never in the file */
  fresh?: boolean;
}
export interface TileLine {
  kind: number; pave: number; flags: number; width: number; pts: Ring;
  /** Newly laid asphalt. Never in the file */
  fresh?: boolean;
  /** Lanes against and along its direction, left to right; `turns`: TURN of each, missing = nobody knows */
  lanes?: { back: number; fwd: number; turns?: number[] };
  /** How it is drawn where its lanes change (scripts/city/lay-lanes.mjs); `pts` keep the plain axis, which joins the other streets */
  shape?: LaneShape;
  /** Per point of `pts`, once `shapeLines` has put the shape in its place */
  widths?: number[];
  bounds?: number[][];
}
/** Middle of the road, its width and the edges of its lanes (m to the right of the middle) at every point; `y` on decks */
export interface LaneShape { pts: Ring; widths: number[]; bounds: number[][]; y?: number[] }
/** Ways a lane may go, as a sum */
export const TURN = { left: 1, on: 2, right: 4 } as const;
/** Road, path or railway above the terrain: a bridge (L_BRIDGE, open underneath) or the embankment leading to it */
export interface TileDeck extends TileLine { y: number[] }
export interface TileBuilding {
  /** Ground at the building, and how far below that its lowest corner reaches (m) */
  ground: number;
  drop: number;
  kind: number;
  flags: number;
  variant: number;
  /** Top of the walls, underside, and how far the roof rises above the walls (m) */
  height: number;
  minHeight: number;
  roofHeight: number;
  /** RGB565 from the map, 0 = pick from the palette of its kind */
  wall: number;
  roof: number;
  /** RGB565 of the roof on the aerial photo, 0 = unknown */
  photo?: number;
  rings: Ring[];
  /** Drawn by the model of a landmark. Never in the file */
  model?: boolean;
  /** Cut in two over a police station: storeys one passes under, or what is left of the ground floor. Never in the file */
  part?: { of: TileBuilding; upper: boolean; roof: boolean };
}
/** Way through a building (archway): walls within `half` metres of it do not collide */
export interface TilePassage {
  half: number;
  pts: Ring;
  /** Belongs to the model of a landmark, which has its own walls and ceiling there. Never in the file */
  model?: boolean;
}

/** Speed bump across a street: centre, direction of the street (radians, 0..pi, from +x towards +z), half of the street's width, length along the street (m) */
export interface TileBump { x: number; z: number; dir: number; half: number; length: number; kind: number }

export interface CityTile {
  /** Ground rectangles x0, z0, x1, z1: the whole tile, less the area of the hall's own map */
  cells: number[][];
  /** n x n ground heights (m), index ix * n + iz; n = HEIGHT_N, or more in a region with a finer grid */
  heights: Float32Array;
  /** Mountain regions: spacing of `heights` (m), and what to add to every height in the tile */
  step?: number;
  base?: number;
  /** Finer `heights` laid over a tile of the city: which cells of the usual grid (ix * 25 + iz) differ from it. Never in the file */
  uneven?: Uint8Array;
  areas: TileArea[];
  decks: TileDeck[];
  lines: TileLine[];
  buildings: TileBuilding[];
  passages: TilePassage[];
  trees: Ring;
  /** Also listed by a neighbouring tile that the bump reaches into */
  bumps: TileBump[];
  /** Floors, ramps and railings of landmarks: for physics only, never in the file */
  plates?: Plate[];
  rails?: Rail[];
  /** Their bays: x, z, heading, height ... */
  bays?: number[];
  /** Where nobody else parks because of them */
  taken?: Ring[];
  spans?: Span[];
}

/** Bridges in here have piers only at these distances (m) from a point along a direction */
export interface Span { within: Ring; x: number; z: number; ux: number; uz: number; at: readonly number[] }

/** Stretch of a floor or ramp one can drive on: from a to b, heights at both ends, half of its width. Its ends are round */
export interface Plate { ax: number; az: number; bx: number; bz: number; ya: number; yb: number; half: number }
/** Wall between two heights: passed under below `lo` and over above `hi` */
export interface Rail { ax: number; az: number; bx: number; bz: number; lo: number; hi: number }

// Optional sections after the trees, each with a mark of its own; older tiles end before them
const PHOTO = 0x4850; // "PH"
const BUMPS = 0x5542; // "BU"
const LANES = 0x4e4c; // "LN"

/**
 * Colours read off the aerial photo (`scripts/city/aerial.mjs`), appended to a finished tile: the tile itself
 * stays as it is byte for byte.
 */
export function appendPhoto(tile: Uint8Array, areas: number[], roofs: number[]): Uint8Array {
  const out = new Uint8Array(tile.length + 2 * (1 + areas.length + roofs.length));
  out.set(tile);
  const buf = new DataView(out.buffer, tile.length);
  [PHOTO, ...areas, ...roofs].forEach((v, i) => buf.setUint16(i * 2, v, true));
  return out;
}

export function encodeTile(t: CityTile): Uint8Array {
  let buf = new DataView(new ArrayBuffer(1 << 16));
  let o = 0;
  const need = (n: number) => {
    if (o + n <= buf.byteLength) return;
    const next = new Uint8Array(Math.max(buf.byteLength * 2, o + n));
    next.set(new Uint8Array(buf.buffer));
    buf = new DataView(next.buffer);
  };
  const u8 = (v: number) => { need(1); buf.setUint8(o, v); o += 1; };
  const u16 = (v: number) => { need(2); buf.setUint16(o, Math.min(65535, Math.max(0, Math.round(v))), true); o += 2; };
  const i16 = (v: number) => { need(2); buf.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(v))), true); o += 2; };
  const pts = (p: Ring) => { u16(p.length / 2); for (const v of p) i16(v / POINT_STEP); };
  const rings = (r: Ring[]) => { u8(r.length); r.forEach(pts); };
  if (t.base === undefined) u16(MAGIC);
  else { u16(MAGIC_REGION); u8(t.step ?? HEIGHT_STEP); i16(t.base); }
  u16(t.cells.length); t.cells.forEach((c) => c.forEach((v) => i16(v / POINT_STEP)));
  for (let i = 0; i < t.heights.length; i++) i16(t.heights[i] * 100);
  u16(t.areas.length); for (const a of t.areas) { u8(a.kind); rings(a.rings); }
  u16(t.lines.length); for (const l of t.lines) { u8(l.kind); u8(l.pave); u8(l.flags); u8(l.width * 5); pts(l.pts); }
  u16(t.decks.length); for (const d of t.decks) { u8(d.kind); u8(d.pave); u8(d.flags); u8(d.width * 5); pts(d.pts); d.y.forEach((v) => i16(v * 100)); }
  u16(t.buildings.length);
  for (const b of t.buildings) { u8(b.kind); u8(b.flags); i16(b.ground * 100); u8(Math.min(25, b.drop) * 10); u8(b.variant); u16(b.height * 10); u16(b.minHeight * 10); u8(b.roofHeight * 4); u16(b.wall); u16(b.roof); rings(b.rings); }
  u16(t.passages.length); for (const p of t.passages) { u8(p.half * 20); pts(p.pts); }
  pts(t.trees);
  if (t.bumps.length) { u16(BUMPS); u16(t.bumps.length); for (const b of t.bumps) { i16(b.x / POINT_STEP); i16(b.z / POINT_STEP); u8(((b.dir / Math.PI) * 256) & 255); u8(b.half * 10); u8(Math.min(25.5, b.length) * 10); u8(b.kind); } }
  const laid = [...t.lines, ...t.decks].flatMap((l, i) => (l.lanes ? [[i, l, l.lanes] as const] : []));
  if (laid.length) {
    u16(LANES); u16(laid.length);
    for (const [i, l, { back, fwd, turns }] of laid) {
      u16(i); u8(back); u8(fwd); u8(turns ? 1 : 0); turns?.forEach(u8);
      const s = l.shape;
      u16(s ? s.widths.length : 0);
      s?.widths.forEach((w, k) => { i16(s.pts[k * 2] / POINT_STEP); i16(s.pts[k * 2 + 1] / POINT_STEP); i16((s.y?.[k] ?? 0) * 100); u16(w * 100); s.bounds[k].forEach((v) => i16(v * 100)); });
    }
  }
  return new Uint8Array(buf.buffer, 0, o);
}

export function decodeTile(data: ArrayBuffer): CityTile {
  const buf = new DataView(data);
  let o = 0;
  const u8 = () => buf.getUint8(o++);
  const u16 = () => { o += 2; return buf.getUint16(o - 2, true); };
  const i16 = () => { o += 2; return buf.getInt16(o - 2, true); };
  const list = <T,>(fn: () => T): T[] => { const n = u16(); const out: T[] = []; for (let i = 0; i < n; i++) out.push(fn()); return out; };
  const pts = (): Ring => { const n = u16() * 2; const out: Ring = new Array(n); for (let i = 0; i < n; i++) out[i] = i16() * POINT_STEP; return out; };
  const rings = (): Ring[] => { const n = u8(); const out: Ring[] = []; for (let i = 0; i < n; i++) out.push(pts()); return out; };
  const magic = u16();
  if (magic !== MAGIC && magic !== MAGIC_REGION) throw new Error('not a city tile');
  const own = magic === MAGIC_REGION ? { step: u8(), base: i16() } : { step: HEIGHT_STEP, base: 0 };
  const n = TILE_SIZE / own.step + 1;
  const tile: CityTile = {
    ...own,
    cells: list(() => [i16(), i16(), i16(), i16()].map((v) => v * POINT_STEP)),
    heights: Float32Array.from({ length: n * n }, () => i16() / 100),
    areas: list(() => ({ kind: u8(), rings: rings() })),
    lines: list(() => ({ kind: u8(), pave: u8(), flags: u8(), width: u8() / 5, pts: pts() })),
    decks: list(() => {
      const d = { kind: u8(), pave: u8(), flags: u8(), width: u8() / 5, pts: pts() };
      return { ...d, y: Array.from({ length: d.pts.length / 2 }, () => i16() / 100) };
    }),
    buildings: list(() => ({ kind: u8(), flags: u8(), ground: i16() / 100, drop: u8() / 10, variant: u8(), height: u16() / 10, minHeight: u16() / 10, roofHeight: u8() / 4, wall: u16(), roof: u16(), rings: rings() })),
    passages: list(() => ({ half: u8() / 20, pts: pts() })),
    trees: pts(),
    bumps: [],
  };
  while (o + 2 <= data.byteLength) {
    const mark = u16();
    if (mark === BUMPS) tile.bumps = list(() => ({ x: i16() * POINT_STEP, z: i16() * POINT_STEP, dir: (u8() / 256) * Math.PI, half: u8() / 10, length: u8() / 10, kind: u8() }));
    else if (mark === LANES) {
      const all: TileLine[] = [...tile.lines, ...tile.decks];
      list(() => {
        const [i, back, fwd, known] = [u16(), u8(), u8(), u8()];
        const lanes = { back, fwd, turns: known ? Array.from({ length: back + fwd }, u8) : undefined };
        const s: LaneShape = { pts: [], widths: [], bounds: [], y: [] };
        for (let n = u16(); n > 0; n--) { s.pts.push(i16() * POINT_STEP, i16() * POINT_STEP); s.y!.push(i16() / 100); s.widths.push(u16() / 100); s.bounds.push(Array.from({ length: back + fwd + 1 }, () => i16() / 100)); }
        if (!all[i]) return;
        all[i].lanes = lanes;
        if (i < tile.lines.length) delete s.y;
        if (s.widths.length) all[i].shape = s;
      });
    } else if (mark === PHOTO) {
      for (const a of tile.areas) a.photo = u16();
      for (const b of tile.buildings) b.photo = u16();
    } else break;
  }
  return tile;
}

/** Puts the streets whose lanes change into their real shape, for drawing and driving. Scripts keep the plain axes */
export function shapeLines(tile: CityTile): CityTile {
  const put = <L extends TileLine>(l: L): L => {
    if (!l.shape) return l;
    const { pts, widths, bounds, y } = l.shape;
    return { ...l, pts, widths, bounds, shape: undefined, ...('y' in l ? { y } : {}) };
  };
  return { ...tile, lines: tile.lines.map(put), decks: tile.decks.map(put) };
}

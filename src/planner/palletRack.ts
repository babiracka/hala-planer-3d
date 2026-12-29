/**
 * Pallet racks: the standard sizes and what follows from them. Sources, seen in December 2026:
 *  [H] Hoffmann data sheets of a rack with S610-M18-U frames, 991202 and 991212
 *      cdn.hoffmann-group.com/dsh/pl-PL/dsh_pl-pl_2619811.pdf, ..._2619848.pdf
 *  [S] SSI Schaefer PR 600, general catalogue 2023, chapter C (frames C6, beams C7)
 *      ssi-schaefer.com/resource/blob/1193146/63e9e96a4c9504c0477820c384e37498/pallet-racking-systems-dam-download-en-15750--data.pdf
 *  [M] Shop sets of MAG-COMPLEX: beams 2700 mm for 3 x 500 or 3 x 1000 kg, mag-complex.pl/sklep/regal-paletowy-b16
 * Good for planning the room, not for loading a real rack: there the maker's plate counts.
 */

/** Millimetres and kilograms, as in the catalogues. Links keep these numbers */
export interface PalletRack {
  /** Clear width between two frames */
  beam: number;
  /** Height of the frames */
  height: number;
  depth: number;
  /** Bays in a row; neighbours share a frame */
  bays: number;
  /** Beam levels. Pallets also stand on the floor below them */
  levels: number;
  /** The heaviest pallet it is meant for */
  load: number;
  /** Draw pallets with goods on it */
  pallets: boolean;
}

/** 2, 3 or 4 EUR pallets with their short side to the aisle: n x 800 + (n + 1) x 75 is 1825 and 2700 */
export const RACK_BEAMS = [1825, 2700, 3600] as const;
/** [H] has 2500, 3000, 3500. Higher ones do not fit under our 3.7 m */
export const RACK_HEIGHTS = [2000, 2500, 3000, 3500] as const;
/** [S]: 1100 for pallets put in lengthwise, 850 for those put in sideways */
export const RACK_DEPTHS = [850, 1100] as const;
/** 500 and 1000 are the classes of [M] */
export const RACK_LOADS = [500, 700, 1000] as const;
export const MAX_BAYS = 4;

export const DEFAULT_PALLET_RACK: PalletRack = { beam: 2700, height: 3000, depth: 1100, bays: 1, levels: 2, load: 500, pallets: true };

/** [H]: "nominal length + number of frames x 86 mm" */
export const UPRIGHT = 86;
/** [H], [S]: beams hook in every 50 mm */
export const HOLE_PITCH = 50;
/** EUR pallet */
export const PALLET = { length: 1200, width: 800, height: 144 } as const;
/** Between pallets, and between a pallet and a frame: what the standard beams leave */
const SIDE_GAP = 75;
/** [H]: goods stay about 100 mm below the next level or the ceiling */
const TOP_GAP = 100;
/** [H]: frames end 500 mm above the top level where people pass */
const FRAME_ABOVE = 500;
/** [S]: the most between two levels */
const MAX_PITCH = 2500;
/** Estimate: the least worth having, a pallet with half a metre of goods */
const MIN_PITCH = 700;
/** Estimate: goods are not stacked higher than this */
const MAX_GOODS = 900;
/** Goods on the top level end here: 100 mm below the ceiling of our hall */
const CEILING = 3600;
/** [H]: load of a bay with two pairs of 2700 mm beams, 5320 kg for frames of 3000 mm and 5395 kg for 3500. Used for every size, which is an estimate */
const FRAME_LOAD = 5320;

/** [S], CE profiles: height of the beam and load of a pair. 1825 takes the row of 1900 */
const PROFILES: Record<number, ReadonlyArray<readonly [height: number, load: number]>> = {
  1825: [[80, 2700], [100, 3600]],
  2700: [[80, 1500], [100, 2500], [110, 3000], [120, 3300]],
  3600: [[110, 1800], [120, 2200], [140, 2900]],
};

/** How many levels fit under a frame */
export const maxLevels = (height: number): number => Math.floor((height - FRAME_ABOVE) / MIN_PITCH);

const nearest = (list: readonly number[], raw: unknown, usual: number): number =>
  typeof raw === 'number' && Number.isFinite(raw) ? list.reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a)) : usual;
const whole = (raw: unknown, max: number, usual: number): number =>
  Math.max(1, Math.min(max, typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : usual));

/** From a save, a link or another player: only sizes that exist */
export function sanitizePalletRack(raw: unknown): PalletRack | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const usual = DEFAULT_PALLET_RACK;
  const height = nearest(RACK_HEIGHTS, r.height, usual.height);
  return {
    beam: nearest(RACK_BEAMS, r.beam, usual.beam),
    height,
    depth: nearest(RACK_DEPTHS, r.depth, usual.depth),
    bays: whole(r.bays, MAX_BAYS, usual.bays),
    levels: whole(r.levels, maxLevels(height), usual.levels),
    load: nearest(RACK_LOADS, r.load, usual.load),
    pallets: r.pallets !== false,
  };
}

/** Slot in the link. New numbers only at the end */
export type PalletRackTuple = [beam: number, height: number, depth: number, bays: number, levels: number, load: number, pallets: 0 | 1];
export const encodePalletRack = (r: PalletRack): PalletRackTuple => [r.beam, r.height, r.depth, r.bays, r.levels, r.load, r.pallets ? 1 : 0];
export const decodePalletRack = (raw: unknown): PalletRack | undefined =>
  Array.isArray(raw)
    ? sanitizePalletRack({ beam: raw[0], height: raw[1], depth: raw[2], bays: raw[3], levels: raw[4], load: raw[5], pallets: raw[6] !== 0 })
    : undefined;

export interface RackPlan {
  width: number;
  /** Of the frames, or of the goods when these are higher */
  top: number;
  /** Between the tops of two levels */
  pitch: number;
  beamHeight: number;
  /** From the floor or the top of a beam to the beam above */
  clear: number;
  /** Side of a pallet along the beam, and how many stand on one level of a bay */
  along: number;
  perLevel: number;
  /** All of them, the floor included */
  places: number;
  /** Of one level and of all the levels of a bay (kg) */
  levelLoad: number;
  bayLoad: number;
  /** The beam does not carry `load` on every place of a level; the frame does not carry all levels full */
  beamLimits: boolean;
  frameLimits: boolean;
  /** Height of the goods on a pallet: on the levels below, and on the top one */
  goods: number;
  topGoods: number;
}

export function planOf(r: PalletRack): RackPlan {
  const pitch = Math.min(MAX_PITCH, Math.floor((r.height - FRAME_ABOVE) / r.levels / HOLE_PITCH) * HOLE_PITCH);
  const along = r.depth < 1000 ? PALLET.length : PALLET.width;
  const perLevel = Math.floor((r.beam - SIDE_GAP) / (along + SIDE_GAP));
  const wanted = perLevel * r.load;
  const profiles = PROFILES[r.beam];
  const [beamHeight, beamLoad] = profiles.find(([, load]) => load >= wanted) ?? profiles[profiles.length - 1];
  const levelLoad = Math.min(wanted, beamLoad);
  const bayLoad = Math.min(levelLoad * r.levels, FRAME_LOAD);
  const clear = pitch - beamHeight;
  const goods = Math.min(MAX_GOODS, clear - TOP_GAP - PALLET.height);
  const topGoods = Math.min(MAX_GOODS, CEILING - pitch * r.levels - PALLET.height);
  return {
    width: r.bays * r.beam + (r.bays + 1) * UPRIGHT,
    top: r.pallets ? Math.max(r.height, pitch * r.levels + PALLET.height + topGoods) : r.height,
    pitch, beamHeight, clear, along, perLevel,
    places: perLevel * (r.levels + 1) * r.bays,
    levelLoad, bayLoad,
    beamLimits: levelLoad < wanted,
    frameLimits: bayLoad < levelLoad * r.levels,
    goods, topGoods,
  };
}

/** Width, length and height in metres */
export function palletRackSize(r: PalletRack = DEFAULT_PALLET_RACK): [number, number, number] {
  const { width, top } = planOf(r);
  return [width / 1000, r.depth / 1000, top / 1000];
}

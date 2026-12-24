import type { ObjectKind } from '../types';
import { fittedVariant, KIT_PARTS, KitPartId, BodyKitFields } from './bodyKit';

/**
 * How low each car can go and where its arches end, measured on the models with the factory wheels (mm).
 * Changing a GLB, the catalogue size or a body kit part means measuring again.
 */
type LowParts = 'frontLip' | 'rearLip' | 'sideSkirts' | 'fenders';

interface CarShape {
  /** Lowest point of the factory body */
  low: number;
  /** Lowest point of each kit variant, from variant 1 up */
  kit?: Record<LowParts, readonly number[]>;
  /** How far outside the factory tyre the flares end, per variant of `fenders`: [front, rear] */
  flare?: readonly (readonly [number, number])[];
}

const SHAPES: Partial<Record<ObjectKind, CarShape>> = {
  mazda_mx5_nb: {
    low: 193,
    kit: { frontLip: [196, 184, 184, 121, 121, 130, 135], rearLip: [265, 228, 193, 235, 234, 235], sideSkirts: [180, 174, 174, 136, 136, 180, 150, 135], fenders: [220, 217] },
    flare: [[102, 82], [112, 92]],
  },
  mazda_mx5_na: { low: 122 },
  mazda_mx5_na_stock: {
    low: 136,
    kit: { frontLip: [186, 174, 174, 111, 111], rearLip: [224, 183, 148, 190, 189], sideSkirts: [150, 144, 144, 106, 106], fenders: [180, 175] },
    flare: [[86, 68], [96, 75]],
  },
  bmw_e46_coupe: {
    low: 161,
    kit: { frontLip: [146, 134, 134, 101, 101], rearLip: [165, 146, 111, 153, 152], sideSkirts: [150, 144, 144, 106, 106], fenders: [177, 172] },
    flare: [[20, 33], [30, 43]],
  },
  bmw_e46_compact: {
    low: 166,
    kit: { frontLip: [151, 139, 139, 101, 101], rearLip: [171, 153, 118, 160, 159], sideSkirts: [155, 149, 149, 111, 111], fenders: [180, 174] },
    flare: [[24, 43], [34, 53]],
  },
  subaru_forester_mk2: {
    low: 255,
    kit: { frontLip: [316, 304, 304, 241, 241], rearLip: [320, 293, 258, 300, 299], sideSkirts: [255, 249, 249, 211, 211], fenders: [309, 308] },
    flare: [[48, 48], [58, 58]],
  },
  nissan_cube: {
    low: 194,
    kit: { frontLip: [206, 194, 194, 131, 131], rearLip: [224, 198, 163, 205, 204], sideSkirts: [180, 174, 174, 136, 136], fenders: [212, 208] },
    flare: [[56, 64], [66, 74]],
  },
  bmw_f11_laweta: {
    low: 218,
    kit: { frontLip: [241, 229, 229, 166, 166], rearLip: [322, 243, 208, 250, 249], sideSkirts: [205, 199, 199, 161, 161], fenders: [238, 233] },
    flare: [[61, 67], [71, 77]],
  },
  gokart_rental: { low: 45 },
  gokart_racing: { low: 45 },
  trabant: {
    low: 190,
    kit: { frontLip: [256, 244, 244, 181, 101], rearLip: [302, 223, 188, 201, 159], sideSkirts: [185, 179, 179, 141, 141], fenders: [233, 231] },
    flare: [[113, 106], [123, 116]],
  },
  mini_cooper_2000: {
    low: 123,
    kit: { frontLip: [171, 159, 159, 101, 101], rearLip: [180, 143, 108, 150, 149], sideSkirts: [145, 139, 139, 106, 106], fenders: [170, 164] },
    flare: [[56, 54], [66, 64]],
  },
  range_rover_p38: {
    low: 330,
    kit: { frontLip: [346, 334, 334, 271, 271], rearLip: [347, 323, 288, 330, 329], sideSkirts: [380, 374, 374, 336, 336], fenders: [368, 368] },
    flare: [[98, 102], [108, 112]],
  },
  mazda_rx7_fc: {
    low: 128,
    kit: { frontLip: [216, 204, 204, 141, 141], rearLip: [272, 193, 158, 200, 199], sideSkirts: [170, 164, 164, 126, 126], fenders: [208, 203] },
    flare: [[55, 70], [65, 80]],
  },
  nissan_300zx: {
    low: 128,
    kit: { frontLip: [206, 194, 194, 131, 131], rearLip: [262, 183, 148, 190, 189], sideSkirts: [160, 154, 154, 116, 116], fenders: [195, 189] },
    flare: [[52, 69], [62, 79]],
  },
  mazda_929_hb: {
    low: 128,
    kit: { frontLip: [246, 234, 234, 171, 171], rearLip: [228, 223, 188, 226, 229], sideSkirts: [190, 184, 184, 146, 146], fenders: [234, 230] },
    flare: [[66, 76], [76, 86]],
  },
  lexus_is200: {
    low: 128,
    kit: { frontLip: [186, 174, 174, 111, 111], rearLip: [212, 163, 128, 170, 169], sideSkirts: [160, 154, 154, 116, 116], fenders: [194, 188] },
    flare: [[60, 66], [70, 76]],
  },
  honda_nsx: {
    low: 126,
    kit: { frontLip: [176, 164, 164, 101, 101], rearLip: [204, 173, 138, 180, 179], sideSkirts: [115, 109, 109, 106, 106], fenders: [114, 106] },
    flare: [[65, 64], [75, 74]],
  },
};

/** Lowest point of the car as built, at the factory ride height (mm); null for cars not measured */
export function bodyLowMm(kind: ObjectKind, t: BodyKitFields): number | null {
  const shape = SHAPES[kind];
  if (!shape) return null;
  let low = shape.low;
  if (!shape.kit) return low;
  for (const part of KIT_PARTS) {
    const v = fittedVariant(kind, part, t);
    const own = v > 0 ? shape.kit[part.id as KitPartId & LowParts]?.[v - 1] : undefined;
    if (own !== undefined) low = Math.min(low, own);
  }
  return low;
}

/** How far outside the factory tyre the fitted flares end (mm), null with factory fenders */
export function flareEdgeMm(kind: ObjectKind, t: BodyKitFields, front: boolean): number | null {
  return SHAPES[kind]?.flare?.[t.fenders - 1]?.[front ? 0 : 1] ?? null;
}

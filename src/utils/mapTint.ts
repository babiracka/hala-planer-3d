/**
 * Colours of the 2D map: the aerial photo and the OpenStreetMap tags packed in the city tiles (RGB565) are turned
 * into hex colours here, blended with the map's own palette so the picture stays readable.
 */
import { BUILDING } from '../city/tileFormat';

export type RGB = readonly [number, number, number];

/** RGB565 of the tiles to sRGB 0..255 */
export function from565(v: number): RGB {
  return [((v >> 11) & 31) * 8.226, ((v >> 5) & 63) * 4.048, (v & 31) * 8.226];
}

function parse(hex: string): RGB {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function toHex(c: RGB): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

const lum = (c: RGB): number => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

/**
 * `base` moved `mix` of the way towards `photo`, then scaled so its brightness stays within [lo, hi]:
 * the photo gives the variety, the palette keeps the map legible.
 */
export function blend(base: string, photo: RGB, mix: number, lo: number, hi: number): string {
  const a = parse(base);
  let c: RGB = [0, 1, 2].map((i) => a[i] + (photo[i] - a[i]) * mix) as unknown as RGB;
  const l = lum(c);
  if (l > 1 && (l < lo || l > hi)) c = [0, 1, 2].map((i) => c[i] * (l < lo ? lo / l : hi / l)) as unknown as RGB;
  return toHex(c);
}

/** Darker (`k` < 1) or lighter shade of a hex colour */
export function shade(hex: string, k: number): string {
  const c = parse(hex);
  return toHex([c[0] * k, c[1] * k, c[2] * k]);
}

/** Roof colours of buildings the map gives no colour for, the same as the 3D city uses */
const ROOFS: Record<number, string[]> = {
  [BUILDING.block]: ['#8b8a87', '#7b7b7a', '#9a9893', '#6d6e70'],
  [BUILDING.tenement]: ['#9c5a43', '#8a4f3d', '#a8664c', '#6e6964', '#7a5a4c'],
  [BUILDING.house]: ['#9a553f', '#8a4a38', '#6b6865', '#7a4b3d', '#a5674e'],
  [BUILDING.industrial]: ['#8f9499', '#a3a6a8', '#7d8286', '#9b9a94'],
  [BUILDING.garage]: ['#77736d', '#8a857c', '#6a6763'],
  [BUILDING.public]: ['#8b8a87', '#96543f', '#7b7b7a'],
  [BUILDING.office]: ['#84888b', '#9a9c9d', '#6f7478'],
  [BUILDING.church]: ['#8e5040', '#6f9a8a', '#7a4637'],
  [BUILDING.plain]: ['#8b8a87'],
};
const FALLBACK_ROOF = ['#8b8a87'];

/** Roof of a building: the photo first, then the colour the map gives it, then the palette of its kind */
export function roofColor(kind: number, variant: number, photo: number, roof: number): string {
  const pal = ROOFS[kind] ?? FALLBACK_ROOF;
  const usual = pal[variant % pal.length];
  if (photo) return blend(usual, from565(photo), 0.8, 52, 172);
  if (roof) return blend(usual, from565(roof), 0.55, 52, 172);
  return usual;
}

/** Colour of the ground: the photo tints the usual colour of its kind */
export function groundColor(kindBase: string, photo: number): string {
  return photo ? blend(kindBase, from565(photo), 0.6, 58, 186) : kindBase;
}

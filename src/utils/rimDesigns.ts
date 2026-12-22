/**
 * Rim patterns of the workshop. One entry = one pattern: the model is generated from the numbers below
 * (rimDesignGeometry.ts), so a new rim needs nothing else. Append only: saves and share links keep the
 * position on this list. All radii are shares of the centre's own radius (hub = 0, barrel = 1).
 */

/** Hole between two spokes. Edges run from (rIn, inner half width of the spoke) to (rOut, outer one) */
export interface SpokeWindows {
  type: 'spokes';
  rIn: number;
  rOut: number;
  spokeIn: number;
  spokeOut: number;
  /** Corner rounding at the hub and at the barrel */
  roundIn: number;
  roundOut: number;
}
/** Oval hole, tilted so the web between two holes sweeps */
export interface OvalWindows {
  type: 'ovals';
  r: number;
  along: number;
  across: number;
  tiltDeg: number;
}

export interface RimDesign {
  id: string;
  label: string;
  hint: string;
  /** Set of four, PLN */
  price: number;
  /** Position in RIM_COLORS the maker is known for */
  color: number;
  /** Polished lip and barrel, or painted together with the centre */
  polishedLip: boolean;
  spokes: number;
  windows?: SpokeWindows | OvalWindows;
  /** Slot cut into every spoke: radial range and half width. Open = runs out into the barrel */
  slot?: { from: number; to: number; half: number };
  /** Centre radius against the rim radius: the smaller, the wider the stepped lip */
  centreR: number;
  /** The hub sits this much behind the spoke ends (m); negative = in front of them */
  dish: number;
  /** Spoke thickness (m) */
  thickness: number;
  hub: { r: number; height: number; cap: 'none' | 'flat' | 'hex'; capR: number; lugs: number; lugR: number };
  /** Bolts around the edge of the centre */
  rivets?: { count: number; r: number; size: number };
  /** Lip of the wheel in its usual size (mm), and how much deeper it can be ordered */
  lipMm: number;
  lipExtraMm: number;
}

export const RIM_DESIGNS: readonly RimDesign[] = [
  {
    id: 'advan_rg2', label: 'Advan RG II', hint: '6 smukłych ramion', price: 6800, color: 1, polishedLip: false,
    spokes: 6,
    windows: { type: 'spokes', rIn: 0.37, rOut: 0.955, spokeIn: 0.085, spokeOut: 0.07, roundIn: 0.1, roundOut: 0.17 },
    centreR: 0.93, dish: 0.022, thickness: 0.024,
    hub: { r: 0.33, height: 0.004, cap: 'none', capR: 0.13, lugs: 5, lugR: 0.23 },
    lipMm: 8, lipExtraMm: 15,
  },
  {
    id: 'ssr_mk1', label: 'SSR MK-I', hint: 'Pełna tarcza, 12 nitów, głęboki rant', price: 7400, color: 8, polishedLip: true,
    spokes: 0,
    centreR: 0.84, dish: 0, thickness: 0.012,
    hub: { r: 0, height: 0, cap: 'flat', capR: 0.17, lugs: 4, lugR: 0.3 },
    rivets: { count: 12, r: 0.84, size: 0.035 },
    lipMm: 60, lipExtraMm: 80,
  },
  {
    id: 'advan_sa3r', label: 'Super Advan SA3R', hint: '3 rozcięte ramiona, wielki dekiel', price: 8900, color: 3, polishedLip: true,
    spokes: 3,
    windows: { type: 'spokes', rIn: 0.44, rOut: 0.97, spokeIn: 0.2, spokeOut: 0.2, roundIn: 0.22, roundOut: 0.09 },
    slot: { from: 0.6, to: 0.97, half: 0.06 },
    centreR: 0.87, dish: -0.012, thickness: 0.028,
    hub: { r: 0.36, height: 0.01, cap: 'hex', capR: 0.27, lugs: 0, lugR: 0 },
    lipMm: 45, lipExtraMm: 60,
  },
  {
    id: 'buddyclub_p1', label: 'Buddy Club P1 Racing', hint: '6 prostych ramion, ostre okna', price: 5900, color: 4, polishedLip: false,
    spokes: 6,
    windows: { type: 'spokes', rIn: 0.4, rOut: 0.93, spokeIn: 0.15, spokeOut: 0.055, roundIn: 0.05, roundOut: 0.045 },
    centreR: 0.9, dish: 0.012, thickness: 0.026,
    hub: { r: 0.36, height: 0.005, cap: 'flat', capR: 0.17, lugs: 5, lugR: 0.265 },
    lipMm: 14, lipExtraMm: 20,
  },
  {
    id: 'mazdaspeed_ms03', label: 'Mazdaspeed MS-03', hint: 'Rays: 3 szerokie ramiona ze szczeliną', price: 6200, color: 1, polishedLip: true,
    spokes: 3,
    windows: { type: 'spokes', rIn: 0.36, rOut: 0.9, spokeIn: 0.17, spokeOut: 0.31, roundIn: 0.14, roundOut: 0.2 },
    slot: { from: 0.48, to: 0.8, half: 0.05 },
    centreR: 0.88, dish: 0.004, thickness: 0.026,
    hub: { r: 0, height: 0, cap: 'flat', capR: 0.14, lugs: 4, lugR: 0.24 },
    lipMm: 26, lipExtraMm: 30,
  },
  {
    id: 'volk_ce28n', label: 'Volk Racing CE28N', hint: '10 cienkich ramion, kuta', price: 9800, color: 5, polishedLip: false,
    spokes: 10,
    windows: { type: 'spokes', rIn: 0.37, rOut: 0.965, spokeIn: 0.075, spokeOut: 0.03, roundIn: 0.035, roundOut: 0.05 },
    centreR: 0.93, dish: 0.02, thickness: 0.02,
    hub: { r: 0.25, height: 0.004, cap: 'none', capR: 0.15, lugs: 10, lugR: 0.265 },
    lipMm: 8, lipExtraMm: 15,
  },
  {
    id: 'work_meister_s1', label: 'Work Meister S1', hint: '5 grubych ramion, 40 nitów', price: 11500, color: 2, polishedLip: true,
    spokes: 5,
    windows: { type: 'spokes', rIn: 0.42, rOut: 0.87, spokeIn: 0.16, spokeOut: 0.15, roundIn: 0.3, roundOut: 0.07 },
    centreR: 0.86, dish: -0.01, thickness: 0.034,
    hub: { r: 0.36, height: 0.004, cap: 'none', capR: 0.17, lugs: 5, lugR: 0.27 },
    rivets: { count: 40, r: 0.94, size: 0.018 },
    lipMm: 45, lipExtraMm: 80,
  },
  {
    id: 'advan_oni2', label: 'Advan Oni2', hint: '3 szerokie płaty, owalne okna', price: 7900, color: 7, polishedLip: true,
    spokes: 3,
    windows: { type: 'ovals', r: 0.64, along: 0.52, across: 0.265, tiltDeg: 13 },
    centreR: 0.9, dish: 0.006, thickness: 0.024,
    hub: { r: 0.27, height: 0.012, cap: 'none', capR: 0.14, lugs: 5, lugR: 0.2 },
    lipMm: 24, lipExtraMm: 30,
  },
];

export interface RimColor {
  label: string;
  hint: string;
  price: number;
  /** Null = the colour the pattern is known for */
  hex: string | null;
}

/** Append only, like RIM_DESIGNS */
export const RIM_COLORS: readonly RimColor[] = [
  { label: 'Typowy', hint: 'Kolor, z którego felga jest znana', price: 0, hex: null },
  { label: 'Srebrny', hint: 'Hyper silver', price: 600, hex: '#aeb4ba' },
  { label: 'Biały', hint: 'Jak z toru', price: 600, hex: '#eceeee' },
  { label: 'Czarny', hint: 'Połysk', price: 600, hex: '#17181a' },
  { label: 'Grafit', hint: 'Gunmetal', price: 600, hex: '#4b4f55' },
  { label: 'Brąz', hint: 'Volkowy klasyk', price: 600, hex: '#6d5138' },
  { label: 'Złoty', hint: 'Champagne gold', price: 600, hex: '#a98a48' },
  { label: 'Czerwony', hint: 'Candy red', price: 600, hex: '#b0141c' },
  { label: 'Polerowany', hint: 'Lusterko', price: 900, hex: '#c9ced3' },
];

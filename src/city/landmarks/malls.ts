import { letters } from './facade';
import { Kit, outward, type P2, type Paint } from './kit';
import { entrance, mall, pairs } from './mall';
import { carPark, drawCarPark } from './carParkModel';
import { castoramaRing, dominikanskaPark, koronaPark, magnoliaPark, PASAZ_EXIT, pasazPark, wroclaviaPark } from './carParks';
import { CELLARS } from './cellarParks';
import { MALLS } from './mallPlans';
import type { Model } from './model';
import { axis, edges } from './parts';
import { points } from './plans';

/**
 * The large shopping centres of Wrocław. Outlines come from the map, heights partly;
 * materials and the places of doors are a free rendering, not a survey.
 */

/** Wroclavia at the main station: pale cladding with golden fins and much glass */
export const wroclavia = (): Model => mall({
  ground: -9.8, outline: MALLS.wroclavia, shop: 5.4, top: 19,
  cladding: ['#e3e2dc', '#d6d5cf', '#ecebe6'], accent: '#b08d4c', sign: '#ffffff',
  panel: { w: 3, h: 3.4 }, glazed: 0.42, fins: 6,
  entrances: [
    { at: [-7378, 2838], width: 22, height: 13, sign: 'WROCLAVIA', letter: 2.6 },
    { at: [-7354, 2722], width: 13, height: 10, sign: 'WROCLAVIA' },
    { at: [-7307, 2940], width: 18, height: 11, sign: 'WROCLAVIA', letter: 2 },
    { at: [-7181, 2867], width: 14, height: 9 },
  ],
  gates: [[-7203, 2818], [-7218, 2766], [-7220, 2937]],
  skylights: [[[-7345, 2860], [-7215, 2855], 11], [[-7330, 2790], [-7330, 2850], 9], [[-7225, 2800], [-7215, 2848], 8]],
  // The white hall with the oval dome between the two arms of the car park
  upper: [{ ring: points('-7330.5,2788.6 -7330.5,2746.3 -7305,2743.8 -7282.1,2746.3 -7282.1,2788.6'), from: 19, to: 21.6 }],
  park: wroclaviaPark,
  portals: [
    // Down to the kart track (underpass.ts)
    { at: [-7275.3, 2938.8], width: 7, y0: 0, y1: 2.9, sign: 'PITLANE KARTING' },
    { at: [-7298, 2692.7], width: 6, y0: 0, y1: 4, sign: 'PARKING' }, { at: [-7289, 2692.9], width: 6, y0: 0, y1: 4, sign: 'WYJAZD' },
    { at: [-7326.7, 2697.7], width: 8.4, y0: 0, y1: 4.4 }, { at: [-7259.7, 2697], width: 8.4, y0: 0, y1: 4.4 },
    { at: [-7345.2, 2708.8], width: 7, y0: 14.1, y1: 99 }, { at: [-7241.8, 2709.1], width: 7, y0: 14.1, y1: 99 },
  ],
}, -7287, 2843);

/** Magnolia Park: long and low, cream render with brick-red panels */
export const magnolia = (): Model => mall({
  ground: -11.75, outline: MALLS.magnolia, shop: 5, top: 12,
  cladding: ['#e0d3b8', '#d9cbae', '#e0d3b8', '#a9563f'], accent: '#6e2f38', sign: '#ffe9f0',
  panel: { w: 4.5, h: 3.2 }, glazed: 0.2, fins: 0,
  entrances: [
    { at: [-9550, 6135], width: 18, height: 10, sign: 'MAGNOLIA PARK', letter: 2 },
    { at: [-9630, 6063], width: 16, height: 9, sign: 'MAGNOLIA PARK' },
    { at: [-9684, 5992], width: 12, height: 9 },
    { at: [-9800, 6100], width: 14, height: 9, sign: 'MAGNOLIA PARK' },
    { at: [-9735, 6215], width: 14, height: 9 },
  ],
  gates: [[-9580, 6268], [-9612, 6277], [-9845, 6000], [-9810, 6165], [-9470, 6218]],
  skylights: [[[-9535, 6195], [-9700, 6065], 9], [[-9700, 6065], [-9765, 5985], 9], [[-9640, 6170], [-9690, 6135], 7]],
}, -9658, 6098);

/** Pasaż Grunwaldzki: sandstone and greenish glass, the cinema and offices as a second building on the roof */
export const pasaz = (): Model => mall({
  ground: -11.75, outline: MALLS.pasaz, shop: 5.6, top: 20,
  cladding: ['#cfbd9a', '#c6b38e', '#d8c8a8'], accent: '#5f7d76', sign: '#ffffff',
  panel: { w: 3.4, h: 2.9 }, glazed: 0.45, fins: 0,
  entrances: [
    { at: [-9104, 1150], width: 14, height: 14, sign: 'PASAŻ GRUNWALDZKI', letter: 1.5 },
    { at: [-9198, 1122], width: 20, height: 12, sign: 'PASAŻ GRUNWALDZKI', letter: 2 },
    { at: [-9135, 1244], width: 14, height: 10 },
  ],
  gates: [[-9263, 1240], [-9228, 1285]],
  skylights: [[[-9120, 1205], [-9100, 1185], 7], [[-9185, 1255], [-9240, 1235], 9], [[-9235, 1180], [-9235, 1150], 8]],
  upper: [{ ring: MALLS.pasazTop, from: 20, to: 34.5 }],
  park: pasazPark, portals: [{ at: [-9140.7, 1257], width: 7.4, y0: 0, y1: 4.2, sign: 'PARKING' }, { at: [-9266, 1186.6], width: 7.6, y0: 0, y1: 4.2, sign: 'PARKING' }, { at: PASAZ_EXIT, width: 5.6, y0: 7.1, y1: 10.8 }],
}, -9169, 1181);

/** Galeria Dominikańska: brick and pale stone, with the round ramp of its car park at the back */
export const dominikanska = (): Model => mall({
  ground: -9.77, outline: MALLS.dominikanska, shop: 5.2, top: 16.5,
  cladding: ['#a65f45', '#9b563e', '#b06a4e', '#d9cdb7'], accent: '#d9cdb7', sign: '#ffe2a8',
  panel: { w: 3, h: 2.8 }, glazed: 0.35, fins: 9,
  entrances: [
    { at: [-8589, 2487], width: 16, height: 12, sign: 'GALERIA DOMINIKAŃSKA', letter: 1.5 },
    { at: [-8634, 2394], width: 14, height: 11, sign: 'GALERIA DOMINIKAŃSKA', letter: 1.4 },
    { at: [-8674, 2407], width: 14, height: 9 },
  ],
  gates: [[-8677, 2512], [-8618, 2569]],
  // The whole roof is a car park, with the office wing along its southern edge
  skylights: [],
  upper: [{ ring: points('-8593.2,2535.4 -8600.2,2512.9 -8594.9,2443.1 -8620.6,2416.9 -8619.7,2409.2 -8585.6,2441.8'), from: 16.5, to: 23.5 }],
  park: dominikanskaPark, portals: [{ at: [-8637.9, 2574.2], width: 7.6, y0: 0, y1: 4.2, sign: 'PARKING' }],
}, -8645, 2500);

/** Centrum Korona: a hypermarket box with its arcade, pale grey with red */
export const korona = (): Model => mall({
  ground: -9.4, outline: MALLS.korona, shop: 4.4, top: 9,
  cladding: ['#d3d6d6', '#c8cccd', '#dadcdb'], accent: '#b03a30', sign: '#ff5a48',
  panel: { w: 5, h: 2.2 }, glazed: 0.15, fins: 0,
  entrances: [
    { at: [-12511, -678], width: 16, height: 8, sign: 'KORONA', letter: 2 },
    { at: [-12477, -572], width: 14, height: 8, sign: 'KORONA', letter: 1.8 },
    { at: [-12544, -730], width: 12, height: 7.5 },
  ],
  gates: [[-12605, -527], [-12594, -500], [-12636, -780], [-12620, -735]],
  skylights: [[[-12525, -660], [-12495, -560], 8], [[-12590, -770], [-12590, -740], 7]],
}, -12545, -649);

/** The wall of the Castorama whose middle is nearest to a point */
const wallBy = (x: number, z: number): readonly [P2, P2] => {
  const off = ([a, b]: readonly [P2, P2]) => Math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - z);
  return edges(outward(pairs(castoramaRing))).reduce((s, e) => (off(e) < off(s) ? e : s));
};
/** The Castorama beside Magnolia Park: a closed box of grey panels with a blue band, cars on its roof */
export const magnoliaDeck = (): Model => {
  const p = magnoliaPark;
  const k = new Kit(p.x, p.z);
  const [G, roof] = [p.ground, p.ground + p.floors[0].y];
  const band = roof - 2.2;
  const blue: Paint = { color: '#0a62b5', glow: '#06203c' };
  drawCarPark(k, p);
  // Underside of the corner over the ramp down
  k.paint({ color: '#d2d1cc' }); k.slab(outward(pairs(p.floors[0].ring)), roof - 0.45, false);
  for (const [a, b] of edges(outward(pairs(castoramaRing)))) {
    const l = axis(a, b);
    const n = Math.max(1, Math.round(l.length / 6));
    k.paint({ color: '#6b6a67' }); k.wall(a, b, G - 1.2, G + 0.5);
    for (let i = 0; i < n; i++) { k.paint({ color: '#c9cccd', glow: '#14120f' }, i % 2 ? 0.94 : 1); k.wall(l.at((i * l.length) / n), l.at(((i + 1) * l.length) / n), G + 0.5, band); }
    k.paint(blue); k.wall(a, b, band, roof - 0.45);
  }
  // Long side towards the large car park
  const [a, b] = wallBy(-9450, 6295);
  const l = axis(a, b);
  const door = l.length / 2;
  entrance(k, a, b, door, G, { at: l.at(door), width: 14, height: 3.9 }, blue, '#c9cccd', roof);
  const [c, d] = wallBy(-9478, 6371); // towards the roundabout
  const sign = (s: number, size: number) => letters(a, b, s, band + 0.85, 'CASTORAMA', size, '#ffd500', 1, 0.15);
  const { from, to, y, text } = p.signs![0];
  return {
    near: k.arrays(), ground: G,
    signs: [sign(door, 1.5), sign(door - 36, 1.3), sign(door + 36, 1.3), letters(c, d, axis(c, d).length / 2, band + 0.85, 'CASTORAMA', 1.5, '#ffd500', 1, 0.15), letters(from, to, Math.hypot(to[0] - from[0], to[1] - from[1]) / 2, G + y, text, 1, '#ffffff', 1, 0.3)],
  };
};
export const koronaGarage = (): Model => carPark(koronaPark);
export const nfmPark = (): Model => carPark(CELLARS.nfmPark);
export const kartPitlane = (): Model => carPark(CELLARS.kartPitlane);
export const pkpPark = (): Model => carPark(CELLARS.pkpPark);

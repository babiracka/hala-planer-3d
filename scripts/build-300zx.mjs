/**
 * Generates public/models/nissan_300zx.glb: an own, simple model of the Nissan 300ZX Twin Turbo (Z32, two-seater).
 * Run: node scripts/build-300zx.mjs
 */
import { addWheels, along, at, box, coupeBody, createMesh, curve, grow, offset, printKitNumbers, range, smooth, softBox, spokedFace, strip, tubeZ } from './lib/carMesh.mjs';
import { addMirrors, addPlate, BASE_MATERIALS, buildCabin, buildShell } from './lib/coupeShell.mjs';

const mesh = createMesh(BASE_MATERIALS);
const { patch, sweep, seam, addGeometry } = mesh;

const AXLE_F = 1.215;
const AXLE_R = -1.235; // wheelbase 2450
const WHEEL_R = 0.318; // 225/50 R16
const COWL = 0.84;
const TAIL = -1.8;

const body = coupeBody({
  length: 4.3, axleF: AXLE_F, axleR: AXLE_R, wheelR: WHEEL_R, archR: 0.355,
  front: { depth: 0.66, n: 2.45 }, rear: { depth: 0.46, n: 2.9 },
  width: curve([[-2.15, 0.83], [-1.7, 0.862], [-1.2, 0.878], [-0.5, 0.866], [0.3, 0.862], [1.1, 0.868], [1.5, 0.855], [2.15, 0.8]]),
  base: curve([[-2.15, 0.9], [-1.8, 0.925], [-1.25, 0.918], [-0.6, 0.865], [0.3, 0.83], [0.85, 0.812], [1.25, 0.782], [1.6, 0.722], [1.85, 0.652], [2.05, 0.585], [2.15, 0.555]]),
  crown: curve([[-2.15, 0.015], [-1.8, 0.03], [-1, 0.04], [0.3, 0.05], [0.85, 0.06], [1.3, 0.055], [1.8, 0.03], [2.15, 0.01]]),
  // The bonnet lies a little lower than the wings that run into the lamps
  relief: (x, z) => 0.014 * smooth(x, 0.42, 0.6) * smooth(z, 0.9, 1.25) * (1 - smooth(z, 1.7, 2)),
  round: curve([[-2.15, 0.07], [-1.7, 0.1], [-0.4, 0.075], [0.5, 0.075], [1.2, 0.115], [1.7, 0.125], [2.0, 0.09], [2.15, 0.07]]),
  sideIn: curve([[0.16, 0.08], [0.26, 0.032], [0.4, 0.006], [0.52, 0], [0.64, 0.01], [0.76, 0.03], [0.88, 0.055]]),
  frontIn: (() => { const c = curve([[0.14, 0.1], [0.22, 0.035], [0.32, 0.008], [0.42, 0], [0.48, 0.012], [0.56, 0.055]]); return (y) => c(y); })(),
  rearIn: (() => { const c = curve([[0.2, 0.09], [0.3, 0.03], [0.44, 0], [0.56, 0.006], [0.64, 0.03], [0.84, 0.05]]); return (y) => c(y); })(),
  flare: [0.016, 0.024], flareReach: 0.15,
  sideH: curve([[-1.82, 0], [-1.65, 0.018], [-1.35, 0.09], [-1, 0.19], [-0.65, 0.275], [-0.35, 0.312], [0, 0.31], [0.2, 0.27], [0.5, 0.15], [0.76, 0.03], [COWL, 0]]),
  top: curve([[-1.86, 0.955], [TAIL, 0.962], [-1.45, 1.05], [-1.1, 1.128], [-0.7, 1.203], [-0.4, 1.24], [-0.15, 1.25], [0.04, 1.236], [0.2, 1.185], [0.5, 1.045], [COWL, 0.882], [1, 0.88]]),
  lean: 0.5, corner: 0.08,
  bow: curve([[-1.9, -0.15], [-1.3, -0.1], [-0.6, -0.05], [-0.2, 0], [0.1, 0.06], [0.5, 0.11], [COWL, 0.17]]),
});
const { skin, deck, dome, sFront, sRear, S_FRONT, S_REAR, zF, zR } = body;
const half = (poly) => poly.map(([s, y]) => [Math.min(s, S_FRONT), y]);

/* ---- fixed lamps lying flat in the wings ---- */
const LENS = [[0.4, 1.9], [0.53, 1.8], [0.645, 1.66], [0.72, 1.665], [0.695, 1.78], [0.6, 1.915], [0.42, 2.03]];
const hoodLine = [[0.7, COWL + 0.02], [0.705, 1.2], [0.66, 1.52], [0.59, 1.68], [0.44, 1.83], [0.355, 1.9], [0.345, 2.01], [0.15, 2.05], [0, 2.055]];
const bumperLamp = strip(sFront(0.32), sFront(0.685), 0.368, 0.425);
const mouth = strip(sFront(0.27), S_FRONT + 0.3, 0.385, 0.43);
const lower = strip(sFront(0.4), S_FRONT + 0.3, 0.2, 0.27);
const duct = strip(sFront(0.64), sFront(0.46), 0.2, 0.29);
const TAIL_Y = [0.66, 0.79];
const tailBand = strip(S_REAR, zR - 0.06, ...TAIL_Y);

const DOOR = [0.7, -0.52];
const SILL = 0.2;
const windowSide = [[0.6, 0.14], [-0.44, 0.08], [-0.33, 0.96], [0.12, 1.0], [0.38, 0.95]];
const quarter = [[-0.52, 0.12], [-0.84, 0.16], [-0.66, 0.66], [-0.42, 0.93]];
buildShell(mesh, body, {
  door: DOOR, sill: SILL, skirtF: 0.17, skirtR: 0.22, cowl: COWL, tail: TAIL, head: 0.1, wellX: 0.54,
  windows: [windowSide, quarter],
  rear: [[-0.56, 3], [-0.55, 2.2], [-0.62, 1.7], [-0.76, 1.1], [-1.0, 0.62], [-1.3, 0.42], [-1.58, 0.5], [-1.7, 0.9], [-1.74, 1.7], [-1.75, 3]],
  pillarLine: [[-0.49, 0.1], [-0.37, 0.98], [-0.26, 1.35], [0.08, 1.35]],
  hoodLine, noseHoles: [bumperLamp, duct], ringHoles: [LENS], liningBack: -1.9,
});

/* ---- nose ---- */
patch('grille_black', grow(LENS, 0.006), offset(deck, -0.05));
for (const [x, z, r] of [[0.515, 1.885, 0.052], [0.625, 1.765, 0.052]]) addGeometry('lamp_reflector', at(softBox(r * 2, 0.02, r * 2.1, 0.01).rotateX(0.55), x, body.deckY(x, z) - 0.035, z), true);
patch('glass_headlight', grow(LENS, 0.002), offset(deck, 0.001));
sweep('seam_black', deck, along([...LENS, LENS[0]], 5), [[-0.045, 0.002], [0.003, 0.003], [0.003, -0.004]]);
patch('lamp_white', strip(sFront(0.32), sFront(0.5), 0.368, 0.425), offset(skin, -0.008));
patch('lamp_orange', strip(sFront(0.505), sFront(0.685), 0.368, 0.425), offset(skin, -0.008));
sweep('grille_black', skin, along([...bumperLamp, bumperLamp[0]], 5), [[-0.015, 0.003], [0.003, 0.003], [0.003, -0.006]]);
patch('grille_black', half(mouth), offset(skin, 0.002));
patch('grille_black', half(lower), offset(skin, 0.0025));
patch('seam_black', duct, offset(skin, -0.05));
sweep('grille_black', skin, along([...duct, duct[0]], 4), [[-0.05, 0], [0.003, 0.002], [0.003, -0.005]]);
for (const y of [0.225, 0.248]) sweep('plastic_black', skin, range(sFront(0.39), S_FRONT, 8).map((s) => [s, y]), [[0.003, -0.005], [0.012, 0], [0.003, 0.005]]);
sweep('carpaint', skin, range(zF - 0.1, S_FRONT, 24).map((s) => [s, 0.17]), [[-0.05, 0.03], [0.004, 0.03], [0.016, -0.01], [-0.05, -0.02]]);
patch('lamp_orange', strip(zF - 0.02, zF + 0.07, 0.505, 0.535), offset(skin, 0.004));
seam(skin, along([[AXLE_F + 0.35, 0.455], [zF, 0.462], [sFront(0.7), 0.465], [S_FRONT, 0.468]], 10), 0.009);

/* ---- flank: a deep crease low on the doors ---- */
const flank = (a, b, y0, y1, n = 8) => range(0, 1, n).map((t) => [a + (b - a) * t, y0 + (y1 - y0) * t]);
for (const [a, b] of [[AXLE_F - 0.37, DOOR[0] + 0.006], [DOOR[0] - 0.006, DOOR[1] + 0.006], [DOOR[1] - 0.006, AXLE_R + 0.37]]) {
  sweep('plastic_black', skin, flank(a, b, 0.43, 0.43, 5), [[0, -0.013], [0.008, -0.009], [0.008, 0.009], [0, 0.013]]);
}
sweep('carpaint', skin, range(AXLE_R + 0.36, AXLE_F - 0.36, 8).map((s) => [s, 0.19]), [[-0.06, -0.02], [0.014, -0.02], [0.02, 0.02], [0, 0.045]]);

/* ---- tail: one black band with bars of light ---- */
patch('grille_black', tailBand, offset(skin, 0.003));
const lamp = (mat, x0, x1, y0, y1) => patch(mat, strip(sRear(x0), sRear(x1), y0, y1), offset(skin, 0.007));
lamp('lamp_red', 0.34, 0.74, 0.733, 0.776);
lamp('lamp_orange', 0.34, 0.6, 0.678, 0.72);
lamp('lamp_red', 0.61, 0.74, 0.678, 0.72);
lamp('lamp_white', 0.265, 0.33, 0.678, 0.72);
patch('lamp_red', strip(sRear(0.745), zR - 0.075, 0.678, 0.776), offset(skin, 0.007));
seam(skin, range(zR - 0.02, S_REAR, 20).map((s) => [s, 0.61]), 0.01);
addPlate(mesh, body.skin(S_FRONT, 0.325)[2] + 0.014, 0.325, 1);
patch('grille_black', strip(S_REAR, sRear(0.3), 0.43, 0.575), offset(skin, 0.003));
addPlate(mesh, body.skin(S_REAR, 0.5)[2] - 0.012, 0.502, -1);
sweep('grille_black', skin, range(sRear(0.72), S_REAR, 14).map((s) => [s, 0.27]), [[0.002, -0.05], [0.006, -0.045], [0.006, 0.03], [0.002, 0.035]]);
for (const x of [0.46, 0.55]) {
  addGeometry('chassis_steel', at(tubeZ(0.034, 0.18, 14), x, 0.25, -2.05), true);
  addGeometry('seam_black', at(tubeZ(0.027, 0.182, 14), x, 0.25, -2.051), true);
}
// Low spoiler of the twin turbo: a blade on three feet
sweep('carpaint', deck, range(-0.7, 0.7, 24).map((x) => [x, -1.985 + 0.17 * Math.abs(x) ** 2.6]), [[0.045, -0.075], [0.06, -0.06], [0.074, 0.03], [0.068, 0.045], [0.052, 0.04], [0.045, -0.075]], false);
for (const x of [0, 0.62, -0.62]) addGeometry('carpaint', at(softBox(0.05, 0.07, 0.09, 0.012), x, body.deckY(x, -1.96) + 0.022, -1.965 + 0.17 * Math.abs(x) ** 2.6));

/* ---- small parts ---- */
addMirrors(mesh, { x: 0.815, y: 0.865, z: 0.47, w: 0.19, h: 0.12, mat: 'carpaint' });
patch('plastic_black', [[0.6, 0.1], [0.43, 0.08], [0.46, 0.7]], offset(dome, 0.004));
// The door handle stands upright in the pillar
addGeometry('plastic_black', at(softBox(0.016, 0.1, 0.04, 0.007), skin(DOOR[1] + 0.05, 0.79)[0] + 0.002, 0.785, DOOR[1] + 0.05), true);
for (const x of [0.42, -0.2]) addGeometry('plastic_black', at(box(0.54, 0.012, 0.014).rotateZ(-0.03), x, 0.898, 0.97 - Math.abs(x) * 0.08));

addWheels(mesh, {
  axleF: AXLE_F, axleR: AXLE_R, halfTrack: 0.755, wheelR: WHEEL_R, tireW: 0.225, wheelIn: 0.206,
  // Five straight broad spokes
  face: (ri, w, lathe) => [
    spokedFace(ri, w, { count: 5, hole: [[0.078, -0.3], [0.13, -0.42], [0.18, -0.43], [0.184, -0.2], [0.185, 0.2], [0.18, 0.43], [0.13, 0.42], [0.078, 0.3]] }),
    lathe([[0.001, w * 0.55 + 0.03], [0.034, w * 0.55 + 0.028], [0.04, w * 0.55 + 0.018]], 14),
  ],
});

buildCabin(mesh, {
  seatX: 0.385, seatZ: -0.12, seatY: 0.35, back: 0.62, headY: 0.985, dashZ: 0.46, dashY: 0.79, dashW: 0.75, wheelZ: 0.29, wheelY: 0.745,
  tunnel: { y: 0.45, z0: -0.5, z1: 0.52 }, floor: { w: 0.77, z0: -0.58, z1: 0.9, back: -1.72, loadY: 0.62 },
});

await mesh.write(new URL('../public/models/nissan_300zx.glb', import.meta.url), 'hala-planer-3d/scripts/build-300zx.mjs');
printKitNumbers(body, { halfTrack: 0.755, tireW: 0.225, yFront: 0.23, yRear: 0.29, ySill: 0.19, hoodZ: [1.0, 1.7], tailZ: -2.0 });

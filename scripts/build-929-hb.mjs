/**
 * Generates public/models/mazda_929_hb.glb: an own, simple model of the Mazda 929 Coupe (HB, 1982-86).
 * Run: node scripts/build-929-hb.mjs
 */
import * as THREE from 'three';
import { addWheels, along, at, box, coupeBody, createMesh, curve, grow, offset, printKitNumbers, range, smooth, softBox, spokedFace, strip, tubeZ } from './lib/carMesh.mjs';
import { addMirrors, addPlate, BASE_MATERIALS, buildCabin, buildShell } from './lib/coupeShell.mjs';

const mesh = createMesh({ ...BASE_MATERIALS, chrome: { color: '#c9ced4', rough: 0.25, metal: 0.85, double: true }, bumper_grey: { color: '#34363a', rough: 0.8, metal: 0.05 } });
const { patch, sweep, seam, addGeometry } = mesh;

const AXLE_F = 1.42;
const AXLE_R = -1.195; // wheelbase 2615
const WHEEL_R = 0.305; // 185/70 R14 comes to 0.307
const COWL = 0.86;
const TAIL = -1.42;

const body = coupeBody({
  length: 4.505, axleF: AXLE_F, axleR: AXLE_R, wheelR: WHEEL_R, archR: 0.35,
  front: { depth: 0.3, n: 3 }, rear: { depth: 0.26, n: 3.4 },
  width: curve([[-2.3, 0.8], [-1.8, 0.82], [-1.2, 0.83], [0.4, 0.83], [1.4, 0.825], [1.9, 0.815], [2.3, 0.79]]),
  base: curve([[-2.3, 0.905], [-1.9, 0.915], [-1.3, 0.912], [-0.5, 0.885], [0.4, 0.875], [0.9, 0.868], [1.5, 0.825], [2, 0.775], [2.3, 0.742]]),
  crown: curve([[-2.3, 0.012], [-1.8, 0.02], [0.8, 0.025], [1.6, 0.022], [2.3, 0.01]]),
  relief: (x, z) => 0.008 * (1 - smooth(x, 0.3, 0.6)) * smooth(z, 0.9, 1.3) * (1 - smooth(z, 1.7, 2.1)),
  round: curve([[-2.3, 0.035], [-1.7, 0.042], [1.4, 0.042], [2.3, 0.035]]),
  // Straight flank with a crease a hand below the windows
  sideIn: curve([[0.2, 0.05], [0.3, 0.02], [0.46, 0.004], [0.6, 0], [0.68, 0.002], [0.72, 0.012], [0.88, 0.022]]),
  frontIn: (() => { const c = curve([[0.18, 0.07], [0.3, 0.02], [0.4, 0], [0.52, 0.004], [0.56, 0.03], [0.72, 0.05]]); return (y) => c(y); })(),
  rearIn: (() => { const c = curve([[0.22, 0.07], [0.34, 0.01], [0.44, 0], [0.55, 0.004], [0.6, 0.03], [0.88, 0.05]]); return (y) => c(y); })(),
  flare: [0.012, 0.016], flareReach: 0.09,
  sideH: curve([[-1.44, 0], [-1.3, 0.05], [-1.05, 0.2], [-0.8, 0.325], [-0.6, 0.375], [-0.2, 0.392], [0.1, 0.385], [0.28, 0.33], [0.55, 0.18], [0.78, 0.04], [COWL, 0]]),
  top: curve([[-1.5, 0.932], [TAIL, 0.938], [-1.1, 1.13], [-0.82, 1.275], [-0.65, 1.33], [-0.4, 1.35], [-0.05, 1.352], [0.12, 1.335], [0.25, 1.28], [0.55, 1.1], [COWL, 0.905], [1, 0.9]]),
  lean: 0.34, corner: 0.05,
  bow: curve([[-1.5, -0.07], [-0.8, -0.05], [-0.2, 0], [0.2, 0.03], [0.5, 0.06], [COWL, 0.08]]),
});
const { skin, deck, dome, sFront, sRear, S_FRONT, S_REAR, zF, zR } = body;
const half = (poly) => poly.map(([s, y]) => [Math.min(s, S_FRONT), y]);

/* ---- pop-up lamps: each lid hides a pair of square lamps ---- */
const LID = [[0.35, 1.955], [0.69, 1.94], [0.672, 2.11], [0.35, 2.15]];
/** Hinge line and opening angle; the same numbers stand in GLB_CAR_CONFIGS */
const POPUP = { y: 0.782, z: 1.955, angle: 0.8 };
const hoodLine = [[0.735, COWL + 0.02], [0.74, 1.5], [0.725, 1.915], [0.335, 1.93], [0.335, 2.15], [0.15, 2.16], [0, 2.165]];

const DOOR = [0.76, -0.44];
const SILL = 0.23;
const windowSide = [[0.64, 0.12], [-0.41, 0.07], [-0.4, 0.93], [0.2, 0.95], [0.38, 0.93]];
const quarter = [[-0.47, 0.07], [-1.13, 0.12], [-0.86, 0.72], [-0.7, 0.92], [-0.47, 0.93]];
const corner = strip(sFront(0.56), zF + 0.02, 0.6, 0.69);
buildShell(mesh, body, {
  door: DOOR, sill: SILL, skirtF: 0.24, skirtR: 0.28, cowl: COWL, tail: TAIL, head: 0.17, wellX: 0.54,
  windows: [windowSide, quarter],
  rear: [[-0.74, 3], [-0.74, 2.12], [-0.9, 2.06], [-1.36, 2.06], [-1.38, 3]],
  pillarLine: [[-0.44, 0.1], [-0.44, 1.02], [-0.36, 1.35], [0.2, 1.35]],
  hoodLine, noseHoles: [], ringHoles: [LID], liningBack: -1.5,
});
seam(deck, along([...LID, LID[0]], 5));
patch('underbody', grow(LID, 0.012), offset(deck, -0.02));
// Boot lid
seam(deck, along([[0.7, TAIL - 0.1], [0.7, -2.12], [0, -2.15]], 8));

mesh.group('popup_l', () => popup(1));
mesh.group('popup_r', () => popup(-1));
function popup(side) {
  // Modelled raised: the lid tipped up around the hinge, the lamp under its front edge facing ahead
  const [c, k] = [Math.cos(POPUP.angle), Math.sin(POPUP.angle)];
  const raised = (u, v) => {
    const [x, y, z] = deck(u, v);
    const [dy, dz] = [y - POPUP.y, z - POPUP.z];
    return [x * side, POPUP.y + dy * c + dz * k, POPUP.z + dz * c - dy * k];
  };
  // The tipped lid looks backwards, so its normal has to come from the closed one
  const normal = offset(deck, 0).normal;
  raised.normal = (u, v) => {
    const [nx, ny, nz] = normal(u, v);
    return [nx * side, ny * c + nz * k, nz * c - ny * k];
  };
  patch('carpaint', grow(LID, -0.003), raised, { mirror: false });
  patch('underbody', grow(LID, -0.004), offset(raised, -0.008), { mirror: false, flip: true });
  const [x, y, z] = [side * 0.518, POPUP.y + 0.012, POPUP.z + 0.142];
  // Housing: frame around the lamp and cheeks running back to the hinge under the lid
  addGeometry('grille_black', at(box(0.335, 0.14, 0.03), x, y - 0.008, z - 0.03));
  for (const d of [-0.1675, 0.1555]) {
    const cheek = new THREE.Shape([[0.02, -0.04], [0.132, 0.066], [0.145, 0.066], [0.145, -0.085], [0.1, -0.085]].map((p) => new THREE.Vector2(...p)));
    addGeometry('grille_black', at(new THREE.ExtrudeGeometry(cheek, { depth: 0.012, bevelEnabled: false }).rotateY(-Math.PI / 2), x + d + 0.012, y, POPUP.z));
  }
  addGeometry('grille_black', at(box(0.335, 0.014, 0.05), x, y + 0.066, z - 0.012));
  addGeometry('grille_black', at(box(0.335, 0.014, 0.05), x, y - 0.082, z - 0.012));
  for (const d of [-0.079, 0.079]) addGeometry('lamp_white', at(softBox(0.144, 0.112, 0.035, 0.012), x + d, y - 0.008, z));
}

/* ---- nose: slim grille between the corner lamps, bumper with the indicators ---- */
patch('grille_black', half(strip(sFront(0.55), S_FRONT + 0.3, 0.6, 0.69)), offset(skin, 0.003));
for (const y of [0.622, 0.645, 0.668]) sweep('plastic_black', skin, range(sFront(0.54), S_FRONT, 10).map((s) => [s, y]), [[0.003, -0.006], [0.013, 0], [0.003, 0.006]]);
sweep('chrome', skin, range(sFront(0.55), S_FRONT, 10).map((s) => [s, 0.696]), [[0, -0.006], [0.01, -0.004], [0.01, 0.004], [0, 0.006]]);
addGeometry('chrome', at(box(0.13, 0.02, 0.008), 0, 0.645, body.skin(S_FRONT, 0.645)[2] + 0.017));
patch('grille_black', grow(corner, 0.006), offset(skin, 0.003));
patch('lamp_white', strip(sFront(0.57), sFront(0.755), 0.605, 0.685), offset(skin, 0.008));
patch('lamp_orange', strip(sFront(0.76), zF + 0.03, 0.605, 0.685), offset(skin, 0.008));

const bumper = [[-0.02, -0.085], [0.03, -0.08], [0.052, -0.06], [0.058, 0.03], [0.045, 0.058], [-0.02, 0.066]];
const around = (a, m, y, n = 34) => [...range(a, m, n)].map((s) => [s, y]);
sweep('bumper_grey', skin, around(AXLE_F + 0.36, S_FRONT, 0.47), bumper);
sweep('bumper_grey', skin, around(AXLE_R - 0.36, S_REAR, 0.5), bumper);
for (const [a, m, y] of [[AXLE_F + 0.36, S_FRONT, 0.505], [AXLE_R - 0.36, S_REAR, 0.535]]) sweep('chrome', skin, around(a, m, y), [[0.052, -0.006], [0.062, -0.004], [0.062, 0.004], [0.05, 0.006]]);
patch('lamp_orange', strip(sFront(0.4), sFront(0.66), 0.43, 0.48), offset(skin, 0.062));
patch('grille_black', half(strip(sFront(0.5), S_FRONT + 0.3, 0.27, 0.36)), offset(skin, 0.003));
sweep('plastic_black', skin, range(zF - 0.02, S_FRONT, 22).map((s) => [s, 0.24]), [[-0.05, 0.02], [0.01, 0.02], [0.012, -0.03], [-0.05, -0.04]]);

/* ---- strip along the flanks, level with the bumpers ---- */
const rub = [[0, -0.032], [0.012, -0.026], [0.014, 0], [0.012, 0.026], [0, 0.032]];
const flank = (a, b, n = 8) => range(a, b, n).map((s) => [s, 0.485]);
for (const [a, b] of [[AXLE_F - 0.36, DOOR[0] + 0.006], [DOOR[0] - 0.006, DOOR[1] + 0.006], [DOOR[1] - 0.006, AXLE_R + 0.36]]) sweep('bumper_grey', skin, flank(a, b), rub);

/* ---- tail: wide lamps with the plate between them ---- */
patch('grille_black', strip(S_REAR, zR - 0.04, 0.64, 0.83), offset(skin, 0.003));
const lamp = (mat, x0, x1, y0, y1) => patch(mat, strip(sRear(x0), sRear(x1), y0, y1), offset(skin, 0.008));
lamp('lamp_red', 0.31, 0.57, 0.74, 0.82);
lamp('lamp_red', 0.41, 0.57, 0.65, 0.733);
lamp('lamp_white', 0.31, 0.403, 0.65, 0.733);
patch('lamp_orange', strip(sRear(0.578), zR - 0.05, 0.74, 0.82), offset(skin, 0.008));
patch('lamp_red', strip(sRear(0.578), zR - 0.05, 0.65, 0.733), offset(skin, 0.008));
addPlate(mesh, body.skin(S_FRONT, 0.43)[2] + 0.066, 0.43, 1);
addPlate(mesh, body.skin(S_REAR, 0.735)[2] - 0.016, 0.735, -1);
addGeometry('chassis_steel', at(tubeZ(0.024, 0.24, 12), 0.5, 0.27, -2.13));

/* ---- small parts ---- */
addMirrors(mesh, { x: 0.79, y: 0.93, z: 0.56 });
patch('plastic_black', [[0.64, 0.08], [0.47, 0.06], [0.5, 0.6]], offset(dome, 0.004));
addGeometry('plastic_black', at(softBox(0.02, 0.04, 0.15, 0.008), skin(DOOR[1] + 0.15, 0.77)[0] + 0.003, 0.77, DOOR[1] + 0.15), true);
for (const x of [0.42, -0.18]) addGeometry('plastic_black', at(box(0.5, 0.012, 0.014).rotateZ(-0.03), x, 0.915, 0.94 - Math.abs(x) * 0.05));
sweep('carpaint', skin, range(AXLE_R + 0.36, AXLE_F - 0.36, 8).map((s) => [s, 0.22]), [[-0.06, -0.02], [0.004, -0.02], [0.006, 0.015], [0, 0.03]]);

addWheels(mesh, {
  axleF: AXLE_F, axleR: AXLE_R, halfTrack: 0.725, wheelR: WHEEL_R, tireW: 0.185, wheelIn: 0.18,
  // Flat alloy with eight short slots
  face: (ri, w, lathe) => [
    spokedFace(ri, w, { count: 8, hole: [[0.1, -0.2], [0.155, -0.24], [0.158, 0], [0.155, 0.24], [0.1, 0.2]] }),
    lathe([[0.001, w * 0.55 + 0.032], [0.034, w * 0.55 + 0.03], [0.042, w * 0.55 + 0.016]], 14),
  ],
});

buildCabin(mesh, {
  seatX: 0.37, seatZ: -0.06, seatY: 0.43, back: 0.62, headY: 1.08, dashZ: 0.53, dashY: 0.83, dashW: 0.73, wheelZ: 0.36, wheelY: 0.8,
  rear: { w: 1.1, h: 0.46, y: 0.44, z: -0.84 },
  tunnel: { y: 0.42, z0: -0.5, z1: 0.6 }, floor: { w: 0.74, z0: -1.15, z1: 0.95, back: -1.4, loadY: 0.8 },
});

await mesh.write(new URL('../public/models/mazda_929_hb.glb', import.meta.url), 'hala-planer-3d/scripts/build-929-hb.mjs');
console.log('popup', JSON.stringify(POPUP), 'deck there', body.deckY(0.55, POPUP.z));
printKitNumbers(body, { halfTrack: 0.725, tireW: 0.185, yFront: 0.27, yRear: 0.33, ySill: 0.22, hoodZ: [1, 1.95], tailZ: -2.13 });

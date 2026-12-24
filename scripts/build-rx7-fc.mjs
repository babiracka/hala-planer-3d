/**
 * Generates public/models/mazda_rx7_fc.glb: an own, simple model of the Mazda RX-7 Turbo II (FC3S, 1989-91).
 * Run: node scripts/build-rx7-fc.mjs
 */
import * as THREE from 'three';
import { addWheels, along, at, box, coupeBody, createMesh, curve, grow, offset, printKitNumbers, range, smooth, softBox, spokedFace, strip, tubeZ } from './lib/carMesh.mjs';
import { addMirrors, addPlate, BASE_MATERIALS, buildCabin, buildShell } from './lib/coupeShell.mjs';

const mesh = createMesh({ ...BASE_MATERIALS, lamp_smoke: { color: '#3c0d10', rough: 0.3, metal: 0.1, double: true } });
const { patch, sweep, seam, addGeometry } = mesh;

const AXLE_F = 1.275;
const AXLE_R = -1.155; // wheelbase 2430
const WHEEL_R = 0.316; // 205/55 R16
const COWL = 0.76;
const TAIL = -1.84;

const body = coupeBody({
  length: 4.31, axleF: AXLE_F, axleR: AXLE_R, wheelR: WHEEL_R, archR: 0.352,
  front: { depth: 0.52, n: 2.9 }, rear: { depth: 0.42, n: 3.6 },
  width: curve([[-2.15, 0.79], [-1.7, 0.815], [-1.15, 0.832], [-0.4, 0.822], [0.4, 0.818], [1.2, 0.822], [1.65, 0.8], [2.15, 0.76]]),
  base: curve([[-2.15, 0.885], [-1.8, 0.905], [-1.2, 0.905], [-0.5, 0.855], [0.3, 0.832], [0.8, 0.83], [1.25, 0.8], [1.6, 0.748], [1.9, 0.68], [2.1, 0.632], [2.155, 0.62]]),
  crown: curve([[-2.15, 0.02], [-1.8, 0.03], [-1, 0.04], [0.3, 0.05], [0.8, 0.055], [1.3, 0.05], [1.8, 0.035], [2.15, 0.012]]),
  relief: (x, z) => -0.012 * smooth(x, 0.5, 0.42) * smooth(z, 0.9, 1.2) * (1 - smooth(z, 1.75, 1.95)),
  round: curve([[-2.15, 0.05], [-1.7, 0.075], [-0.4, 0.06], [0.5, 0.06], [1.2, 0.085], [1.9, 0.075], [2.15, 0.06]]),
  sideIn: curve([[0.18, 0.075], [0.26, 0.035], [0.4, 0.01], [0.54, 0], [0.64, 0.004], [0.76, 0.02], [0.86, 0.04]]),
  frontIn: (() => { const c = curve([[0.15, 0.1], [0.24, 0.035], [0.34, 0.012], [0.48, 0], [0.53, 0.008], [0.6, 0.05]]); return (y) => c(y); })(),
  rearIn: (() => { const c = curve([[0.2, 0.08], [0.32, 0.02], [0.46, 0], [0.56, 0.012], [0.62, 0.045], [0.84, 0.06]]); return (y) => c(y); })(),
  flare: [0.018, 0.022], flareReach: 0.13,
  sideH: curve([[-1.86, 0], [-1.7, 0.012], [-1.4, 0.075], [-1, 0.17], [-0.65, 0.27], [-0.35, 0.318], [0, 0.322], [0.17, 0.29], [0.45, 0.165], [0.68, 0.035], [COWL, 0]]),
  top: curve([[-1.9, 0.935], [TAIL, 0.94], [-1.5, 1.03], [-1.1, 1.128], [-0.7, 1.207], [-0.4, 1.248], [-0.15, 1.262], [0.02, 1.25], [0.12, 1.226], [0.4, 1.09], [COWL, 0.902], [0.9, 0.9]]),
  lean: 0.4, corner: 0.065,
  bow: curve([[-1.9, -0.13], [-1.3, -0.08], [-0.6, -0.05], [-0.2, 0], [0.1, 0.05], [0.4, 0.09], [COWL, 0.14]]),
});
const { skin, deck, dome, sFront, sRear, S_FRONT, S_REAR, zF, zR } = body;

/* ---- pop-up lamps: lid in the bonnet, hinged at its back edge ---- */
const LID = [[0.35, 1.78], [0.635, 1.755], [0.6, 1.955], [0.35, 2.015]];
/** Hinge line and opening angle; the same numbers stand in GLB_CAR_CONFIGS */
const POPUP = { y: 0.69, z: 1.78, angle: 0.8 };
const hoodLine = [[0.69, COWL + 0.02], [0.705, 1.2], [0.69, 1.6], [0.665, 1.74], [0.335, 1.765], [0.325, 2.03], [0.15, 2.055], [0, 2.06]];

const LAMP_Y = [0.527, 0.585];
const frontLamp = strip(sFront(0.4), sFront(0.63), ...LAMP_Y);
const mouth = strip(sFront(0.42), S_FRONT + 0.3, 0.235, 0.335);
const duct = strip(sFront(0.68), sFront(0.52), 0.24, 0.33);
const half = (poly) => poly.map(([s, y]) => [Math.min(s, S_FRONT), y]);
const tailLamp = strip(S_REAR, zR - 0.1, 0.655, 0.825);

const DOOR = [0.66, -0.5];
const SILL = 0.21;
const windowSide = [[0.53, 0.14], [-0.42, 0.08], [-0.3, 0.97], [0.16, 1.02], [0.4, 0.96]];
buildShell(mesh, body, {
  door: DOOR, sill: SILL, skirtF: 0.2, skirtR: 0.24, cowl: COWL, tail: TAIL, head: 0.07, wellX: 0.52,
  windows: [windowSide],
  rear: [[-0.44, 3], [-0.43, 2.2], [-0.5, 1.75], [-0.6, 1.1], [-0.84, 0.5], [-1.1, 0.26], [-1.5, 0.24], [-1.72, 0.5], [-1.79, 1.6], [-1.8, 3]],
  pillarLine: [[-0.47, 0.1], [-0.33, 0.98], [-0.24, 1.35], [0.1, 1.35]],
  hoodLine, noseHoles: [frontLamp, duct], ringHoles: [LID],
  liningBack: -1.9,
});
// The lid lies in the wing-top ring, so the bonnet line runs around it
seam(deck, along([...LID, LID[0]], 5));
patch('underbody', grow(LID, 0.012), offset(deck, -0.02));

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
  const [x, y, z] = [side * 0.48, 0.702, POPUP.z + 0.17];
  // Housing: frame around the lamp and cheeks running back to the hinge under the lid
  addGeometry('grille_black', at(box(0.25, 0.15, 0.03), x, y - 0.008, z - 0.03));
  for (const d of [-0.125, 0.113]) {
    const cheek = new THREE.Shape([[0.02, -0.04], [0.16, 0.066], [0.175, 0.066], [0.175, -0.085], [0.1, -0.085]].map((p) => new THREE.Vector2(...p)));
    addGeometry('grille_black', at(new THREE.ExtrudeGeometry(cheek, { depth: 0.012, bevelEnabled: false }).rotateY(-Math.PI / 2), x + d + 0.012, y, POPUP.z));
  }
  addGeometry('grille_black', at(box(0.25, 0.014, 0.05), x, y + 0.066, z - 0.012));
  addGeometry('grille_black', at(box(0.25, 0.014, 0.05), x, y - 0.082, z - 0.012));
  addGeometry('lamp_white', at(softBox(0.19, 0.125, 0.035, 0.014), x, y - 0.008, z));
}

/* ---- nose ---- */
patch('lamp_white', frontLamp, offset(skin, -0.012));
patch('glass_headlight', grow(frontLamp, 0.003), offset(skin, 0.001));
sweep('grille_black', skin, along([...frontLamp, frontLamp[0]], 5), [[-0.02, 0.004], [0.004, 0.003], [0.004, -0.006]]);
patch('lamp_orange', strip(sFront(0.37), sFront(0.56), 0.425, 0.472), offset(skin, 0.004));
patch('grille_black', half(mouth), offset(skin, 0.0025));
patch('seam_black', duct, offset(skin, -0.05));
sweep('grille_black', skin, along([...duct, duct[0]], 4), [[-0.05, 0], [0.003, 0.002], [0.003, -0.005]]);
for (const y of [0.265, 0.3]) sweep('plastic_black', skin, range(sFront(0.41), S_FRONT, 8).map((s) => [s, y]), [[0.003, -0.006], [0.014, 0], [0.003, 0.006]]);
// Lip
sweep('plastic_black', skin, range(zF - 0.02, S_FRONT, 22).map((s) => [s, 0.2]), [[-0.05, 0.02], [0.012, 0.02], [0.014, -0.012], [-0.05, -0.02]]);
// Indicator on the flank, bumper line
patch('lamp_orange', strip(zF + 0.03, zF + 0.13, 0.475, 0.51), offset(skin, 0.005));
const lineF = along([[AXLE_F + 0.345, 0.5], [zF, 0.505], [sFront(0.7), 0.505], [S_FRONT, 0.505]], 10);
seam(skin, lineF, 0.01);

/* ---- rubbing strip along the doors and around the tail ---- */
const rub = [[0, -0.022], [0.011, -0.018], [0.013, 0], [0.011, 0.018], [0, 0.022]];
const flank = (a, b, y0, y1, n = 8) => range(0, 1, n).map((t) => [a + (b - a) * t, y0 + (y1 - y0) * t]);
sweep('plastic_black', skin, flank(AXLE_F - 0.36, DOOR[0] + 0.006, 0.47, 0.47, 3), rub);
sweep('plastic_black', skin, flank(DOOR[0] - 0.006, DOOR[1] + 0.006, 0.47, 0.485), rub);
sweep('plastic_black', skin, flank(DOOR[1] - 0.006, AXLE_R + 0.36, 0.485, 0.49, 3), rub);
sweep('plastic_black', skin, [...flank(AXLE_R - 0.36, zR, 0.51, 0.515, 4), ...range(zR, S_REAR, 24).slice(1).map((s) => [s, 0.515])], rub.map(([o, a]) => [o * 1.3, a * 1.35]));

/* ---- tail: dark panel with the lamps ---- */
patch('grille_black', tailLamp, offset(skin, 0.003));
const lamp = (mat, x0, x1, y0, y1) => patch(mat, strip(sRear(x0), sRear(x1), y0, y1), offset(skin, 0.007));
lamp('lamp_red', 0.42, 0.7, 0.745, 0.812);
lamp('lamp_red', 0.5, 0.7, 0.668, 0.735);
lamp('lamp_white', 0.42, 0.492, 0.668, 0.735);
patch('lamp_orange', strip(sRear(0.71), zR - 0.115, 0.668, 0.735), offset(skin, 0.007));
patch('lamp_red', strip(sRear(0.71), zR - 0.115, 0.745, 0.812), offset(skin, 0.007));
patch('lamp_smoke', strip(sRear(0.29), sRear(0.41), 0.668, 0.812), offset(skin, 0.006));
seam(skin, range(zR - 0.05, S_REAR, 20).map((s) => [s, 0.635]), 0.01);
addPlate(mesh, body.skin(S_FRONT, 0.415)[2] + 0.014, 0.415, 1);
addPlate(mesh, body.skin(S_REAR, 0.74)[2] - 0.012, 0.742, -1);
// Small lip spoiler of the turbo
sweep('carpaint', deck, range(-0.64, 0.64, 20).map((x) => [x, -2.06 + 0.1 * Math.abs(x) ** 2.4]), [[-0.004, -0.05], [0.028, 0.012], [0.032, 0.03], [-0.004, 0.03]], false);
for (const x of [0.5]) {
  addGeometry('chassis_steel', at(tubeZ(0.036, 0.2, 14), x, 0.235, -2.06), true);
  addGeometry('seam_black', at(tubeZ(0.029, 0.202, 14), x, 0.235, -2.061), true);
}

/* ---- bonnet scoop of the turbo ---- */
{
  const x0 = 0.21;
  const [z0, z1] = [1.2, 1.52];
  const h = (z) => 0.05 * smooth(z, z0, z1 - 0.03);
  const rows = range(z0, z1, 8).map((z) => range(-1, 1, 12).map((u) => {
    const x = u * x0;
    return [x, body.deckY(x, z) + h(z) * (1 - Math.abs(u) ** 5), z];
  }));
  mesh.grid('carpaint', rows, () => [0, 1, 0]);
  const last = rows[rows.length - 1];
  mesh.grid('seam_black', [last.map((p) => [p[0] * 0.97, p[1] - 0.005, p[2] - 0.004]), last.map((p) => [p[0] * 0.97, body.deckY(p[0], z1) - 0.002, p[2] - 0.004])], () => [0, 0, 1]);
}

/* ---- small parts ---- */
addMirrors(mesh, { x: 0.78, y: 0.875, z: 0.42 });
patch('plastic_black', [[0.53, 0.1], [0.36, 0.08], [0.4, 0.75]], offset(dome, 0.004));
addGeometry('plastic_black', at(softBox(0.02, 0.045, 0.13, 0.008), skin(DOOR[1] + 0.14, 0.73)[0] + 0.003, 0.73, DOOR[1] + 0.14), true);
for (const x of [0.42, -0.18]) addGeometry('plastic_black', at(box(0.5, 0.012, 0.014).rotateZ(-0.03), x, 0.918, 0.87 - Math.abs(x) * 0.06));
sweep('plastic_black', dome, along([[-1.74, 2.98], [-1.3, 2.35]], 6), [[0.004, -0.007], [0.02, -0.005], [0.02, 0.005], [0.004, 0.007]], false);
sweep('carpaint', skin, range(AXLE_R + 0.36, AXLE_F - 0.36, 8).map((s) => [s, 0.2]), [[-0.06, -0.02], [0.012, -0.02], [0.016, 0.015], [0, 0.03]]);

addWheels(mesh, {
  axleF: AXLE_F, axleR: AXLE_R, halfTrack: 0.725, wheelR: WHEEL_R, tireW: 0.205, wheelIn: 0.208,
  // Five fat, slightly swept spokes
  face: (ri, w, lathe) => [
    spokedFace(ri, w, { count: 5, hole: [[0.085, -0.3], [0.135, -0.42], [0.18, -0.36], [0.184, -0.1], [0.184, 0.12], [0.176, 0.3], [0.13, 0.12], [0.09, -0.05]] }),
    lathe([[0.001, w * 0.55 + 0.034], [0.03, w * 0.55 + 0.032], [0.036, w * 0.55 + 0.02]], 14),
  ],
});

buildCabin(mesh, {
  seatX: 0.37, seatZ: -0.13, seatY: 0.36, back: 0.62, headY: 1.0, dashZ: 0.42, dashY: 0.8, dashW: 0.72, wheelZ: 0.27, wheelY: 0.755,
  tunnel: { y: 0.44, z0: -0.5, z1: 0.5 }, floor: { w: 0.74, z0: -0.6, z1: 0.86, back: -1.75, loadY: 0.62 },
});

await mesh.write(new URL('../public/models/mazda_rx7_fc.glb', import.meta.url), 'hala-planer-3d/scripts/build-rx7-fc.mjs');
console.log('popup', JSON.stringify(POPUP));
printKitNumbers(body, { halfTrack: 0.725, tireW: 0.205, yFront: 0.24, yRear: 0.3, ySill: 0.2, hoodZ: [0.95, 1.75], tailZ: -2.03 });

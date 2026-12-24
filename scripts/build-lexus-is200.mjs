/**
 * Generates public/models/lexus_is200.glb: an own, simple model of the Lexus IS200 Sport (XE10, 1999-2005).
 * Run: node scripts/build-lexus-is200.mjs
 */
import * as THREE from 'three';
import { addWheels, along, at, box, coupeBody, createMesh, curve, grow, offset, printKitNumbers, range, smooth, softBox, spokedFace, strip, tubeZ } from './lib/carMesh.mjs';
import { addMirrors, BASE_MATERIALS, buildCabin, buildShell } from './lib/coupeShell.mjs';

const mesh = createMesh({
  ...BASE_MATERIALS,
  carpaint: { color: '#a9b0b7', rough: 0.35, metal: 0.2 },
  lamp_smoke: { color: '#6f757a', rough: 0.3, metal: 0.4, double: true },
  badge_silver: { color: '#dfe3e6', rough: 0.3, metal: 0.5, double: true },
  // Not the headlamp glass: only the round elements behind it light up (CAR_LIGHTS). The game merges
  // materials that look the same, so it has to differ in more than the name
  glass_taillight: { ...BASE_MATERIALS.glass_headlight, color: '#e9ecee', rough: 0.16 },
});
const { patch, sweep, seam, addGeometry, grid } = mesh;

const AXLE_F = 1.415;
const AXLE_R = -1.255; // wheelbase 2670
const WHEEL_R = 0.313; // 215/45 R17
const COWL = 0.93;
const TAIL = -1.7;

const body = coupeBody({
  length: 4.4, axleF: AXLE_F, axleR: AXLE_R, wheelR: WHEEL_R, archR: 0.352,
  front: { depth: 0.44, n: 2.8 }, rear: { depth: 0.34, n: 3.5 },
  width: curve([[-2.2, 0.8], [-1.7, 0.842], [-1.25, 0.856], [-0.4, 0.856], [0.5, 0.854], [1.4, 0.852], [1.75, 0.838], [2.2, 0.79]]),
  base: curve([[-2.2, 0.965], [-1.85, 0.985], [-1.3, 0.965], [-0.6, 0.93], [0.3, 0.905], [0.9, 0.89], [1.3, 0.865], [1.65, 0.825], [1.95, 0.775], [2.12, 0.735], [2.2, 0.72]]),
  crown: curve([[-2.2, 0.025], [-1.8, 0.04], [-1, 0.05], [0.3, 0.05], [0.9, 0.07], [1.3, 0.075], [1.8, 0.055], [2.2, 0.012]]),
  // Raised middle of the bonnet between two creases
  relief: (x, z) => 0.012 * smooth(x, 0.5, 0.4) * smooth(z, 0.9, 1.1) * (1 - smooth(z, 1.85, 2.1)),
  round: curve([[-2.2, 0.045], [-1.7, 0.07], [-0.4, 0.06], [0.5, 0.06], [1.2, 0.08], [1.8, 0.075], [2.2, 0.05]]),
  sideIn: curve([[0.18, 0.075], [0.26, 0.032], [0.4, 0.006], [0.55, 0], [0.68, 0.006], [0.82, 0.022], [0.96, 0.046]]),
  frontIn: curve([[0.15, 0.1], [0.22, 0.03], [0.32, 0.005], [0.46, 0], [0.535, 0.012], [0.62, 0.045], [0.72, 0.085]]),
  rearIn: curve([[0.2, 0.085], [0.3, 0.02], [0.44, 0], [0.56, 0.004], [0.605, 0.028], [0.8, 0.045], [0.97, 0.062]]),
  flare: [0.012, 0.014], flareReach: 0.13,
  sideH: curve([[-1.74, 0], [-1.6, 0.04], [-1.35, 0.17], [-1.05, 0.31], [-0.7, 0.392], [-0.25, 0.418], [0.08, 0.4], [0.32, 0.31], [0.62, 0.165], [0.84, 0.045], [COWL, 0]]),
  top: curve([[-1.8, 1.02], [TAIL, 1.035], [-1.4, 1.185], [-1.08, 1.322], [-0.8, 1.39], [-0.45, 1.417], [-0.15, 1.42], [0.08, 1.4], [0.22, 1.36], [0.55, 1.19], [COWL, 0.975], [1.1, 0.965]]),
  lean: 0.36, corner: 0.07,
  bow: curve([[-1.9, -0.13], [-1.3, -0.1], [-0.8, -0.05], [-0.3, 0], [0.1, 0.05], [0.45, 0.1], [COWL, 0.15]]),
});
const { skin, deck, dome, sFront, sRear, S_FRONT, S_REAR, zF, zR } = body;
const front = (s, y) => [Math.min(s, S_FRONT), y];

/* ---- outlines on the skin: s runs along the side and around the corners, y is the height ---- */
const headLamp = [[sFront(0.385), 0.572], [sFront(0.6), 0.548], [zF + 0.1, 0.565], [1.72, 0.655], [1.735, 0.7], [zF + 0.08, 0.705], [sFront(0.62), 0.69], [sFront(0.4), 0.655]];
const grille = [[sFront(0.345), 0.575], [sFront(0.26), 0.548], front(S_FRONT, 0.545), front(S_FRONT, 0.66), [sFront(0.345), 0.652]];
const intake = strip(sFront(0.44), S_FRONT, 0.235, 0.335);
const fog = [[sFront(0.7), 0.262], [sFront(0.54), 0.25], [sFront(0.52), 0.322], [sFront(0.68), 0.338]];
const tailLamp = [[sRear(0.6), 0.64], [sRear(0.545), 0.905], [zR - 0.05, 0.9], [zR + 0.075, 0.83], [zR + 0.02, 0.67], [zR - 0.06, 0.64]];

const DOOR = [0.8, -0.2];
const DOOR_R = -1.08;
const SILL = 0.215;
const windowF = [[0.6, 0.24], [-0.14, 0.1], [-0.14, 0.97], [0.12, 1.0], [0.36, 0.92]];
const windowR = [[-0.25, 0.1], [-0.98, 0.12], [-1.24, 0.34], [-1.12, 0.78], [-0.9, 0.97], [-0.25, 0.97]];
buildShell(mesh, body, {
  door: DOOR, sill: SILL, skirtF: 0.2, skirtR: 0.235, cowl: COWL, tail: TAIL, head: 0.17, wellX: 0.53,
  windows: [windowF, windowR],
  rear: [[-1.02, 3], [-1.02, 2.1], [-1.3, 2.07], [-1.6, 2.07], [-1.62, 3]],
  pillarLine: [[-0.195, 0.1], [-0.195, 0.98], [-0.17, 1.35], [0.2, 1.35], [0.36, 1.2]],
  hoodLine: [[0.725, COWL + 0.02], [0.725, 1.3], [0.7, 1.65], [0.62, 1.9], [0.45, 2.02], [0.3, 2.065], [0, 2.095]],
  noseHoles: [headLamp], tailHoles: [tailLamp],
  liningBack: -1.75,
});

// Close the hairline between the skin and the bonnet / boot lid at the ends of the car
for (const [a, c] of [[S_FRONT, 1.5], [S_REAR, -1.8]]) sweep('carpaint', skin, body.topEdge(a, c, 90).map(([s, y]) => [s, y - 0.003]), [[0, -0.006], [0.0012, 0], [-0.001, 0.005], [-0.005, 0.011]]);

/* ---- second pair of doors, boot lid ---- */
seam(skin, along([[DOOR_R - 0.03, body.topY(DOOR_R)], [DOOR_R - 0.02, 0.69], ...range(66, 14, 8).map((d) => [AXLE_R + 0.41 * Math.cos((d * Math.PI) / 180), WHEEL_R + 0.41 * Math.sin((d * Math.PI) / 180)]), [-0.84, SILL + 0.004], [DOOR[1], SILL + 0.004]], 3));
seam(dome, along([[DOOR_R - 0.03, -1], [-1.19, 0.05], [-1.3, 0.36], [-1.16, 0.86], [-0.95, 1.35], [-0.22, 1.35]], 8));
const LID = 0.525;
seam(deck, along([[LID + 0.09, TAIL + 0.02], [LID + 0.07, -1.95], [LID, body.skin(sRear(LID), body.topY(sRear(LID)))[2] + 0.004]], 6));
seam(skin, along([[sRear(LID), body.topY(sRear(LID))], [sRear(LID + 0.045), 0.64], [sRear(LID + 0.03), 0.605], [S_REAR, 0.605]], 10));
patch('grille_black', [[-0.147, 0.1], [-0.243, 0.1], [-0.243, 0.97], [-0.147, 0.97]], offset(dome, 0.003));
seam(dome, along([[-0.985, 0.12], [-0.955, 0.95]], 6), 0.022);

/** Number plate; the blue band is on the left for whoever looks at it */
const plate = (z, y, dir) => {
  addGeometry('plate_white', at(box(0.52, 0.112, 0.008), 0, y, z));
  addGeometry('plate_blue', at(box(0.042, 0.11, 0.009), dir * -0.238, y, z + dir * 0.0006));
};

/* ---- headlamps: dark-chrome bowl, two round units, amber corner, clear lens ---- */
const closed = (p) => along([...p, p[0]], 5);
const disc = (mat, x, y, r, off, ry = r) => patch(mat, range(0, 2 * Math.PI, 22).slice(1).map((a) => [sRear(x) + r * Math.cos(a), y + ry * Math.sin(a)]), offset(skin, off));
patch('lamp_smoke', headLamp, offset(skin, -0.05));
sweep('grille_black', skin, closed(headLamp), [[-0.05, 0], [0.002, 0.001], [0.002, -0.005]]);
for (const [x, y, r] of [[0.475, 0.615, 0.04], [0.61, 0.62, 0.05]]) {
  const [px, , pz] = skin(sFront(x), y);
  const unitGeo = (rad, d) => new THREE.CylinderGeometry(rad, rad * 0.9, d, 20).rotateX(Math.PI / 2).rotateY(0.25);
  addGeometry('lamp_reflector', at(unitGeo(r, 0.03), px, y, pz - 0.036), true);
  addGeometry('lamp_white', at(unitGeo(r * 0.62, 0.034), px, y, pz - 0.033), true);
}
patch('lamp_orange', [[zF + 0.075, 0.6], [1.755, 0.665], [1.76, 0.692], [zF + 0.075, 0.695]], offset(skin, -0.03));
patch('glass_headlight', headLamp, offset(skin, 0.001));

/* ---- grille, bumper ---- */
patch('seam_black', grille, offset(skin, 0.0025));
sweep('badge_silver', skin, along([...grille.slice(3), ...grille.slice(0, 3)], 5), [[0, 0.004], [0.01, 0.003], [0.012, -0.004], [0.002, -0.009]]);
for (const y of [0.575, 0.6, 0.625]) sweep('lamp_smoke', skin, range(sFront(0.338), S_FRONT, 8).map((s) => [s, y]), [[0.002, -0.005], [0.007, -0.004], [0.008, 0.003], [0.002, 0.005]]);
/** The oval L */
const badge = (z, y, r, dir) => {
  addGeometry('badge_silver', at(new THREE.TorusGeometry(r, r * 0.13, 6, 26).scale(1, 0.72, 0.6), 0, y, z));
  addGeometry('badge_silver', at(box(r * 0.2, r * 1.15, 0.006).rotateZ(-0.45 * dir), -0.18 * r * dir, y + 0.08 * r, z));
  addGeometry('badge_silver', at(box(r * 1.25, r * 0.18, 0.006), 0.22 * r * dir, y - 0.36 * r, z));
};
badge(skin(S_FRONT, 0.603)[2] + 0.014, 0.603, 0.05, 1);
patch('seam_black', intake, offset(skin, 0.0025));
for (const y of [0.262, 0.285, 0.308]) sweep('plastic_black', skin, range(sFront(0.43), S_FRONT, 8).map((s) => [s, y]), [[0.003, -0.004], [0.007, 0], [0.003, 0.004]]);
patch('grille_black', grow(fog, 0.012), offset(skin, 0.0025));
patch('lamp_white', fog, offset(skin, 0.006));
seam(skin, along([[AXLE_F + 0.35, 0.44], [1.79, 0.53], [zF + 0.06, 0.548]], 6), 0.008);
patch('lamp_orange', strip(AXLE_F - 0.44, AXLE_F - 0.39, 0.605, 0.63), offset(skin, 0.005));
sweep('carpaint', skin, range(zF - 0.03, S_FRONT, 26).map((s) => [s, 0.205]), [[-0.06, 0.03], [0.004, 0.03], [0.018, -0.005], [0.014, -0.022], [-0.06, -0.022]]);
plate(skin(S_FRONT, 0.42)[2] + 0.012, 0.425, 1);

/* ---- tail: the famous clear lamps with round red elements ---- */
patch('lamp_smoke', tailLamp, offset(skin, -0.03));
sweep('grille_black', skin, closed(tailLamp), [[-0.03, 0], [0.002, 0.001], [0.002, -0.005]]);
disc('grille_black', 0.685, 0.81, 0.082, 0.003, 0.075);
disc('lamp_red', 0.685, 0.81, 0.072, 0.007, 0.066);
disc('lamp_orange', 0.755, 0.693, 0.03, 0.005);
disc('lamp_white', 0.665, 0.69, 0.03, 0.005);
patch('glass_taillight', tailLamp, offset(skin, 0.001));
// Second red pair in the boot lid
disc('grille_black', 0.405, 0.785, 0.056, 0.003);
disc('lamp_red', 0.405, 0.785, 0.047, 0.007);
seam(skin, along([[AXLE_R - 0.352, 0.56], [zR + 0.02, 0.615], [sRear(LID + 0.05), 0.612]], 8), 0.008);
patch('seam_black', strip(sRear(0.3), S_REAR, 0.695, 0.84), offset(skin, 0.0025));
sweep('carpaint', skin, range(sRear(0.33), S_REAR, 8).map((s) => [s, 0.852]), [[0, -0.018], [0.02, -0.014], [0.022, 0.006], [0, 0.016]]);
plate(skin(S_REAR, 0.765)[2] - 0.01, 0.765, -1);
badge(skin(S_REAR, 0.905)[2] - 0.004, 0.905, 0.046, -1);
sweep('carpaint', deck, range(-0.62, 0.62, 22).map((x) => [x, -2.095 + 0.12 * Math.abs(x) ** 2.4]), [[-0.004, -0.05], [0.02, 0.01], [0.024, 0.028], [-0.004, 0.03]], false);
patch('plastic_black', strip(sRear(0.55), S_REAR, 0.25, 0.31), offset(skin, 0.002));
addGeometry('badge_silver', at(tubeZ(0.042, 0.2, 18), 0.48 * -1, 0.255, -2.12));
addGeometry('seam_black', at(tubeZ(0.034, 0.202, 18), 0.48 * -1, 0.255, -2.1215));

/* ---- flanks ---- */
const rub = [[0, -0.02], [0.009, -0.016], [0.011, 0], [0.009, 0.016], [0, 0.02]];
const flank = (a, b, y0, y1, n = 6) => range(0, 1, n).map((t) => [a + (b - a) * t, y0 + (y1 - y0) * t]);
sweep('carpaint', skin, flank(DOOR[0] - 0.006, DOOR[1] + 0.006, 0.43, 0.445), rub);
sweep('carpaint', skin, flank(DOOR[1] - 0.006, AXLE_R + 0.42, 0.445, 0.45), rub);
sweep('carpaint', skin, flank(AXLE_R + 0.36, AXLE_F - 0.36, 0.205, 0.205, 8), [[-0.06, -0.024], [0.01, -0.024], [0.018, 0.01], [0, 0.032]]);
for (const z of [DOOR[1] + 0.13, DOOR_R + 0.17]) {
  addGeometry('seam_black', at(softBox(0.012, 0.05, 0.12, 0.005), skin(z, 0.765)[0] - 0.002, 0.765, z), true);
  addGeometry('carpaint', at(softBox(0.024, 0.026, 0.15, 0.01), skin(z, 0.77)[0] + 0.008, 0.77, z), true);
}
addMirrors(mesh, { x: 0.79, y: 0.935, z: 0.56, w: 0.19, h: 0.125, mat: 'carpaint' });
patch('plastic_black', [[0.61, 0.2], [0.47, 0.18], [0.49, 0.8]], offset(dome, 0.004));
patch('seam_black', [...range(0.41, 0, 5).map((x) => [x, -0.27])].concat([[0, -0.62], [0.41, -0.62]]).map(([x, z]) => [z, 3 - x / 0.62]), offset(dome, 0.002)); // sunroof
for (const x of [0.42, -0.2]) addGeometry('plastic_black', at(box(0.52, 0.012, 0.014).rotateZ(-0.03), x, 1.0, 1.045 - Math.abs(x) * 0.07));

addWheels(mesh, {
  axleF: AXLE_F, axleR: AXLE_R, halfTrack: 0.744, wheelR: WHEEL_R, tireW: 0.215, wheelIn: 0.222,
  // Seven slim spokes of the Sport
  face: (ri, w, lathe) => [
    spokedFace(ri, w, { count: 7, hole: [[0.075, -0.16], [0.12, -0.3], [0.185, -0.335], [0.2, -0.24], [0.203, 0], [0.2, 0.24], [0.185, 0.335], [0.12, 0.3], [0.075, 0.16]] }),
    lathe([[0.001, w * 0.55 + 0.034], [0.028, w * 0.55 + 0.032], [0.034, w * 0.55 + 0.02]], 14),
  ],
});

buildCabin(mesh, {
  seatX: 0.36, seatZ: -0.12, seatY: 0.44, back: 0.62, headY: 1.1, dashZ: 0.6, dashY: 0.92, dashW: 0.74, wheelZ: 0.4, wheelY: 0.86,
  rear: { w: 1.24, y: 0.48, z: -0.86, h: 0.56 },
  tunnel: { y: 0.5, z0: -0.6, z1: 0.65 }, floor: { w: 0.74, z0: -1.28, z1: 1.0, back: -1.68, loadY: 0.93 },
});

await mesh.write(new URL('../public/models/lexus_is200.glb', import.meta.url), 'hala-planer-3d/scripts/build-lexus-is200.mjs');
printKitNumbers(body, { halfTrack: 0.744, tireW: 0.215, yFront: 0.24, yRear: 0.3, ySill: 0.2, hoodZ: [1.1, 1.85], tailZ: -2.06 });

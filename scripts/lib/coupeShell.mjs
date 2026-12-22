/** Everything the coupes have in common: panels, glass, lining, arches, floor, cabin furniture. */
import * as THREE from 'three';
import { along, at, box, grow, lerp, offset, range, softBox, strip, tubeX, tubeZ } from './carMesh.mjs';

export const BASE_MATERIALS = {
  carpaint: { color: '#a3161c', rough: 0.35, metal: 0.2 },
  seam_black: { color: '#08090a', rough: 0.9, metal: 0, double: true },
  plastic_black: { color: '#17181a', rough: 0.78, metal: 0, double: true },
  grille_black: { color: '#0c0d0e', rough: 0.6, metal: 0, double: true },
  window_glass: { color: '#26333a', rough: 0.1, metal: 0.1, alpha: 0.5, double: true },
  glass_headlight: { color: '#e4edf2', rough: 0.1, metal: 0.1, alpha: 0.3 },
  lamp_reflector: { color: '#c9d0d6', rough: 0.35, metal: 0.45, double: true },
  lamp_orange: { color: '#e8821c', rough: 0.4, metal: 0, double: true },
  lamp_red: { color: '#a81218', rough: 0.38, metal: 0, double: true },
  lamp_white: { color: '#dfe3e4', rough: 0.4, metal: 0, double: true },
  mirror_face: { color: '#9fb0bc', rough: 0.35, metal: 0.45 },
  plate_white: { color: '#eceeec', rough: 0.55, metal: 0 },
  plate_blue: { color: '#1c3f94', rough: 0.55, metal: 0 },
  tire_rubber: { color: '#1b1c1d', rough: 0.92, metal: 0 },
  rim_alloy: { color: '#b4b9be', rough: 0.4, metal: 0.42 },
  brake_disk: { color: '#5c5f62', rough: 0.6, metal: 0.4 },
  underbody: { color: '#101112', rough: 0.95, metal: 0, double: true },
  chassis_steel: { color: '#3a3b3d', rough: 0.7, metal: 0.35 },
  interior_shell: { color: '#3b3c40', rough: 0.95, metal: 0, double: true },
  interior_floor: { color: '#1d1e20', rough: 1, metal: 0, double: true },
  interior_seat: { color: '#2f3135', rough: 0.95, metal: 0 },
  interior_dash: { color: '#26272a', rough: 0.85, metal: 0, double: true },
};

/**
 * door [front, rear] z, sill y, cowl / tail z of the glasshouse, head = z of the windscreen's top edge,
 * windows: side windows as (z, t) outlines, rear: outline of the rear glass from its top centre to its
 * bottom centre (t = 3 on the centre line), hoodLine: [x, z][] shut line from the cowl to the front centre,
 * noseHoles / tailHoles: openings in the paint, deckHoles: openings in the bonnet,
 * skirt(s): lower edge of the painted skin in front of and behind the wheels
 */
export function buildShell(mesh, b, o) {
  const { patch, sweep, seam, grid } = mesh;
  const { skin, deck, dome, arch, degAtY, topEdge, deckEdge, bowZ, S_FRONT, S_REAR, spec } = b;
  const [doorF, doorR] = o.door;
  const shoulder = typeof spec.round === 'function' ? spec.round : () => spec.round;

  /* ---- painted sides ---- */
  patch('carpaint', [
    [doorF, o.sill], ...arch(spec.axleF, 180 - degAtY(o.sill), degAtY(o.skirtF)), [S_FRONT, o.skirtF], ...topEdge(S_FRONT, doorF, 34),
  ], skin, { holes: o.noseHoles });
  patch('carpaint', [[doorR, o.sill], [doorF, o.sill], ...topEdge(doorF, doorR, 10)], skin);
  patch('carpaint', [
    ...arch(spec.axleR, degAtY(o.sill), 180 - degAtY(o.skirtR)), [S_REAR, o.skirtR], ...topEdge(S_REAR, doorR, 34), [doorR, o.sill],
  ], skin, { holes: o.tailHoles });

  // The deck starts vertical at its edge, so coarse triangles leave hairline gaps there: paint behind them
  sweep('carpaint', skin, topEdge(S_FRONT, S_REAR, 110).map(([s, y]) => [s, y - 0.003]), [[-0.003, -0.012], [-0.002, 0], [-0.0035, 0.01], [-0.0065, 0.02], [-0.012, 0.03]]);

  /* ---- bonnet, wing tops, boot lid ---- */
  const footX = (z) => b.edgeX(z) - shoulder(z);
  const across = (z, x0, x1, dz, n = 10) => range(x0, x1, n).map((x) => [x, bowZ(z, x) + dz]);
  const hoodBack = across(o.cowl, 0, o.hoodLine[0][0], 0.012);
  patch('carpaint', [...deckEdge(S_FRONT, o.cowl, 60), [footX(o.cowl), o.cowl], hoodBack[hoodBack.length - 1], ...o.hoodLine.slice(1)], deck, { holes: o.ringHoles });
  patch('carpaint', [...hoodBack, ...o.hoodLine.slice(1)], deck, { holes: o.deckHoles });
  patch('plastic_black', [...across(o.cowl, 0, footX(o.cowl) - 0.02, 0.05), ...across(o.cowl, 0, footX(o.cowl) - 0.02, -0.05).reverse()], offset(deck, -0.012));
  seam(deck, along([hoodBack[hoodBack.length - 1], ...o.hoodLine.slice(1)], 5));
  patch('carpaint', [...deckEdge(S_REAR, o.tail, 50), [footX(o.tail), o.tail], ...across(o.tail, 0, footX(o.tail), 0).reverse()], deck);

  /* ---- glasshouse ---- */
  const A = o.pillarT ?? 2.05;
  const screen = [[o.cowl, 3], [o.cowl, A], [o.head, A], [o.head, 3]];
  patch('carpaint', [
    [o.cowl, -1], [o.tail, -1], [o.tail, 3], ...[...o.rear].reverse(), [o.head, 3], [o.head, A], [o.cowl, A],
  ], dome, { holes: o.windows });
  const rubber = [[-0.008, -0.013], [0.004, -0.011], [0.004, 0.011], [-0.008, 0.013]];
  const closed = (w) => along([...w, w[0]], 8);
  for (const w of o.windows) {
    patch('window_glass', w, offset(dome, -0.006));
    sweep('seam_black', dome, closed(w), rubber);
  }
  for (const w of [screen, o.rear]) {
    patch('window_glass', w, offset(dome, -0.006));
    sweep('seam_black', dome, along(w, 10), rubber.map(([n, a]) => [n, a * 1.4]));
  }

  /* ---- door shut lines ---- */
  const doorY = range(o.sill, b.topY(doorF), 6);
  seam(skin, doorY.map((y) => [doorF, y]));
  seam(skin, range(o.sill, b.topY(doorR), 6).map((y) => [doorR, y]));
  seam(skin, range(doorR, doorF, 8).map((s) => [s, o.sill + 0.004]));
  if (o.pillarLine) seam(dome, along([[doorR, -1], ...o.pillarLine], 8));

  /* ---- lining: the same surfaces moved inwards ---- */
  const wide = o.windows.map((w) => grow(w, 0.012, 0.03));
  const rearWide = o.rear.map(([z, t], i) => [z + (i === 0 || i === 1 ? 0.012 : -0.0), t < 3 ? t - 0.03 : 3]);
  const lining = offset(dome, -0.03);
  patch('interior_shell', [
    [o.cowl - 0.05, 0], [o.tail, 0], [o.tail, 3], ...[...rearWide].reverse(), [o.head - 0.012, 3], [o.head - 0.012, A - 0.05], [o.cowl - 0.05, A - 0.05],
  ], lining, { holes: wide, flip: true, max: 0.4, tol: 0.006 });
  const inner = offset(skin, -0.035);
  const linerR = spec.archR + 0.02;
  patch('interior_shell', [
    [o.liningBack, o.sill + 0.06], ...arch(spec.axleR, 180 - degAtY(o.sill + 0.06, linerR), degAtY(o.sill + 0.06, linerR), linerR),
    [o.cowl + 0.08, o.sill + 0.06], ...topEdge(o.cowl + 0.08, o.liningBack, 14).map(([s, y]) => [s, y + 0.02]),
  ], inner, { flip: true, max: 0.4, tol: 0.006 });
  // Shoulder between the two
  sweep('interior_shell', dome, range(o.cowl, o.tail, 12).map((z) => [z, -0.35]), [[-0.05, -0.06], [-0.035, 0], [-0.05, 0.06]]);
  // Window reveals: close the edge between the lining and the rubber
  const reveal = (pts) => grid('grille_black', [pts.map((p) => offset(dome, 0.001)(...p)), pts.map((p) => offset(dome, -0.034)(...p))], () => [0, 1, 0], true);
  for (const w of wide) reveal(closed(w));
  reveal(along(rearWide, 10));
  reveal(along(screen.slice(1), 10));

  /* ---- wheel arches ---- */
  for (const [z, y0, y1] of [[spec.axleF, o.skirtF, o.sill], [spec.axleR, o.sill, o.skirtR]]) {
    const ring = arch(z, degAtY(y0), 180 - degAtY(y1), spec.archR, 26);
    // Rolled lip: a small painted edge that turns inwards
    sweep('carpaint', skin, ring, [[-0.03, 0], [0.002, -0.001], [0.005, 0.007], [0, 0.014]]);
    const linerX = (s, y) => offset(skin, -0.02)(s, Math.max(o.sill, y))[0];
    const liner = arch(z, -14, 194, spec.archR + 0.004, 18);
    grid('underbody', [liner.map(([s, y]) => [linerX(s, y), y, s]), liner.map(([s, y]) => [o.wellX, y, s])], (p) => [0, spec.wheelR - p[1], z - p[2]], true);
    grid('underbody', [liner.map(([s, y]) => [o.wellX, y, s]), liner.map(([s]) => [o.wellX, 0.2, s])], () => [1, 0, 0], true);
  }

  /* ---- underneath ---- */
  const y0 = o.floorY ?? 0.19;
  const pan = (za, zb, x, y = y0) => mesh.addGeometry('underbody', at(box(x * 2, 0.025, zb - za), 0, y, (za + zb) / 2));
  const [zf, zr, r] = [spec.axleF, spec.axleR, spec.archR + 0.01];
  pan(zr, b.F - 0.22, o.wellX);
  pan(-b.F + 0.12, zr, o.wellX, o.skirtR + 0.03);
  pan(zr + r, zf - r, spec.width(0) - 0.05);
  pan(-b.F + 0.3, zr - r, spec.width(zr) - 0.14, o.skirtR + 0.03);
  for (const z of [zf, zr]) {
    mesh.addGeometry('chassis_steel', at(tubeX(0.03, o.wellX * 2 + 0.1), 0, spec.wheelR - 0.04, z));
    mesh.addGeometry('chassis_steel', at(box(0.5, 0.05, 0.16), 0, y0 - 0.02, z));
  }
  mesh.addGeometry('chassis_steel', at(tubeZ(0.032, zf - zr + 0.6), 0.02, y0 - 0.03, -0.1));
  mesh.addGeometry('chassis_steel', at(tubeZ(0.075, 0.5, 12).scale(1.3, 0.7, 1), 0.02, y0 - 0.03, -0.1));
}

/** Front seats, rear bench, dash, tunnel, wheel: seen from outside (the cockpit view brings its own dash) */
export function buildCabin(mesh, { floorY = 0.24, seatX, seatZ, seatY, back = 0.6, headY, dashZ, dashY, dashW, wheelZ, wheelY, rear, tunnel, floor }) {
  const g = (mat, geo, mirror) => mesh.addGeometry(mat, geo, mirror);
  g('interior_floor', at(box(floor.w * 2, 0.015, floor.z1 - floor.z0), 0, floorY, (floor.z0 + floor.z1) / 2));
  g('interior_seat', at(softBox(0.5, 0.15, 0.5, 0.055).rotateX(-0.12), seatX, seatY, seatZ), true);
  g('interior_seat', at(softBox(0.12, 0.09, 0.46, 0.04).rotateX(-0.12), seatX + 0.2, seatY + 0.07, seatZ), true);
  g('interior_seat', at(softBox(0.12, 0.09, 0.46, 0.04).rotateX(-0.12), seatX - 0.2, seatY + 0.07, seatZ), true);
  g('interior_seat', at(softBox(0.48, back, 0.13, 0.055).rotateX(-0.36), seatX, seatY + back * 0.46, seatZ - 0.27 - back * 0.13), true);
  g('interior_seat', at(softBox(0.25, 0.16, 0.08, 0.035).rotateX(-0.25), seatX, headY, seatZ - 0.27 - back * 0.36), true);
  if (rear) {
    g('interior_seat', at(softBox(rear.w, 0.13, 0.42, 0.05).rotateX(-0.15), 0, rear.y, rear.z));
    g('interior_seat', at(softBox(rear.w, rear.h, 0.11, 0.045).rotateX(-0.45), 0, rear.y + rear.h * 0.45, rear.z - 0.24 - rear.h * 0.1));
  }
  // Load floor behind the seats
  g('interior_floor', at(box(floor.w * 1.55, 0.015, floor.z0 - floor.back), 0, floor.loadY, (floor.z0 + floor.back) / 2));
  g('interior_floor', at(box(floor.w * 1.55, floor.loadY - floorY, 0.015), 0, (floor.loadY + floorY) / 2, floor.z0));
  const ys = [[0.24, -0.03], [0.1, 0], [-0.05, 0], [-0.12, -0.05], [-0.09, -0.24], [0.02, -0.36]];
  mesh.grid('interior_dash', ys.map(([z, y]) => range(-dashW, dashW, 8).map((x) => [x, dashY + y - 0.02 * (x / dashW) ** 4, dashZ + z - 0.07 * (x / dashW) ** 2])), () => [0, 1, -0.5]);
  g('interior_dash', at(box(0.22, tunnel.y - floorY, tunnel.z1 - tunnel.z0), 0, (tunnel.y + floorY) / 2, (tunnel.z0 + tunnel.z1) / 2));
  g('interior_dash', at(new THREE.TorusGeometry(0.182, 0.015, 8, 28).rotateX(0.35), seatX, wheelY, wheelZ));
  g('interior_dash', at(softBox(0.3, 0.05, 0.03, 0.012).rotateX(0.35), seatX, wheelY, wheelZ + 0.01));
  g('interior_dash', at(tubeZ(0.028, 0.22).rotateX(0.35), seatX, wheelY - 0.045, wheelZ + 0.12));
}

/** Door mirror on a foot; `mat` = carpaint or plastic_black */
export function addMirrors(mesh, { x, y, z, w = 0.2, h = 0.125, mat = 'plastic_black' }) {
  mesh.addGeometry(mat, at(softBox(w, h, 0.095, 0.04).rotateY(-0.12), x + w / 2 + 0.02, y + h / 2, z), true);
  mesh.addGeometry('plastic_black', at(softBox(0.1, 0.05, 0.07, 0.015), x + 0.01, y + 0.02, z + 0.01), true);
  mesh.addGeometry('mirror_face', at(box(w * 0.84, h * 0.78, 0.006).rotateY(-0.12), x + w / 2 + 0.02, y + h / 2, z - 0.05), true);
}

export function addPlate(mesh, z, y, dir, tilt = 0) {
  mesh.addGeometry('plate_white', at(box(0.52, 0.112, 0.008).rotateX(tilt), 0, y, z));
  mesh.addGeometry('plate_blue', at(box(0.042, 0.11, 0.009).rotateX(tilt), -dir * 0.238, y, z + dir * 0.0006));
}

export { lerp, strip };

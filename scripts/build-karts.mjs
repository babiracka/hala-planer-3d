/**
 * Generates public/models/gokart_rental.glb and gokart_racing.glb: own, simple models of a rental kart with a bumper all
 * round it and of a six-speed racing kart. No particular make.
 * Run: node scripts/build-karts.mjs (prints the sizes for CATALOG)
 */
import * as THREE from 'three';
import { at, box, createMesh, softBox, tubeX } from './lib/carMesh.mjs';

// Parts that are not painted are called "floor" or "seat", so that they never come off as a door or a bumper
// (carDamageParts.ts); "interior_steer" turns in the cockpit view (cockpitShell.ts)
const MATERIALS = {
  carpaint: { color: '#d3202a', rough: 0.35, metal: 0.1 },
  tire_rubber: { color: '#17181a', rough: 0.95, metal: 0 },
  rim_alloy: { color: '#c9ccd0', rough: 0.35, metal: 0.8 },
  floor_frame: { color: '#3a3f45', rough: 0.45, metal: 0.6 },
  floor_tray: { color: '#a7abb0', rough: 0.4, metal: 0.7 },
  floor_plastic: { color: '#1c1d20', rough: 0.8, metal: 0 },
  floor_engine: { color: '#8a8e93', rough: 0.5, metal: 0.65 },
  floor_pipe: { color: '#5d5148', rough: 0.4, metal: 0.75 },
  floor_plate: { color: '#f3f4f2', rough: 0.6, metal: 0 },
  floor_tank: { color: '#d8d2b8', rough: 0.55, metal: 0 },
  seat_shell: { color: '#26282c', rough: 0.55, metal: 0.05, double: true },
  interior_steer: { color: '#101113', rough: 0.85, metal: 0 },
};

/** Wheel centre and lean; the same numbers stand in cockpitSpecs.ts and carSeats.ts */
const STEER = { y: 0.52, z: 0.12, tilt: 0.75, r: 0.155 };
const R = 0.139;

async function buildKart(name, k) {
  const mesh = createMesh(MATERIALS);
  const bounds = new THREE.Box3();
  const put = (mat, g, mirror = false) => {
    g.computeBoundingBox();
    bounds.union(g.boundingBox);
    if (mirror) bounds.expandByPoint(g.boundingBox.max.clone().setX(-g.boundingBox.max.x)).expandByPoint(g.boundingBox.min.clone().setX(-g.boundingBox.min.x));
    mesh.addGeometry(mat, g, mirror);
  };
  /** Round bar from a to b */
  const bar = (mat, a, b, r, mirror = false) => {
    const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const g = new THREE.CylinderGeometry(r, r, p.distanceTo(q), 9);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize()));
    put(mat, at(g, ...p.add(q).multiplyScalar(0.5).toArray()), mirror);
  };
  const bent = (mat, pts, r, mirror = false) => {
    for (let i = 1; i < pts.length; i++) bar(mat, pts[i - 1], pts[i], r, mirror);
  };
  const tilted = (g, rx, x, y, z) => at(g.rotateX(rx), x, y, z);

  /* wheels */
  for (const [z, half, w] of [[k.axleF, k.trackF, k.tyreF], [k.axleR, k.trackR, k.tyreR]]) {
    const lathe = (pairs, seg) => new THREE.LatheGeometry(pairs.map(([r, x]) => new THREE.Vector2(r, x)), seg).rotateZ(-Math.PI / 2);
    const h = w / 2;
    put('tire_rubber', at(lathe([[0.066, -h * 0.8], [0.09, -h * 0.98], [R - 0.022, -h], [R - 0.004, -h * 0.84], [R, -h * 0.6], [R, h * 0.6], [R - 0.004, h * 0.84], [R - 0.022, h], [0.09, h * 0.98], [0.066, h * 0.8]], 28), half, R, z), true);
    put('rim_alloy', at(lathe([[0.066, -h * 0.8], [0.056, -h * 0.5], [0.056, h * 0.5], [0.068, h * 0.82]], 24), half, R, z), true);
    put('rim_alloy', at(new THREE.CylinderGeometry(0.058, 0.058, 0.012, 20).rotateZ(Math.PI / 2), half + h * 0.25, R, z), true);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      put('rim_alloy', at(tubeX(0.008, 0.02, 6), half + h * 0.25 + 0.01, R + Math.cos(a) * 0.035, z + Math.sin(a) * 0.035), true);
    }
  }

  /* frame, floor, axles */
  const Y = 0.062;
  bent('floor_frame', [[0.2, Y, 0.86 * k.nose], [0.24, Y, 0.5], [0.33, Y, 0.1], [0.33, Y, k.axleR - 0.12]], 0.016, true);
  for (const z of [0.86 * k.nose, 0.42, -0.12, k.axleR - 0.1]) bar('floor_frame', [-0.31, Y, z], [0.31, Y, z], 0.015);
  put('floor_tray', at(box(0.5, 0.006, 0.86), 0, Y - 0.014, 0.37));
  bar('floor_tray', [-(k.trackR - 0.03), R, k.axleR], [k.trackR - 0.03, R, k.axleR], 0.02);
  bent('floor_frame', [[0.3, Y, 0.45], [k.trackF - k.tyreF / 2 - 0.03, R, k.axleF], [k.trackF, R, k.axleF]], 0.015, true);
  bar('floor_tray', [0.03, 0.13, 0.42], [k.trackF - k.tyreF / 2 - 0.02, 0.12, k.axleF - 0.09], 0.007, true);
  for (const [x, z] of [[0.19, -0.02], [0.2, 0]]) bar('floor_frame', [x, Y, 0.7 + z], [x, 0.24, 0.76 + z], 0.009, true);
  put('floor_tray', tilted(softBox(0.09, 0.11, 0.012, 0.005), 0.35, 0.19, 0.2, 0.735), true);

  /* seat: a shell along a profile, its sides pulled up */
  const profile = new THREE.SplineCurve([[-0.1, 0.13], [-0.2, 0.085], [-0.36, 0.075], [-0.5, 0.12], [-0.6, 0.28], [-0.68, 0.5], [-0.71, 0.6]].map(([z, y]) => new THREE.Vector2(z, y)));
  const seat = new THREE.PlaneGeometry(1, 1, 14, 22);
  const p = seat.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2;
    const t = p.getY(i) + 0.5;
    const c = profile.getPoint(t);
    const n = profile.getTangent(t);
    const lift = Math.abs(u) ** 3 * (0.13 + 0.05 * Math.sin(t * Math.PI));
    const half = 0.185 + 0.02 * Math.sin(t * Math.PI) - 0.05 * Math.max(0, t - 0.8) * 5 * 0.6;
    p.setXYZ(i, u * half, c.y + n.x * -lift, c.x + n.y * lift);
  }
  seat.computeVertexNormals();
  put('seat_shell', seat);
  bent('floor_frame', [[0.33, Y, -0.45], [0.24, 0.36, -0.55]], 0.01, true);

  /* steering */
  const steer = (mat, g) => put(mat, at(g.rotateX(STEER.tilt), 0, STEER.y, STEER.z));
  steer('interior_steer', new THREE.TorusGeometry(STEER.r, 0.015, 9, 30));
  steer('interior_steer', softBox(0.1, 0.07, 0.022, 0.01));
  for (const a of [0, Math.PI, -Math.PI / 2]) steer('interior_steer', at(box(STEER.r - 0.02, 0.026, 0.008), (STEER.r + 0.02) / 2, 0, 0).rotateZ(a));
  bar('floor_frame', [0, STEER.y - 0.012, STEER.z + 0.012], [0, 0.13, 0.44], 0.011);
  bent('floor_frame', [[0.2, Y, 0.36], [0.02, 0.35, 0.25]], 0.009, true);
  put('floor_tank', at(softBox(0.22, 0.15, 0.24, 0.03), 0, Y + 0.075, 0.2));

  /* bodywork */
  put('carpaint', tilted(softBox(0.27, 0.34, 0.03, 0.013), -0.42, 0, 0.39, 0.42));
  put('floor_plate', tilted(softBox(0.19, 0.19, 0.008, 0.003), -0.42, 0, 0.4, 0.443));
  k.body({ put, bar, bent, tilted, Y });

  await mesh.write(new URL(`../public/models/${name}.glb`, import.meta.url), 'hala-planer-3d/scripts/build-karts.mjs');
  const s = bounds.getSize(new THREE.Vector3());
  console.log(name, 'width', s.x.toFixed(3), 'length', s.z.toFixed(3), 'height', s.y.toFixed(3), 'y0', bounds.min.y.toFixed(4), 'z', bounds.min.z.toFixed(3), bounds.max.z.toFixed(3));
}

/** Rounded rectangle, w across and l along */
function roundRect(w, l, r, Type) {
  const s = new Type();
  s.moveTo(-w / 2 + r, -l / 2).lineTo(w / 2 - r, -l / 2).absarc(w / 2 - r, -l / 2 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(w / 2, l / 2 - r).absarc(w / 2 - r, l / 2 - r, r, 0, Math.PI / 2, false);
  s.lineTo(-w / 2 + r, l / 2).absarc(-w / 2 + r, l / 2 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-w / 2, -l / 2 + r).absarc(-w / 2 + r, -l / 2 + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

await buildKart('gokart_rental', {
  axleF: 0.54, axleR: -0.53, trackF: 0.52, trackR: 0.53, tyreF: 0.115, tyreR: 0.15, nose: 0.95,
  body({ put, bar, tilted, Y }) {
    // Plastic bumper all round, as every rental kart has
    const ring = (mat, w, l, r, t, y, h) => {
      const shape = roundRect(w, l, r, THREE.Shape);
      shape.holes.push(roundRect(w - t * 2, l - t * 2, r - t, THREE.Path));
      const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 9 });
      put(mat, at(g.rotateX(-Math.PI / 2), 0, y, 0));
    };
    ring('floor_plastic', 1.376, 1.976, 0.26, 0.07, 0.075, 0.13);
    ring('carpaint', 1.33, 1.93, 0.24, 0.045, 0.21, 0.035);
    for (const z of [0.8, -0.78]) bar('floor_frame', [-0.3, Y + 0.03, z], [-0.3, 0.12, z * 1.18], 0.014, true);
    put('carpaint', tilted(softBox(0.56, 0.05, 0.3, 0.02), 0.32, 0, 0.27, 0.74));
    put('carpaint', at(softBox(0.2, 0.05, 0.62, 0.02), 0.5, 0.27, 0), true);
    // Four-stroke with a fan cowling beside the seat, silencer behind it
    put('floor_engine', at(softBox(0.2, 0.2, 0.24, 0.02), -0.31, 0.24, -0.3));
    put('floor_plastic', at(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 18).rotateZ(Math.PI / 2), -0.42, 0.25, -0.3));
    put('floor_tank', at(softBox(0.18, 0.1, 0.2, 0.025), -0.31, 0.39, -0.3));
    put('floor_pipe', at(new THREE.CylinderGeometry(0.055, 0.055, 0.24, 14).rotateZ(Math.PI / 2), -0.2, 0.3, -0.83));
    bar('floor_pipe', [-0.3, 0.26, -0.4], [-0.3, 0.3, -0.83], 0.016);
    bar('floor_pipe', [-0.2, 0.3, -0.83], [-0.2, 0.3, -0.95], 0.014);
  },
});

await buildKart('gokart_racing', {
  axleF: 0.53, axleR: -0.52, trackF: 0.545, trackR: 0.595, tyreF: 0.13, tyreR: 0.205, nose: 0.9,
  body({ put, bar, bent, tilted, Y }) {
    // Nose, side pods and rear bumper
    put('carpaint', tilted(softBox(0.98, 0.13, 0.16, 0.05), 0.12, 0, 0.13, 0.84));
    put('carpaint', tilted(softBox(0.42, 0.05, 0.3, 0.02), 0.42, 0, 0.24, 0.72));
    put('carpaint', at(softBox(0.24, 0.17, 0.62, 0.05), 0.535, 0.165, 0), true);
    put('floor_plate', at(box(0.006, 0.1, 0.24), 0.656, 0.17, -0.05), true);
    put('carpaint', at(softBox(1.3, 0.13, 0.11, 0.045), 0, 0.165, -0.865));
    bar('floor_frame', [0.24, Y, -0.6], [0.24, 0.15, -0.85], 0.013, true);
    // Water-cooled 125 on the right, expansion chamber along it, radiator on the left
    put('floor_engine', at(softBox(0.17, 0.17, 0.26, 0.02), -0.32, 0.17, -0.27));
    put('floor_engine', tilted(softBox(0.13, 0.17, 0.13, 0.015), 0.25, -0.32, 0.31, -0.22));
    put('floor_plastic', at(softBox(0.13, 0.11, 0.24, 0.03), -0.3, 0.42, -0.42));
    bent('floor_pipe', [[-0.36, 0.3, -0.14], [-0.44, 0.27, -0.05], [-0.46, 0.27, -0.2]], 0.022);
    put('floor_pipe', at(new THREE.CylinderGeometry(0.03, 0.058, 0.2, 14).rotateX(Math.PI / 2), -0.46, 0.27, -0.29));
    put('floor_pipe', at(new THREE.CylinderGeometry(0.058, 0.024, 0.26, 14).rotateX(Math.PI / 2), -0.46, 0.27, -0.52));
    put('floor_engine', at(new THREE.CylinderGeometry(0.034, 0.034, 0.2, 12).rotateX(Math.PI / 2), -0.46, 0.29, -0.74));
    put('floor_engine', tilted(softBox(0.18, 0.32, 0.04, 0.008), -0.35, 0.33, 0.3, -0.3));
    bar('floor_tray', [0.24, Y, -0.6], [0.24, 0.12, -0.6], 0.02);
  },
});

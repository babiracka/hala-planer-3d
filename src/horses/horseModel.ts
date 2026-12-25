import * as THREE from 'three';
import { merged, painted } from '../traffic/trafficModels';
import { FIELD, SILKS, type Race } from './races';

/**
 * A horse with its jockey out of a few tubes, drawn eight at a time. Local +Z is ahead, 0 is the ground (m).
 * White parts take the colour of the coat or of the silks.
 */
type Section = readonly [z: number, y: number, halfWidth: number, halfHeight: number];
const ROUND = 10;
function tube(sections: readonly Section[], color: string): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  sections.forEach(([z, y, rx, ry]) => {
    for (let k = 0; k < ROUND; k++) { const a = (k / ROUND) * Math.PI * 2; pos.push(Math.cos(a) * rx, y + Math.sin(a) * ry, z); }
  });
  for (let i = 0; i + 1 < sections.length; i++) for (let k = 0; k < ROUND; k++) {
    const [a, b, c, d] = [i * ROUND + k, i * ROUND + ((k + 1) % ROUND), (i + 1) * ROUND + k, (i + 1) * ROUND + ((k + 1) % ROUND)];
    index.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return painted(g, color);
}
const DARK = '#1d1715';
const block = (color: string, w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0) =>
  painted(new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), color);
const ball = (color: string, r: number, x: number, y: number, z: number) => painted(new THREE.SphereGeometry(r, 10, 8).translate(x, y, z), color);
const limb = (color: string, top: number, bottom: number, length: number) =>
  painted(new THREE.CylinderGeometry(top, bottom, length, 7).translate(0, -length / 2, 0), color);

const coatParts = () => merged([
  tube([[-0.98, 1.3, 0.01, 0.01], [-0.95, 1.29, 0.16, 0.18], [-0.78, 1.28, 0.25, 0.29], [-0.5, 1.27, 0.28, 0.32], [-0.05, 1.22, 0.26, 0.3], [0.35, 1.2, 0.25, 0.33], [0.65, 1.25, 0.2, 0.3], [0.84, 1.3, 0.12, 0.2], [0.9, 1.32, 0.01, 0.01]], '#ffffff'),
  tube([[0.42, 1.36, 0.14, 0.2], [0.7, 1.52, 0.12, 0.2], [0.98, 1.74, 0.09, 0.16], [1.2, 1.9, 0.08, 0.12], [1.28, 1.92, 0.01, 0.01]], '#ffffff'),
  tube([[1.06, 1.93, 0.02, 0.03], [1.12, 1.92, 0.09, 0.13], [1.28, 1.86, 0.095, 0.13], [1.5, 1.77, 0.065, 0.08], [1.68, 1.7, 0.055, 0.065], [1.73, 1.68, 0.01, 0.01]], '#ffffff'),
  ...[-1, 1].map((s) => painted(new THREE.ConeGeometry(0.035, 0.14, 5).translate(s * 0.055, 2.08, 1.13), '#ffffff')),
]);
const darkParts = () => merged([
  tube([[-1.5, 1.02, 0.02, 0.05], [-1.35, 1.12, 0.06, 0.11], [-1.1, 1.32, 0.06, 0.09], [-0.92, 1.4, 0.03, 0.04]], DARK),
  block(DARK, 0.04, 0.12, 0.78, 0, 1.85, 0.83, -0.66),
  ...[-1, 1].map((s) => ball(DARK, 0.022, s * 0.088, 1.92, 1.27)),
  block('#2a1c14', 0.5, 0.05, 0.42, 0, 1.56, 0.02),
  // Reins
  ...[-1, 1].map((s) => block('#2a1c14', 0.015, 0.02, 0.95, s * 0.1, 1.79, 1.02, 0.1)),
  // Jockey: boots, breeches, face
  ...[-1, 1].flatMap((s) => [block('#17181c', 0.09, 0.34, 0.12, s * 0.3, 1.38, 0.02, 0.25), block('#f1efe9', 0.14, 0.15, 0.46, s * 0.22, 1.66, 0.04, 0.3)]),
  block('#f1efe9', 0.3, 0.2, 0.26, 0, 1.82, -0.22),
  ball('#e0b090', 0.095, 0, 2.08, 0.42),
]);
const silkParts = () => merged([
  tube([[-0.28, 1.86, 0.1, 0.09], [-0.1, 1.94, 0.17, 0.13], [0.2, 2.02, 0.19, 0.12], [0.34, 2.02, 0.08, 0.07]], '#ffffff'),
  ...[-1, 1].map((s) => block('#ffffff', 0.085, 0.09, 0.44, s * 0.19, 1.87, 0.42, 0.5)),
  painted(new THREE.SphereGeometry(0.125, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 2.12, 0.41), '#ffffff'),
  // Saddlecloth
  ...[-1, 1].map((s) => block('#ffffff', 0.02, 0.34, 0.42, s * 0.275, 1.36, 0.02)),
]);
const THIGH = 0.52;
const thigh = () => limb('#ffffff', 0.1, 0.055, THIGH + 0.03);
const shin = () => merged([limb('#8d8480', 0.05, 0.032, 0.5), painted(new THREE.CylinderGeometry(0.045, 0.06, 0.09, 7).translate(0, -0.535, 0), DARK)]);

/** Where the legs hang, and when in a stride each lands */
const LEGS: ReadonlyArray<readonly [x: number, y: number, z: number, phase: number]> = [
  [-0.14, 1.1, -0.72, 0], [0.14, 1.1, -0.72, 0.12], [-0.13, 1.1, 0.55, 0.47], [0.13, 1.1, 0.55, 0.6],
];
/** One gallop stride covers this much (m) */
const STRIDE = 6.6;

export interface Pose { x: number; y: number; z: number; rotY: number; /** Up (+) the slope (rad) */ slope: number; run: number; speed: number }

export function makeHorses() {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const mesh = (g: THREE.BufferGeometry, n: number): THREE.InstancedMesh => {
    const m = new THREE.InstancedMesh(g, material, n);
    m.castShadow = true;
    // All over the course: its bounds change with every frame
    m.frustumCulled = false;
    m.raycast = () => {};
    group.add(m);
    return m;
  };
  const [coat, dark, silks] = [coatParts(), darkParts(), silkParts()].map((g) => mesh(g, FIELD));
  const [upper, lower] = [thigh(), shin()].map((g) => mesh(g, FIELD * LEGS.length));
  const color = new THREE.Color();
  const [at, turn, move, part] = [new THREE.Matrix4(), new THREE.Euler(0, 0, 0, 'YXZ'), new THREE.Matrix4(), new THREE.Matrix4()];
  const all = [coat, dark, silks, upper, lower];
  return {
    group,
    dress(race: Race) {
      race.runners.forEach((r, i) => {
        coat.setColorAt(i, color.set(r.coat));
        silks.setColorAt(i, color.set(SILKS[i]));
        dark.setColorAt(i, color.set('#ffffff'));
        LEGS.forEach((_, k) => { upper.setColorAt(i * 4 + k, color.set(r.coat)); lower.setColorAt(i * 4 + k, color); });
      });
      for (const m of all) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    },
    pose(i: number, p: Pose) {
      const k = Math.min(1, p.speed / 13);
      const phase = p.run / STRIDE + i * 0.37;
      const beat = Math.sin(phase * Math.PI * 2);
      turn.set(-p.slope + 0.05 * k * beat, p.rotY, 0);
      at.makeRotationFromEuler(turn).setPosition(p.x, p.y + 0.06 * k * (1 + Math.cos(phase * Math.PI * 2)), p.z);
      for (const m of [coat, dark, silks]) m.setMatrixAt(i, at);
      LEGS.forEach(([x, y, z, late], leg) => {
        const a = (phase + late) * Math.PI * 2;
        // Forward in the air with the knee bent, back on the ground
        move.makeRotationX(-0.72 * k * Math.sin(a)).setPosition(x, y, z);
        part.multiplyMatrices(at, move);
        upper.setMatrixAt(i * 4 + leg, part);
        move.makeRotationX(1.25 * k * Math.max(0, Math.cos(a))).setPosition(0, -THIGH, 0);
        lower.setMatrixAt(i * 4 + leg, part.multiply(move));
      });
    },
    moved() { for (const m of all) m.instanceMatrix.needsUpdate = true; },
    dispose() { for (const m of all) { m.geometry.dispose(); m.dispose(); } material.dispose(); },
  };
}

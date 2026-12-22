import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Aftermarket rims and the brakes behind them, in unit space: axle along X with +X outwards, 1 = half the
 * rim's width along X and the lip's radius across. Shared by every car; each wheel only scales them.
 */

interface Spokes {
  count: number;
  /** Angle between the hub end and the rim end; two values = crossing pairs */
  twist: readonly number[];
  /** Width at the hub and at the rim */
  width: readonly [number, number];
  /** Face position along the axle at the hub and at the rim */
  face: readonly [number, number];
  depth: number;
  /** Face width relative to the back (a sharp or a flat spoke) */
  crown: number;
}

const STYLES: Record<number, Spokes> = {
  1: { count: 5, twist: [0], width: [0.3, 0.2], face: [0.42, 0.6], depth: 0.34, crown: 0.62 },
  2: { count: 10, twist: [0.3, -0.3], width: [0.085, 0.065], face: [0.5, 0.62], depth: 0.2, crown: 0.6 },
  3: { count: 12, twist: [0.34], width: [0.115, 0.4], face: [0.56, 0.68], depth: 0.1, crown: 0.93 },
};

const HUB_R = 0.2;
const BARREL_R = 0.9;

/** Profile in (x, r) turned around the axle */
function lathe(profile: ReadonlyArray<readonly [number, number]>, segments: number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([x, r]) => new THREE.Vector2(r, x)), segments);
  g.rotateZ(-Math.PI / 2);
  return plain(g);
}

function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(out.attributes)) if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  return out;
}

function spokes(s: Spokes): THREE.BufferGeometry {
  const pos: number[] = [];
  const N = 5;
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < s.count; i++) {
    for (const twist of s.twist) {
      const rings: number[][][] = [];
      for (let q = 0; q <= N; q++) {
        const f = q / N;
        const r = HUB_R * 0.8 + (BARREL_R + 0.02 - HUB_R * 0.8) * f;
        const a = (i / s.count) * Math.PI * 2 + twist * f;
        const w = (s.width[0] + (s.width[1] - s.width[0]) * f) / 2;
        const x = s.face[0] + (s.face[1] - s.face[0]) * f;
        const at = (side: number, dx: number): number[] => [
          x - dx,
          Math.cos(a) * r - Math.sin(a) * side,
          Math.sin(a) * r + Math.cos(a) * side,
        ];
        rings.push([at(-w * s.crown, 0), at(w * s.crown, 0), at(w, s.depth), at(-w, s.depth)]);
      }
      for (let q = 0; q < N; q++) {
        for (let k = 0; k < 4; k++) quad(rings[q][k], rings[q][(k + 1) % 4], rings[q + 1][(k + 1) % 4], rings[q + 1][k]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function nuts(face: number): THREE.BufferGeometry[] {
  return Array.from({ length: 5 }, (_, i) => {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const g = new THREE.CylinderGeometry(0.022, 0.022, 0.14, 6);
    g.rotateZ(-Math.PI / 2);
    g.translate(face, Math.cos(a) * 0.125, Math.sin(a) * 0.125);
    return plain(g);
  });
}

const rims = new Map<number, THREE.BufferGeometry>();

/** Group 0 = coloured centre, group 1 = polished lip and barrel, group 2 = brake disc */
export function getRimGeometry(style: number): THREE.BufferGeometry {
  const s = STYLES[style] ?? STYLES[1];
  let g = rims.get(style);
  if (g) return g;
  const f = s.face[0];
  const centre = mergeGeometries([
    spokes(s),
    lathe([[f - 0.45, HUB_R], [f - 0.02, HUB_R], [f + 0.03, HUB_R - 0.03], [f + 0.03, 0.07], [f + 0.1, 0.06], [f + 0.11, 0]], 28),
    ...nuts(f + 0.04),
  ]);
  const lip = lathe([[1.0, 0.985], [1.03, 0.995], [1.03, 0.965], [0.97, 0.955], [0.72, BARREL_R + 0.02], [0.66, BARREL_R], [-0.9, BARREL_R - 0.03], [-1, 0.97]], 48);
  const disc = lathe([[-0.28, 0.2], [-0.28, 0.7], [-0.12, 0.7], [-0.12, 0.42], [-0.06, 0.4], [-0.06, 0.1]], 36);
  g = mergeGeometries([centre, lip, disc], true);
  for (const part of [centre, lip, disc]) part.dispose();
  rims.set(style, g);
  return g;
}

let caliper: THREE.BufferGeometry | null = null;

/** Caliper over the back edge of the disc; does not turn with the wheel */
export function getCaliperGeometry(): THREE.BufferGeometry {
  if (caliper) return caliper;
  const shape = new THREE.Shape();
  const [a0, a1] = [Math.PI - 0.42, Math.PI + 0.42];
  shape.absarc(0, 0, 0.78, a0, a1, false);
  shape.absarc(0, 0, 0.46, a1 - 0.08, a0 + 0.08, true);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.4, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 1, curveSegments: 10 });
  // Shape plane (x, y) -> wheel plane (z, y), extrusion -> axle
  g.rotateY(Math.PI / 2);
  g.translate(-0.36, 0, 0);
  caliper = plain(g);
  return caliper;
}

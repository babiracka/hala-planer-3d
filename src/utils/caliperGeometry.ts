import * as THREE from 'three';

/**
 * Brake caliper for cars whose model has none, seen through the workshop's rims. Unit space: axle along X
 * with +X outwards, 1 = half the factory rim's width along X and the lip's radius across.
 */

const OUTER = 0.07;

/** Outer end of the caliper on a wheel with these lips (m from the wheel's middle) */
export function caliperOuter(lipOut: number, lipIn: number): number {
  return (lipOut - lipIn) / 2 + ((lipOut + lipIn) / 2) * OUTER;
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
  caliper = g;
  return g;
}

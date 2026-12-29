import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { runSize, runType, type InstallationRun } from './run';

/** Cables are drawn thicker than they are: at true size they vanish from across the hall */
const MIN_RADIUS = 0.018;
/** Distance between the collars of a duct (m), the length it is sold in */
const COLLAR_STEP = 3;

const UP = new THREE.Vector3(0, 1, 0);

/** One mesh for the whole route. `grow` makes it thicker (m), for the outline and the click target */
export function buildRunGeometry(run: InstallationRun, grow = 0): THREE.BufferGeometry {
  const type = runType(run);
  const size = runSize(run);
  const points = run.points.map((p) => new THREE.Vector3(...p));
  const parts: THREE.BufferGeometry[] = [];
  const put = (g: THREE.BufferGeometry, at: THREE.Vector3, axes: THREE.Matrix4) => {
    parts.push(g.applyMatrix4(axes.clone().setPosition(at)));
  };
  const w = Math.max(size.w, MIN_RADIUS * 2) + grow * 2;
  const h = Math.max(size.h, MIN_RADIUS * 2) + grow * 2;
  const collars = type.layer === 'vent' && grow === 0;
  const collar = 0.012;

  // Level direction the route goes in: gives a rectangular duct its sides where it goes straight up
  const heading = new THREE.Vector3(1, 0, 0);
  for (let i = 1; i < points.length; i++) {
    const d = points[i].clone().sub(points[i - 1]);
    if (Math.hypot(d.x, d.z) > 0.01) {
      heading.set(d.x, 0, d.z).normalize();
      break;
    }
  }

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dir = b.clone().sub(a);
    const length = dir.length();
    if (length < 0.005) continue;
    dir.divideScalar(length);
    if (Math.hypot(dir.x, dir.z) > 0.01) heading.set(dir.x, 0, dir.z).normalize();
    // Own axes: Y along the segment, X across it and level
    const side = new THREE.Vector3().crossVectors(UP, heading).normalize();
    const axes = new THREE.Matrix4().makeBasis(side, dir, new THREE.Vector3().crossVectors(side, dir));
    const mid = a.clone().lerp(b, 0.5);

    if (type.shape === 'round') put(new THREE.CylinderGeometry(w / 2, w / 2, length, 14, 1), mid, axes);
    else put(new THREE.BoxGeometry(w, length, h), mid, axes);

    if (collars) {
      const n = Math.max(1, Math.ceil(length / COLLAR_STEP));
      for (let k = 0; k <= n; k++) {
        const at = a.clone().lerp(b, k / n);
        if (type.shape === 'round') put(new THREE.CylinderGeometry(w / 2 + collar, w / 2 + collar, 0.03, 14, 1), at, axes);
        else put(new THREE.BoxGeometry(w + collar * 2, 0.03, h + collar * 2), at, axes);
      }
    }

    // The bend at the far end
    if (i < points.length - 1) {
      if (type.shape === 'round') put(new THREE.SphereGeometry(w / 2, 14, 10), b, new THREE.Matrix4());
      else {
        const next = points[i + 1].clone().sub(b).normalize();
        const level = Math.abs(dir.y) < 0.01 && Math.abs(next.y) < 0.01;
        if (level) put(new THREE.CylinderGeometry(w / 2, w / 2, h, 20, 1), b, new THREE.Matrix4());
        else put(new THREE.BoxGeometry(w, h, h), b, new THREE.Matrix4().makeBasis(side, UP, heading.clone()));
      }
    }
  }
  const merged = parts.length ? mergeGeometries(parts) : new THREE.BufferGeometry();
  parts.forEach((g) => g.dispose());
  return merged;
}

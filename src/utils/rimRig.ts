import * as THREE from 'three';
import { caliperOuter } from './caliperGeometry';
import { acquireRim, getRimMaterial, releaseRim } from './rimDesignGeometry';
import { RIM_DESIGNS } from './rimDesigns';
import { buildRimGeometry, maxRimLip, RimProfile } from './rimShape';
import { getWheelProfiles } from './tireStretch';
import type { RigWheel, WheelRig } from './wheelRig';

/** One wheel's rim in its final size (m) */
export interface RimFit {
  /** 0 = the car's own rim, otherwise position in RIM_DESIGNS + 1 */
  design: number;
  color: number;
  /** Scale along the axle that comes with the tyre size (`wheel.rim.scale.x`) */
  scale: number;
  rimR: number;
  /** Added to each side of the rim on top of that scale */
  half: number;
  /** Lip depth: total for a pattern, over the factory one for the car's own rim */
  lip: number;
}

interface WheelState {
  key: string;
  /** Reshaped meshes of the car's own rim with the shared geometry to put back */
  swapped: Array<{ mesh: THREE.Mesh; stock: THREE.BufferGeometry }>;
  custom: { mesh: THREE.Mesh; key: string } | null;
}

interface Measured extends RimProfile {
  /** Outer end of the calipers, or null without them */
  caliper: number | null;
}

const states = new WeakMap<WheelRig, WheelState[]>();
const measured = new WeakMap<RigWheel, Measured>();

/** Stock rim section; measured once, before anything is reshaped */
function measureRim(rig: WheelRig, wheel: RigWheel): Measured | null {
  const known = measured.get(wheel);
  if (known) return known;
  const p = getWheelProfiles(rig)[wheel.index];
  if (!p) return null;
  const outer = p.sides[wheel.sideSign > 0 ? 1 : 0];
  const inner = p.sides[wheel.sideSign > 0 ? 0 : 1];
  let face = -Infinity;
  let back = Infinity;
  let caliper: number | null = null;
  const each = (group: THREE.Group, visit: (u: number, r: number) => void) => {
    for (const child of group.children) {
      const pos = (child as THREE.Mesh).geometry?.getAttribute('position');
      if (!pos) continue;
      for (let i = 0; i < pos.count; i++) visit(pos.getX(i) * wheel.sideSign, Math.hypot(pos.getY(i), pos.getZ(i)));
    }
  };
  each(wheel.rim, (u, r) => {
    if (r > p.rimR * 0.8) return;
    face = Math.max(face, u);
    back = Math.min(back, u);
  });
  each(wheel.fixed, (u) => {
    caliper = Math.max(caliper ?? -Infinity, u);
  });
  if (!(face > back)) return null;
  const m = { rimR: p.rimR, face, back, lipOut: outer.lipX, lipIn: inner.lipX, caliper };
  measured.set(wheel, m);
  return m;
}

function restore(state: WheelState, wheel: RigWheel): void {
  for (const { mesh, stock } of state.swapped) {
    mesh.geometry.dispose();
    mesh.geometry = stock;
  }
  if (state.custom) {
    state.custom.mesh.removeFromParent();
    releaseRim(state.custom.key);
  }
  wheel.rim.visible = true;
  wheel.fixed.position.x = 0;
}

export function releaseRims(rig: WheelRig): void {
  states.get(rig)?.forEach((state, i) => restore(state, rig.wheels[i]));
  states.delete(rig);
}

function fitWheel(rig: WheelRig, wheel: RigWheel, fit: RimFit): Pick<WheelState, 'swapped' | 'custom'> {
  const none = { swapped: [], custom: null };
  const m = measureRim(rig, wheel);
  if (!m) return none;
  const side = wheel.sideSign;
  if (fit.design > 0) {
    const out = m.lipOut * fit.scale + fit.half;
    const inn = m.lipIn * fit.scale + fit.half;
    const d = RIM_DESIGNS[fit.design - 1];
    // The centre never goes past the middle of the inner half
    const lip = Math.min(fit.lip, out + inn * 0.4);
    const { key, geometry } = acquireRim({ design: fit.design, color: fit.color, r: fit.rimR, out, in: inn, lip });
    const mesh = new THREE.Mesh(geometry, getRimMaterial());
    mesh.name = 'rim-design';
    mesh.receiveShadow = true;
    // Built for the left side; the right one is its mirror image
    mesh.scale.x = side;
    wheel.spin.add(mesh);
    wheel.rim.visible = false;
    const room = out - lip - d.dish - d.thickness - 0.012;
    // A car without calipers of its own may wear the workshop's (carStyleRig.ts): always right behind the spokes
    const over = m.caliper !== null ? Math.max(0, m.caliper * fit.scale - room) : caliperOuter(m.lipOut, m.lipIn) * fit.scale - room;
    wheel.fixed.position.x = -side * over;
    return { swapped: [], custom: { mesh, key } };
  }
  if (fit.half === 0 && fit.lip === 0) return none;
  // The groups are scaled along the axle, the geometry is in the space before that
  const half = fit.half / fit.scale;
  const shape = { half, lip: Math.min(fit.lip / fit.scale, maxRimLip(m, half)) };
  const swapped: WheelState['swapped'] = [];
  for (const child of [...wheel.rim.children, ...wheel.fixed.children]) {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) continue;
    const stock = mesh.geometry;
    mesh.geometry = buildRimGeometry(stock, m, shape, side);
    swapped.push({ mesh, stock });
  }
  return { swapped, custom: null };
}

/** Puts the rims on the car. Rebuilds a wheel only when its own numbers change (null = leave it factory) */
export function applyRims(rig: WheelRig, fits: Array<RimFit | null>): void {
  let list = states.get(rig);
  if (!list) states.set(rig, (list = rig.wheels.map(() => ({ key: '', swapped: [], custom: null }))));
  for (const wheel of rig.wheels) {
    const fit = fits[wheel.index];
    const key = fit && (fit.design > 0 || fit.half !== 0 || fit.lip !== 0) ? JSON.stringify(fit) : '';
    const state = list[wheel.index];
    if (state.key === key) continue;
    // Measured before the first change, so sizes never add up
    measureRim(rig, wheel);
    const old = { ...state };
    restore(old, wheel);
    Object.assign(state, { key, swapped: [], custom: null }, fit && key ? fitWheel(rig, wheel, fit) : null);
  }
}

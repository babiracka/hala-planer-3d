import * as THREE from 'three';
import { peekCarDamage, type CarDamageState } from '../../utils/carDamage';
import { getDebrisContainer, removeDebris, spawnDebris } from '../../utils/carDebris';
import { markReflectorDirty, requestShadowMapUpdate } from '../../utils/renderControl';
import { getWheelProfiles } from '../../utils/tireStretch';
import { getWheelRig, wheelRollingRadius } from '../../utils/wheelRig';

/** Tyres that have come off (tireOff.ts), by car: copies that share the geometry of the real one, hidden meanwhile */
const loose = new Map<string, THREE.Object3D>();
const CENTRE = new THREE.Vector3();

function throwTire(carId: string, state: CarDamageState, tire: THREE.Group, spin: THREE.Group, side: number, radius: number, nowSec: number): void {
  const container = getDebrisContainer();
  if (!container) return;
  const copy = tire.clone();
  copy.visible = true;
  spin.add(copy);
  spin.updateWorldMatrix(true, true);
  const out = new THREE.Vector3(side, 0, 0).transformDirection(spin.matrixWorld);
  container.attach(copy);
  const li = state.lastImpact;
  const [vx, vz] = nowSec - li.time < 1.5 ? [li.carVx, li.carVz] : [0, 0];
  const vel = new THREE.Vector3(vx * 0.6 + out.x * 2.5, 2.5, vz * 0.6 + out.z * 2.5);
  spawnDebris(copy, copy, CENTRE, new THREE.Vector3(0.09, radius, radius), vel, new THREE.Vector3(vz, 1, -vx).multiplyScalar(0.3));
  loose.set(carId, copy);
}

/** Every frame for every car with damage: a model may have been mounted again since */
export function syncTireOff(state: CarDamageState, carId: string, group: THREE.Object3D, nowSec: number): void {
  const rig = getWheelRig(group);
  if (!rig) return;
  for (const w of rig.wheels) {
    const off = w.index === state.tireOff;
    if (off === !w.tire.visible) continue;
    if (off && !loose.has(carId)) throwTire(carId, state, w.tire, w.spin, w.sideSign, wheelRollingRadius(w), nowSec);
    w.tire.visible = !off;
    // The rim stands on the road
    const rimR = (getWheelProfiles(rig)[w.index]?.rimR ?? w.radius) * w.rim.scale.y;
    w.spin.position.y = w.fixed.position.y = off ? Math.min(0, rimR - wheelRollingRadius(w)) : 0;
    requestShadowMapUpdate(1);
    markReflectorDirty();
  }
}

/** Takes away the tyres that are back on, and those of cars that are gone */
export function clearLooseTires(all = false): void {
  loose.forEach((obj, carId) => {
    if (!all && (peekCarDamage(carId)?.tireOff ?? -1) >= 0) return;
    removeDebris(obj);
    obj.removeFromParent();
    loose.delete(carId);
    requestShadowMapUpdate(1);
  });
}

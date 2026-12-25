import type { MutableRefObject } from 'react';
import { CATALOG, type SceneObject } from '../types';
import type { DriftFxFrameData } from '../utils/driftPhysics';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { bumpCar } from '../utils/playerKnockdown';
import { noteOwnKnock } from '../events/damage';
import { cityHeightAt } from './cityWorld';
import { furniture } from './furniture';
import type { MovingCar, Posts } from './lampPosts';

export interface KnockProps {
  objects: SceneObject[];
  drivingCarId: string | null;
  driftFxRef: MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: MutableRefObject<Map<string, RemoteCarLiveState>>;
}

/** Once per frame: cars, ours and the others', against things that stand along the street */
export function knockPosts(posts: Posts, { objects, drivingCarId, driftFxRef, remoteCarStatesRef }: KnockProps, eye: { x: number; z: number }, now: number): void {
  const remote = remoteCarStatesRef?.current;
  const fx = driftFxRef.current;
  const car: MovingCar = { x: fx.carX, z: fx.carZ, y: 0, vx: fx.vx, vz: fx.vz, rotY: fx.rotY, width: fx.carWidth, length: fx.carLength };
  if (drivingCarId && fx.active && !fx.airborne && fx.speed > 5) {
    car.y = cityHeightAt(car.x, car.z);
    if (posts.fell(car, now)) { bumpCar(drivingCarId); noteOwnKnock(posts === furniture ? 'furniture' : 'lamp'); }
  }
  remote?.forEach((r) => {
    const own = objects.find((o) => o.id === r.carId);
    if (own && Math.hypot(r.vx, r.vz) > 5) posts.fell({ x: r.interpX, z: r.interpZ, y: cityHeightAt(r.interpX, r.interpZ), vx: r.vx, vz: r.vz, rotY: r.interpRotY, width: CATALOG[own.kind].width, length: CATALOG[own.kind].length }, now);
  });
  if (posts.fallen.size) posts.raise(now, (x, z) => {
    const close = (cx: number, cz: number) => Math.hypot(cx - x, cz - z) < 4;
    if (close(fx.carX, fx.carZ) || close(eye.x, eye.z)) return true;
    let near = false;
    remote?.forEach((r) => { near ||= close(r.interpX, r.interpZ); });
    return near || objects.some((o) => CATALOG[o.kind].category === 'car' && close(o.x, o.z));
  });
}

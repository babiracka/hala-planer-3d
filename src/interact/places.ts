import { HALL } from '../types';
import { isCityBuilding } from '../city/cityWorld';
import { isOnSite } from '../city/bounds';
import { localPlayerPose } from '../utils/playerPresence';
import type { Place } from './store';

interface CarLike { id: string; x: number; z: number; rotationY: number }
type Pose = { x: number; z: number; rotY: number };
let livePose: (carId: string) => Pose | null = () => null;
let driven: string | null = null;
export function setPoseSource(fn: (carId: string) => Pose | null, drivingId: string | null): void { livePose = fn; driven = drivingId; }
/** Where we are: the car while driving, as `localPlayerPose` is the camera trailing it then */
export const ourPlace = (): { x: number; z: number } => (driven !== null && livePose(driven)) || localPlayerPose;

/** The side of a car the player stands at, by the door */
export function carSide(car: CarLike, half = 0.6, y?: number): () => Place {
  const out: Place = { x: car.x, z: car.z, y };
  return () => {
    const pose = livePose(car.id);
    const [x, z, rot] = pose ? [pose.x, pose.z, pose.rotY] : [car.x, car.z, car.rotationY];
    const [s, c] = [Math.sin(rot), Math.cos(rot)];
    const side = (localPlayerPose.x - x) * c - (localPlayerPose.z - z) * s < 0 ? -half : half;
    out.x = x + side * c;
    out.z = z - side * s;
    return out;
  };
}

/** A point in front of something, in its own axes */
export function aheadOf(at: { x: number; z: number; rotY: number }, metres: number, y?: number): Place {
  return { x: at.x + Math.sin(at.rotY) * metres, z: at.z + Math.cos(at.rotY) * metres, y };
}

const inHall = (x: number, z: number): boolean => x > 0 && x < HALL.LENGTH && z > 0 && z < HALL.WIDTH;

/** A wall between the player and the place: those of the hall (only the open gate lets one see through) and houses in the city */
export function isWalled(x: number, z: number, gateOpen: boolean): boolean {
  const me = localPlayerPose;
  const mine = inHall(me.x, me.z);
  if (mine !== inHall(x, z)) {
    if (!gateOpen || me.x * x > 0) return true;
    const at = me.z + ((z - me.z) * -me.x) / (x - me.x);
    return at < HALL.GATE_Z_MIN || at > HALL.GATE_Z_MAX;
  }
  if (mine || isOnSite(x, z)) return false;
  const n = Math.ceil(Math.hypot(me.x - x, me.z - z) / 1.5);
  for (let i = 1; i < n; i++) if (isCityBuilding(x + ((me.x - x) * i) / n, z + ((me.z - z) * i) / n)) return true;
  return false;
}

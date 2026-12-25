import { isLevel, isOnSite } from '../city/bounds';
import { bushNear } from '../city/bushes';
import { isDitch } from '../city/cityWorld';
import { isInPoznan, poznanGroundAt } from '../utils/poznanTrack';

export type Trap = 'gravel' | 'ditch' | 'bush';
export const TRAP_TEXT: Record<Trap, string> = {
  gravel: 'Auto zakopane w żwirze!', ditch: 'Auto wpadło do rowu!', bush: 'Auto utknęło w krzakach!',
};

/** What a car that stops here is caught in. The gravel yard and the dirt track by the hall let everybody go */
export function trapAt(x: number, z: number, rotY: number, length: number): Trap | null {
  if (isOnSite(x, z)) return null;
  if (isInPoznan(x, z)) return poznanGroundAt(x, z) === 'gravel' ? 'gravel' : null;
  if (isLevel(x, z)) return null;
  for (const along of [0, 0.4, -0.4]) {
    const px = x + Math.sin(rotY) * length * along;
    const pz = z + Math.cos(rotY) * length * along;
    if (isDitch(px, pz)) return 'ditch';
    if (bushNear(px, pz, 0.8)) return 'bush';
  }
  return null;
}

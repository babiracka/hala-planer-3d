/** Which part of Poland the number of a car is from. Game only: Node does not run this */
import { offerOf } from '../dealer/past';
import { areaAt } from '../discovery/areas';
import { CATALOG, type SceneObject } from '../types';
import { regionalPlate } from './plates';
import { isSmallPlate } from './spots';

export function regionAt(x: number, z: number): string {
  const id = areaAt(x, z)?.id;
  if (!id || id === 'wroclaw/hala') return 'DWR';
  if (id.startsWith('wroclaw/')) return 'DW';
  if (id === 'okolice/oborniki-slaskie' || id === 'okolice/wisznia-mala') return 'DTR';
  if (id === 'okolice/miekinia') return 'DSR';
  return id.startsWith('poznan/') ? 'PO' : 'DWR';
}

/** The one place that knows where the hall is */
export const homeRegion = (): string => regionAt(0, 0);

/**
 * A car as bought. Away from `DWR` it keeps the number of the home region, which its id alone would not tell, so that
 * moving or selling the hall does not change it. Anything else comes back as it is.
 */
export function asBought(thing: SceneObject): SceneObject {
  const region = homeRegion();
  if (region === 'DWR' || CATALOG[thing.kind].category !== 'car') return thing;
  return { ...thing, plate: regionalPlate(region, offerOf(thing.id) || thing.id, isSmallPlate(thing.kind)) };
}

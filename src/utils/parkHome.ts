import { isWreck } from '../barn/wreck';
import { isOnSite } from '../city/bounds';
import { isStolen } from '../economy/theft';
import { cancelRound } from '../rent/rentItems';
import { isKartKind, type SceneObject } from '../types';
import { isPositionInsideHalina } from './halina';
import { kartSiteAt } from './kartTracks';
import { POZNAN_RETURN_SPOTS } from './poznanTravel';
import { bringTrailerHome, resolveTrailer } from './trailer';

/** The karts belong to their tracks, some of them far away */
const atHome = (o: SceneObject): boolean =>
  isOnSite(o.x, o.z) || isPositionInsideHalina(o.x, o.z) || (isKartKind(o.kind) && kartSiteAt(o.x, o.z) !== null);

/** Cars left at Tor Poznań or in the city are back in the yard after a restart. The old hall is a home too */
export function parkAwayCarsAtHome(objects: SceneObject[]): SceneObject[] {
  // A wreck stays where it was dropped, or nobody would tow it home. One on the trailer goes with that
  const loaded = resolveTrailer(objects)?.load;
  const stays = (o: SceneObject): boolean => atHome(o) || (isWreck(o) && o.id !== loaded);
  const taken = objects.filter(stays);
  return objects.map((o) => {
    if (stays(o)) return o;
    const spot =
      POZNAN_RETURN_SPOTS.find((s) => taken.every((t) => Math.hypot(t.x - s.x, t.z - s.z) > 5)) ?? POZNAN_RETURN_SPOTS[0];
    const home = { ...o, x: spot.x, z: spot.z, y: undefined, rotationY: spot.rotY };
    taken.push(home);
    return home;
  });
}

/** The crew is back in its permanent hall after a break: nobody is out there any more, and the rent round is off */
export function tidyAfterBreak(objects: SceneObject[]): SceneObject[] {
  const kept = cancelRound(objects).filter((o) => !isStolen(o.id) || atHome(o));
  return bringTrailerHome(parkAwayCarsAtHome(kept));
}

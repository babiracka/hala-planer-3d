import { GOKART_AREA, isInArea, KRZYWA, POZNAN, SOWIE } from '../city/bounds';
import type { WorldArea } from '../city/bounds';
import type { GpsGoal } from '../gps/navigation';
import { KART_GOALS, krzywaGoal, lead, tripBlock, tripLabel, tripTo, type PhoneContext } from '../phone/modes';
import { zoneGoal } from '../speedzone/MapZones';
import { jumpGoal } from '../stunts/MapJumps';
import { splitId } from './rules';
import { isNormalMode } from '../mode/gameMode';

export interface Way { button: string; blocked: string | null; run: () => void }

const drive = (goal: GpsGoal): Way => ({ button: 'Prowadź', blocked: null, run: () => lead(goal) });
/** To another region first; `there`: what to do once we are in it */
const trip = (area: WorldArea, c: PhoneContext, there: Way): Way =>
  (isInArea(area, c.x, c.z) ? there : { button: tripLabel('Jedź'), blocked: tripBlock(c), run: () => tripTo(area) });

/** What the button of a challenge does; null = this game does not know the place */
export function wayTo(id: string, c: PhoneContext): Way | null {
  const { kind, key } = splitId(id);
  switch (kind) {
    case 'lap': return key === 'krzywa' ? trip(KRZYWA, c, drive(krzywaGoal())) : trip(POZNAN, c, drive({ ...POZNAN.start!, name: POZNAN.name, radius: 12 }));
    case 'kart': {
      const goal = KART_GOALS.find((g) => g.id === key);
      return goal ? (key === 'gokart' && isNormalMode() ? { button: 'Prowadź', blocked: 'Nie prowadzi tam żadna droga', run: () => {} } : key === 'gokart' ? trip(GOKART_AREA, c, drive(goal)) : drive(goal)) : null;
    }
    case 'jump': return drive(jumpGoal(Number(key)));
    case 'zone': return drive(zoneGoal(Number(key)));
    case 'stage': return trip(SOWIE, c, { button: 'Wybierz odcinek', blocked: null, run: c.planRace });
    default: return null;
  }
}

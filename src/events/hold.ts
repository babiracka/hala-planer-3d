import { getChameleon, isInRound } from '../chameleon/round';
import { isRoundOn } from '../rent/rentStore';
import { isInTandem } from '../tandem/tandemStore';

/**
 * The one place where a mode keeps the events away. While anything holds them in the game of the room's leader none is
 * announced, and one that is on is broken off; in anybody else's game the card is just not shown.
 *
 *   const release = holdEvents('Nowy tryb');  // ... release() at the end
 */
const holds = new Set<{ reason: string }>();
export function holdEvents(reason: string): () => void {
  const hold = { reason };
  holds.add(hold);
  return () => { holds.delete(hold); };
}
/** Also for those who only watch: the round has the traffic of the whole room. Its results hold just those who read them */
const isChameleonOn = (): boolean => isInRound() || ['prepare', 'running'].includes(getChameleon().state?.phase ?? '');
/** What holds them now, or null. Everybody's game knows about the rounds of the whole room */
export const heldBy = (): string | null => (isRoundOn() ? 'Do 21:37' : isChameleonOn() ? 'Kameleon' : isInTandem() ? 'Drift w parze' : [...holds][0]?.reason ?? null);

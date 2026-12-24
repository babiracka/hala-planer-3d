import { isRoundOn } from '../rent/rentStore';

/**
 * The one place where a mode keeps the events away. While anything holds them in the game of the room's leader none is
 * announced, and one that is on is broken off; in anybody else's game the card is just not shown.
 *
 *   const release = holdEvents('Kameleon');  // ... release() at the end
 */
const holds = new Set<{ reason: string }>();
export function holdEvents(reason: string): () => void {
  const hold = { reason };
  holds.add(hold);
  return () => { holds.delete(hold); };
}
/** What holds them now, or null. The rent round lies in the shared hall, so everybody's game knows about it */
export const heldBy = (): string | null => (isRoundOn() ? 'Do 21:37' : [...holds][0]?.reason ?? null);

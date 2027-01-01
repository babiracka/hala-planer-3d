import { chosenColor, PLAYER_PALETTE } from '../character/look';
import type { MultiplayerPlayer } from './multiplayer';

export { PLAYER_PALETTE };

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Player colours (avatar jacket and cap, chip in the multiplayer panel). Who chose one in the character editor has it.
 * The others get the same one on every client: hash of the peerId, then the next free palette slot in roster order
 * (roster order is the same on every client, so collisions resolve identically everywhere).
 * `chosen` false: as if nobody had chosen any.
 */
export function assignPlayerColors(players: Pick<MultiplayerPlayer, 'peerId' | 'look'>[], chosen = true): Record<string, string> {
  const taken = new Set<number>();
  const out: Record<string, string> = {};
  for (const p of players) {
    let slot = hashString(p.peerId) % PLAYER_PALETTE.length;
    for (let i = 0; i < PLAYER_PALETTE.length && taken.has(slot); i++) {
      slot = (slot + 1) % PLAYER_PALETTE.length;
    }
    taken.add(slot);
    out[p.peerId] = (chosen && chosenColor(p.look)) || PLAYER_PALETTE[slot];
  }
  return out;
}

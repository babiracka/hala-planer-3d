import type { MultiplayerPlayer } from './multiplayer';

/**
 * Player colours (avatar jacket and cap, chip in the multiplayer panel). The roster carries
 * none, so every client derives the same colour per player: hash of the peerId, then the next
 * free palette slot in roster order (roster order is the same on every client, so collisions
 * resolve identically everywhere).
 */
export const PLAYER_PALETTE = [
  '#e4572e', // vermilion
  '#2e86de', // blue
  '#f4c20d', // yellow
  '#17a589', // teal
  '#8e44ad', // purple
  '#ef6fa8', // pink
  '#6ab04c', // green
  '#ff8f1f', // orange
  '#1b2a6b', // navy
  '#9b5d3a', // brown
  '#3fc1e0', // cyan
  '#8c1c2f', // burgundy
  '#c5d86d', // lime
  '#5d6d7e', // slate
  '#c9a6e8', // lilac
  '#f2e3c6', // cream
] as const;

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function assignPlayerColors(players: Pick<MultiplayerPlayer, 'peerId'>[]): Record<string, string> {
  const taken = new Set<number>();
  const out: Record<string, string> = {};
  for (const p of players) {
    let slot = hashString(p.peerId) % PLAYER_PALETTE.length;
    for (let i = 0; i < PLAYER_PALETTE.length && taken.has(slot); i++) {
      slot = (slot + 1) % PLAYER_PALETTE.length;
    }
    taken.add(slot);
    out[p.peerId] = PLAYER_PALETTE[slot];
  }
  return out;
}

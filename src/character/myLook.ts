import { useMemo, useSyncExternalStore } from 'react';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { assignPlayerColors } from '../utils/playerColors';
import { chosenColor, cleanLook, PLAYER_PALETTE } from './look';

/** Our own character, as the text of look.ts, and whether its editor is open */
const KEY = 'planer_hali_postac_v1';
const read = (): string => { try { return cleanLook(localStorage.getItem(KEY)); } catch { return ''; } };

let mine = read();
let editing = false;
const listeners = new Set<() => void>();
const tell = (): void => listeners.forEach((fn) => fn());
export const subscribeMyLook = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export const getMyLook = (): string => mine;
export const useMyLook = (): string => useSyncExternalStore(subscribeMyLook, getMyLook);

export function setMyLook(next: string): void {
  const look = cleanLook(next);
  if (look === mine) return;
  mine = look;
  try { localStorage.setItem(KEY, look); } catch { /* for this session only */ }
  tell();
}

export const useLookEditing = (): boolean => useSyncExternalStore(subscribeMyLook, () => editing);
export function editLook(open: boolean): void {
  editing = open;
  tell();
}

/** How to draw ourselves: the colour of the top and the rest of the look */
export function useMyFigure(players: MultiplayerPlayer[], localPeerId: string | null): { color: string; look: string } {
  const look = useMyLook();
  return useMemo(() => ({
    look,
    color: chosenColor(look) ?? ((localPeerId && assignPlayerColors(players, false)[localPeerId]) || PLAYER_PALETTE[0]),
  }), [look, players, localPeerId]);
}

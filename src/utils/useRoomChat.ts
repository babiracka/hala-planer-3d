import { MutableRefObject, useCallback, useEffect, useRef } from 'react';
import { addChatMessage, clearChat } from './chat';
import type { ChatSendResult, MultiplayerManager, MultiplayerPlayer, MultiplayerStatus } from './multiplayer';
import { assignPlayerColors, PLAYER_PALETTE } from './playerColors';

/** A reload drops a player for a moment: say "wyszedł" only if the same nick isn't back by then */
const LEAVE_NOTICE_DELAY_MS = 4000;

interface UseRoomChatArgs {
  managerRef: MutableRefObject<MultiplayerManager | null>;
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  roomCode: string | null;
  status: MultiplayerStatus;
}

function notice(nickname: string, text: string): void {
  addChatMessage({ peerId: null, nickname, color: '', text });
}

/**
 * Feeds the chat history: messages from the room and join / leave notices from the roster.
 * Returns the send function. Call it after the effect that creates the MultiplayerManager.
 */
export function useRoomChat({ managerRef, players, localPeerId, roomCode, status }: UseRoomChatArgs) {
  const playersRef = useRef(players);
  playersRef.current = players;
  const knownRef = useRef<Map<string, string> | null>(null);
  const leavingRef = useRef(new Map<string, number>());

  useEffect(() => {
    const manager = managerRef.current;
    if (!manager) return;
    manager.setChatHandler(({ peerId, nickname, text }) => {
      // Colour and nick are kept with the message: the player may leave later
      const color = assignPlayerColors(playersRef.current)[peerId] ?? PLAYER_PALETTE[0];
      addChatMessage({ peerId, nickname, color, text });
    });
    return () => manager.setChatHandler(null);
  }, [managerRef]);

  // Another room (or none): a fresh history
  useEffect(() => {
    const leaving = leavingRef.current;
    return () => {
      leaving.forEach((timer) => window.clearTimeout(timer));
      leaving.clear();
      knownRef.current = null;
      clearChat();
    };
  }, [roomCode]);

  useEffect(() => {
    if (!roomCode || !localPeerId || status !== 'connected') return;
    if (!players.some((p) => p.peerId === localPeerId)) return;
    const next = new Map(players.filter((p) => p.peerId !== localPeerId).map((p) => [p.peerId, p.nickname]));
    const known = knownRef.current;
    knownRef.current = next;
    if (!known) return; // who was here before us is not news
    const leaving = leavingRef.current;
    for (const [peerId, nickname] of known) {
      if (next.has(peerId)) continue;
      window.clearTimeout(leaving.get(nickname));
      leaving.set(
        nickname,
        window.setTimeout(() => {
          leaving.delete(nickname);
          notice(nickname, 'wychodzi z pokoju');
        }, LEAVE_NOTICE_DELAY_MS)
      );
    }
    for (const [peerId, nickname] of next) {
      if (known.has(peerId)) continue;
      const pending = leaving.get(nickname);
      if (pending === undefined) notice(nickname, 'dołącza do pokoju');
      else {
        window.clearTimeout(pending);
        leaving.delete(nickname);
      }
    }
  }, [players, localPeerId, roomCode, status]);

  return useCallback(
    (text: string): ChatSendResult => managerRef.current?.sendChat(text) ?? 'offline',
    [managerRef]
  );
}

import { MutableRefObject, useEffect, useRef, useSyncExternalStore } from 'react';
import type { MultiplayerManager, MultiplayerPlayer, RemoteCarLiveState } from './multiplayer';
import { voiceChat, VoiceUiState } from './voiceChat';

const PTT_KEY = 'KeyV';

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable;
}

interface UseVoiceChatArgs {
  managerRef: MutableRefObject<MultiplayerManager | null>;
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  roomCode: string | null;
  remoteCarStatesRef: MutableRefObject<Map<string, RemoteCarLiveState>>;
  /** Any car, ours included. Must be stable */
  getCarPosition: (carId: string) => { x: number; z: number } | null;
}

/**
 * Proximity voice chat for the multiplayer room: keeps the call mesh in line with the roster,
 * handles push-to-talk (V) and exposes the UI state. Positions come from playerPresence.
 * Call it after the effect that creates the MultiplayerManager.
 */
export function useVoiceChat({
  managerRef,
  players,
  localPeerId,
  roomCode,
  remoteCarStatesRef,
  getCarPosition,
}: UseVoiceChatArgs): VoiceUiState {
  const playersRef = useRef(players);
  playersRef.current = players;
  const state = useSyncExternalStore(voiceChat.subscribe, voiceChat.getState);

  // Wire the manager (incoming calls, relayed poses) once it exists
  useEffect(() => {
    const manager = managerRef.current;
    if (!manager) return;
    voiceChat.setPeerSource(() => managerRef.current?.getPeer() ?? null);
    manager.setCallHandler((call) => voiceChat.handleIncomingCall(call));
    return () => {
      manager.setCallHandler(null);
      voiceChat.syncRoom(null, []);
    };
  }, [managerRef]);

  // Remote drivers: use the car's interpolated position
  useEffect(() => {
    voiceChat.setPositionOverride((peerId) => {
      for (const rc of remoteCarStatesRef.current.values()) {
        if (rc.peerId === peerId) return { x: rc.interpX, z: rc.interpZ };
      }
      // Passengers: where their car is, not where their outside camera hangs
      const ride = playersRef.current.find((p) => p.peerId === peerId)?.ride;
      return ride ? getCarPosition(ride.carId) : null;
    });
  }, [remoteCarStatesRef, getCarPosition]);

  // Mesh follows the roster; leaving the room (no code) tears everything down
  useEffect(() => {
    const inRoom = Boolean(roomCode && localPeerId);
    voiceChat.syncRoom(
      inRoom ? localPeerId : null,
      inRoom ? players.map((p) => p.peerId) : []
    );
  }, [players, localPeerId, roomCode]);

  // Push-to-talk: hold V (ignored while typing in a text field)
  useEffect(() => {
    if (!state.pushToTalk || state.mic !== 'live') return;
    const onDown = (e: KeyboardEvent) => {
      if (e.code !== PTT_KEY || isTypingTarget(e.target)) return;
      voiceChat.setPushToTalkHeld(true);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === PTT_KEY) voiceChat.setPushToTalkHeld(false);
    };
    const release = () => voiceChat.setPushToTalkHeld(false);
    const onVisibility = () => {
      if (document.hidden) release();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      release();
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [state.pushToTalk, state.mic]);

  return state;
}

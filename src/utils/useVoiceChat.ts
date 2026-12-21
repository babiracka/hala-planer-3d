import { MutableRefObject, useEffect, useSyncExternalStore } from 'react';
import type { MultiplayerManager, MultiplayerPlayer, RemoteCarLiveState } from './multiplayer';
import { localListenerPose, voiceChat, VoiceUiState } from './voiceChat';

const POSE_SEND_MS = 200; // 5 Hz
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
}

/**
 * Proximity voice chat for the multiplayer room: keeps the call mesh in line with the roster,
 * sends our position at 5 Hz, handles push-to-talk (V) and exposes the UI state.
 * Call it after the effect that creates the MultiplayerManager.
 */
export function useVoiceChat({
  managerRef,
  players,
  localPeerId,
  roomCode,
  remoteCarStatesRef,
}: UseVoiceChatArgs): VoiceUiState {
  const state = useSyncExternalStore(voiceChat.subscribe, voiceChat.getState);

  // Wire the manager (incoming calls, relayed poses) once it exists
  useEffect(() => {
    const manager = managerRef.current;
    if (!manager) return;
    voiceChat.setPeerSource(() => managerRef.current?.getPeer() ?? null);
    manager.setVoiceHooks({
      onIncomingCall: (call) => voiceChat.handleIncomingCall(call),
      onRemotePlayerPose: (packet) => voiceChat.setRemotePose(packet),
    });
    return () => {
      manager.setVoiceHooks({});
      voiceChat.syncRoom(null, []);
    };
  }, [managerRef]);

  // Remote drivers: use the car's interpolated position
  useEffect(() => {
    voiceChat.setPositionOverride((peerId) => {
      for (const rc of remoteCarStatesRef.current.values()) {
        if (rc.peerId === peerId) return { x: rc.interpX, z: rc.interpZ };
      }
      return null;
    });
  }, [remoteCarStatesRef]);

  // Mesh follows the roster; leaving the room (no code) tears everything down
  useEffect(() => {
    const inRoom = Boolean(roomCode && localPeerId);
    voiceChat.syncRoom(
      inRoom ? localPeerId : null,
      inRoom ? players.map((p) => p.peerId) : []
    );
  }, [players, localPeerId, roomCode]);

  // Our position for everybody else's panners (setInterval keeps going in background tabs)
  useEffect(() => {
    if (!roomCode || !localPeerId) return;
    const timer = window.setInterval(() => {
      const manager = managerRef.current;
      const p = localListenerPose;
      if (!manager || !manager.isInRoom() || !p.valid) return;
      manager.sendPlayerPose({
        x: Math.round(p.x * 100) / 100,
        y: Math.round(p.y * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        rotY: Math.round(Math.atan2(p.fx, p.fz) * 1000) / 1000,
        mode: p.mode,
      });
    }, POSE_SEND_MS);
    return () => window.clearInterval(timer);
  }, [managerRef, roomCode, localPeerId]);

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

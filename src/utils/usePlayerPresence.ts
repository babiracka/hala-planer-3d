import { MutableRefObject, useEffect } from 'react';
import type { MultiplayerManager, MultiplayerPlayer } from './multiplayer';
import {
  clearRemoteKnockdowns,
  sanitizeKnockdown,
  setKnockdownSender,
  startRemoteKnockdown,
} from './playerKnockdown';
import {
  applyRemotePlayerPose,
  buildLocalPose,
  clearRemotePlayerPoses,
  localPlayerPose,
  POSE_SEND_HZ,
  pruneRemotePlayerPoses,
  sanitizePlayerPose,
} from './playerPresence';

interface UsePlayerPresenceArgs {
  managerRef: MutableRefObject<MultiplayerManager | null>;
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  roomCode: string | null;
}

/**
 * Runs player presence for the room: receives `player_pose` into `remotePlayerPosesRef`,
 * sends ours at ~10 Hz while walking/driving, drops players who left.
 * Call it after the effect that creates the MultiplayerManager.
 */
export function usePlayerPresence({ managerRef, players, localPeerId, roomCode }: UsePlayerPresenceArgs): void {
  useEffect(() => {
    const manager = managerRef.current;
    if (!manager) return;
    manager.setPlayerPoseHandler((packet) => {
      const pose = sanitizePlayerPose(packet, packet.peerId);
      if (pose) applyRemotePlayerPose(pose);
    });
    manager.setKnockdownHandler((packet) => {
      const event = sanitizeKnockdown(packet);
      if (event) startRemoteKnockdown(packet.peerId, event);
    });
    setKnockdownSender((event) => {
      if (manager.isInRoom()) manager.sendKnockdown(event);
    });
    return () => {
      manager.setPlayerPoseHandler(null);
      manager.setKnockdownHandler(null);
      setKnockdownSender(null);
      clearRemoteKnockdowns();
      clearRemotePlayerPoses();
    };
  }, [managerRef]);

  useEffect(() => {
    if (!roomCode || !localPeerId) {
      clearRemotePlayerPoses();
      clearRemoteKnockdowns();
      return;
    }
    pruneRemotePlayerPoses(players.filter((p) => p.peerId !== localPeerId).map((p) => p.peerId));
  }, [players, localPeerId, roomCode]);

  // setInterval (not rAF): keeps going in background tabs
  useEffect(() => {
    if (!roomCode || !localPeerId) return;
    let sentPlan = false;
    const timer = window.setInterval(() => {
      const manager = managerRef.current;
      if (!manager || !manager.isInRoom()) return;
      const inPlanner = localPlayerPose.mode === 'plan';
      // In the planner: one packet saying so, then quiet until we're back in the world
      if (inPlanner && sentPlan) return;
      const pose = buildLocalPose(localPeerId);
      if (!pose) return;
      manager.sendPlayerPose(pose);
      sentPlan = inPlanner;
    }, Math.round(1000 / POSE_SEND_HZ));
    return () => window.clearInterval(timer);
  }, [managerRef, roomCode, localPeerId]);
}

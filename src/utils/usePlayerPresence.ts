import { MutableRefObject, useEffect, useRef } from 'react';
import { onRescueMessage, setRescueLink } from '../qte/carRescue';
import { onTheftMessage, setTheftLink, setTheftPlayers } from '../qte/catTheft';
import { onMovingMessage, setMovingLink, setMovingPlayers } from '../moving/moving';
import { onExamMessage, setExamLink, setExamPlayers } from '../licence/exam';
import { onAssemblyMessage, setAssemblyLink } from '../assembly/net';
import { onBarnMessage, setBarnLink } from '../barn/net';
import { onRopeMessage, setRopeLink } from '../breakdown/rope';
import { onMeetMessage, setMeetLink } from '../meet/meet';
import { onEventMessage, setEventLink } from '../events/events';
import type { MultiplayerManager, MultiplayerPlayer } from './multiplayer';
import { SEND_HZ } from './netTiers';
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
 * sends ours while walking or sitting in a car (SEND_HZ), drops players who left.
 * Call it after the effect that creates the MultiplayerManager.
 */
export function usePlayerPresence({ managerRef, players, localPeerId, roomCode }: UsePlayerPresenceArgs): void {
  const playersRef = useRef(players);
  playersRef.current = players;
  useEffect(() => { setTheftPlayers(players); setMovingPlayers(players); setExamPlayers(players); }, [players]);

  useEffect(() => {
    const manager = managerRef.current;
    if (!manager) return;
    manager.setPlayerPoseHandler((packet, timing) => {
      const pose = sanitizePlayerPose(packet, packet.peerId);
      if (pose) applyRemotePlayerPose(pose, timing);
    });
    manager.setKnockdownHandler((packet) => {
      const event = sanitizeKnockdown(packet);
      if (event) startRemoteKnockdown(packet.peerId, event);
    });
    // Several games, one message: each knows its own `op`s
    manager.setRescueHandler((peerId, data) => {
      onRescueMessage(peerId, data);
      onTheftMessage(peerId, data);
      onMovingMessage(peerId, data);
      onExamMessage(peerId, data);
      onMeetMessage(peerId, data);
      onBarnMessage(peerId, data);
      onAssemblyMessage(peerId, data);
      onEventMessage(peerId, data);
      onRopeMessage(peerId, data);
    });
    setKnockdownSender((event) => {
      if (manager.isInRoom()) manager.sendKnockdown(event);
    });
    return () => {
      manager.setPlayerPoseHandler(null);
      manager.setKnockdownHandler(null);
      manager.setRescueHandler(null);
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

  useEffect(() => {
    if (!roomCode || !localPeerId) return;
    const send = (data: unknown) => managerRef.current?.sendRescue(data);
    setRescueLink(localPeerId, send);
    setTheftLink(localPeerId, send);
    setMovingLink(localPeerId, send);
    setExamLink(localPeerId, send);
    setMeetLink(send);
    setBarnLink(send);
    setAssemblyLink(send);
    setEventLink(send);
    setRopeLink(localPeerId, send);
    return () => {
      setRescueLink(null, null);
      setTheftLink(null, null);
      setMovingLink(null, null);
      setExamLink(null, null);
      setMeetLink(null);
      setBarnLink(null);
      setAssemblyLink(null);
      setEventLink(null);
      setRopeLink(null, null);
    };
  }, [managerRef, roomCode, localPeerId]);

  // setInterval (not rAF): keeps going in background tabs
  useEffect(() => {
    if (!roomCode || !localPeerId) return;
    let sentMode: string | null = null;
    let planLeft = 0;
    let dueAt = 0;
    const period = 1000 / SEND_HZ.walk;
    const timer = window.setInterval(() => {
      const manager = managerRef.current;
      if (!manager || !manager.isInRoom()) return;
      const { mode } = localPlayerPose;
      const now = performance.now();
      const changed = mode !== sentMode;
      if (!changed && now < dueAt - period / 2) return;
      // In the planner: say so (three times, a packet can get lost), then quiet until we're back in the world
      if (mode === 'plan') {
        if (changed) planLeft = 3;
        if (planLeft-- <= 0) return;
      }
      const pose = buildLocalPose(localPeerId);
      if (!pose) return;
      const riding = playersRef.current.some((p) => p.peerId === localPeerId && p.ride);
      dueAt = now + 1000 / (mode === 'drive' ? (riding ? SEND_HZ.passenger : SEND_HZ.driver) : SEND_HZ.walk);
      sentMode = mode;
      manager.sendPlayerPose(pose);
    }, Math.round(period));
    return () => window.clearInterval(timer);
  }, [managerRef, roomCode, localPeerId]);
}

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CATALOG, SceneObject } from '../types';
import { getChatMessages, subscribeChat } from '../utils/chat';
import { getGroundY } from '../utils/geometry';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { POSE_STALE_MS, remotePlayerPosesRef } from '../utils/playerPresence';

const BUBBLE_MS = 6000;
const MAX_DISTANCE = 28;
/** Closer than this the bubble shrinks with the distance, or it would fill a phone screen */
const FULL_SIZE_DISTANCE = 6;
const MIN_SCALE = 0.35;
const LINE_CHARS = 28;
const MAX_LINES = 3;
const LINE_HEIGHT_PX = 32;
const PAD_PX = 16;
/** World height of one text line (m) */
const LINE_HEIGHT_M = 0.22;
const FONT = '600 24px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
const ignoreRaycast = () => null;

interface ChatBubblesProps {
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  drivingCarId: string | null;
  objects: SceneObject[];
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

/** The latest line of each player, above their head or their car */
export const ChatBubbles: React.FC<ChatBubblesProps> = ({
  players,
  localPeerId,
  drivingCarId,
  objects,
  carGroupRefs,
}) => {
  const messages = useSyncExternalStore(subscribeChat, getChatMessages);
  const [, setTick] = useState(0);
  const now = Date.now();
  const latest = new Map<string, (typeof messages)[number]>();
  for (const m of messages) {
    if (m.peerId && now - m.at < BUBBLE_MS) latest.set(m.peerId, m);
  }
  const nextExpiry = latest.size ? Math.min(...Array.from(latest.values(), (m) => m.at + BUBBLE_MS)) : 0;

  useEffect(() => {
    if (!nextExpiry) return;
    const timer = window.setTimeout(() => setTick((t) => t + 1), Math.max(0, nextExpiry - Date.now()) + 20);
    return () => window.clearTimeout(timer);
  }, [nextExpiry]);

  return (
    <>
      {players.map((p) => {
        const message = latest.get(p.peerId);
        // Our own car while we sit in it: the bubble would only block our view
        const carId = p.carId ?? p.ride?.carId;
        if (!message || (p.peerId === localPeerId && (!p.carId || p.carId === drivingCarId))) return null;
        const car = carId ? objects.find((o) => o.id === carId) : undefined;
        return (
          <Bubble
            key={message.id}
            peerId={p.peerId}
            text={message.text}
            carGroup={car ? () => carGroupRefs.current[car.id] : null}
            carHeight={car ? CATALOG[car.kind].height : 0}
            seat={p.ride?.seat ?? 0}
          />
        );
      })}
    </>
  );
};

function wrapLines(text: string): string[] {
  const lines: string[] = [];
  let rest = Array.from(text);
  while (rest.length && lines.length < MAX_LINES) {
    let cut = rest.length;
    if (cut > LINE_CHARS) {
      const space = rest.lastIndexOf(' ', LINE_CHARS);
      cut = space > LINE_CHARS / 2 ? space : LINE_CHARS;
    }
    lines.push(rest.slice(0, cut).join('').trim());
    rest = rest.slice(cut);
    while (rest[0] === ' ') rest.shift();
  }
  if (rest.length) lines[MAX_LINES - 1] += '…';
  return lines;
}

/** Own texture per bubble, disposed with it (SpriteLabel's cache would keep every message) */
function createBubble(text: string) {
  const lines = wrapLines(text);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = FONT;
  canvas.width = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + PAD_PX * 2;
  canvas.height = lines.length * LINE_HEIGHT_PX + PAD_PX;
  ctx.fillStyle = 'rgba(248, 250, 252, 0.95)';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 16);
  ctx.fill();
  ctx.font = FONT; // resizing the canvas reset it
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  lines.forEach((line, i) => ctx.fillText(line, canvas.width / 2, PAD_PX / 2 + (i + 0.5) * LINE_HEIGHT_PX + 1));

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const height = (canvas.height / LINE_HEIGHT_PX) * LINE_HEIGHT_M;
  return { texture, height, width: (height * canvas.width) / canvas.height };
}

const Bubble: React.FC<{
  peerId: string;
  text: string;
  carGroup: (() => THREE.Group | null) | null;
  carHeight: number;
  /** 0 = the driver; passengers' bubbles go one above another */
  seat: number;
}> = ({ peerId, text, carGroup, carHeight, seat }) => {
  const sprite = useRef<THREE.Sprite>(null);
  const badge = useMemo(() => createBubble(text), [text]);
  useEffect(() => () => badge.texture.dispose(), [badge]);

  useFrame(({ camera }) => {
    const s = sprite.current;
    if (!s) return;
    const group = carGroup?.();
    const pose = remotePlayerPosesRef.current.get(peerId);
    if (group) {
      group.getWorldPosition(s.position);
      s.position.y += carHeight + 1.15 + seat * 0.42; // above the driver's nick badge
    } else if (!carGroup && pose && pose.mode === 'walk' && performance.now() - pose.lastUpdateMs < POSE_STALE_MS) {
      s.position.set(pose.x, getGroundY(pose.x, pose.z, pose.y - 1) + 2.38, pose.z);
    } else {
      s.visible = false;
      return;
    }
    // The planner looks from far above: show it there at any distance, full size
    const flat = (camera as THREE.OrthographicCamera).isOrthographicCamera;
    const distance = camera.position.distanceTo(s.position);
    const k = flat ? 1 : Math.min(1, Math.max(MIN_SCALE, distance / FULL_SIZE_DISTANCE));
    s.scale.set(badge.width * k, badge.height * k, 1);
    s.visible = flat || distance < MAX_DISTANCE;
  });

  return (
    // center y = 0: the bubble grows upwards from its anchor, however many lines it has
    <sprite
      ref={sprite}
      visible={false}
      center-x={0.5}
      center-y={0}
      renderOrder={21}
      raycast={ignoreRaycast}
    >
      <spriteMaterial map={badge.texture} transparent depthTest={false} depthWrite={false} toneMapped={false} />
    </sprite>
  );
};

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FurnitureModel } from '../components/objects/FurnitureModel';
import { CATALOG, type SceneObject } from '../types';
import { getGroundY } from '../utils/geometry';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { localPlayerPose, remotePlayerPosesRef } from '../utils/playerPresence';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { rig, trailerType, trailerPoint } from '../utils/trailer';
import { MOVABLES, type Place } from './cargo';
import { getJob, getPlaces, peerInSlot, setMe, stepRide, useMoving, type Item } from './moving';

/** The furniture: on the trailer, falling off it, on the road and with whoever carries it */

const deckY = (z: number): number => {
  const DECK_PROFILE = trailerType().profile;
  const i = Math.max(1, DECK_PROFILE.findIndex(([at]) => at >= z));
  const [[z0, y0], [z1, y1]] = [DECK_PROFILE[i - 1], DECK_PROFILE[i]];
  return z > z1 ? y1 : y0 + ((y1 - y0) * (z - z0)) / (z1 - z0);
};
/** Stands on the deck, which slopes down behind the axles */
function stand({ z, l }: Place): { y: number; pitch: number } {
  const [front, back] = [deckY(z + l / 2), deckY(z - l / 2)];
  return { y: (front + back) / 2, pitch: Math.atan2(back - front, l) };
}

const STRAP = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.7 });
const BOX = new THREE.BoxGeometry(1, 1, 1);
const Strap: React.FC<{ at: Place }> = ({ at: { w, h } }) => (
  <>
    <mesh geometry={BOX} material={STRAP} position={[0, h + 0.015, 0]} scale={[w + 0.06, 0.02, 0.07]} />
    {[-1, 1].map((s) => (
      <mesh key={s} geometry={BOX} material={STRAP} position={[s * (w / 2 + 0.02), h / 2, 0]} scale={[0.02, h + 0.03, 0.07]} />
    ))}
  </>
);

/** Child of the trailer's own group, so that nothing lags behind it */
export const DeckCargo: React.FC = () => {
  useMoving();
  const refs = useRef<Array<THREE.Group | null>>([]);
  const items = getJob()?.items;
  const places = getPlaces();
  useFrame(({ clock }) => {
    const job = getJob();
    if (!job) return;
    const rolling = Math.min(1, Math.hypot(rig.vx, rig.vz) / 4);
    job.items.forEach((it, i) => {
      const g = refs.current[i];
      if (!g) return;
      // The looser, the more it rocks
      const rock = it.loose ** 1.5 * rolling * 0.13;
      const t = clock.elapsedTime * (7 + (i % 3)) + i;
      g.rotation.z = Math.sin(t) * rock;
      g.position.x = getPlaces()[i].x + Math.sin(t * 0.7) * rock * 0.4;
    });
  });
  if (!items) return null;
  return (
    <>
      {items.map((it, i) => {
        const at = places[i];
        if (it.where !== 'deck' || !at) return null;
        const { y, pitch } = stand(at);
        return (
          <group key={i} ref={(g) => { refs.current[i] = g; }} position={[at.x, y, at.z]} rotation={[pitch, 0, 0]}>
            <group rotation={[0, at.turned ? Math.PI / 2 : 0, 0]}><FurnitureModel kind={MOVABLES[it.kind].kind} selected={false} /></group>
            {it.strapped && <Strap at={at} />}
          </group>
        );
      })}
    </>
  );
};

const FALL_S = 0.75;
const HEAD = 1.7;
const ARROW = new THREE.MeshBasicMaterial({ color: '#fb923c', toneMapped: false });
const CONE = new THREE.ConeGeometry(0.32, 0.8, 4).rotateX(Math.PI);

interface Props {
  objects: SceneObject[];
  drivingCarId: string | null;
  riding: boolean;
  walking: boolean;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  players: readonly MultiplayerPlayer[];
}

/** Everything that is not on the trailer, and the driver's part of the game. Mounted after the trailer: its frame comes later */
export const MovingWorld: React.FC<Props> = ({ objects, drivingCarId, riding, walking, carGroupRefs, players }) => {
  useMoving();
  const refs = useRef<Array<THREE.Group | null>>([]);
  const arrows = useRef<Array<THREE.Group | null>>([]);
  /** Where things were in the last frame, and those falling right now */
  const was = useRef<{ id: string; where: string[] }>({ id: '', where: [] });
  const falls = useMemo(() => new Map<number, { x: number; y: number; z: number; yaw: number; at: number }>(), []);
  useEffect(() => () => setMe({ x: 0, y: 0, z: 0, speed: 0, driving: false, riding: false, towing: false, valid: false }), []);

  useFrame(({ clock }, delta) => {
    const car = drivingCarId ? carGroupRefs.current[drivingCarId] : null;
    const pose = localPlayerPose;
    const towing = drivingCarId !== null && rig.exists && rig.hitch === drivingCarId;
    const [x, z] = car ? [car.position.x, car.position.z] : [pose.x, pose.z];
    setMe({
      x, z, y: car ? car.position.y : pose.y - HEAD, speed: pose.speed, driving: car !== null, riding, towing,
      valid: walking && pose.valid,
    });
    stepRide(delta);

    const job = getJob();
    if (!job) { was.current.id = ''; falls.clear(); return; }
    const now = performance.now();
    const same = was.current.id === job.id;
    /** How many each player has on them so far */
    const stack = new Map<number, number>();
    job.items.forEach((it, i) => {
      if (same && it.where === 'road' && was.current.where[i] === 'deck') {
        const at = getPlaces()[i];
        falls.set(i, { ...trailerPoint(at.x, at.z), y: rig.y + stand(at).y, yaw: rig.yaw + (at.turned ? Math.PI / 2 : 0), at: now });
      }
      const g = refs.current[i];
      if (!g) return;
      if (it.where === 'road') lie(g, it, falls, i, now);
      else if (it.where === 'carried') {
        carry(g, it, stack);
        falls.delete(i);
      }
      const arrow = arrows.current[i];
      if (arrow) {
        arrow.position.set(it.x, it.y + 2.6 + Math.sin(clock.elapsedTime * 3) * 0.2, it.z);
        arrow.rotation.y = clock.elapsedTime * 2;
        // Still found from down the street
        arrow.scale.setScalar(Math.max(1, Math.min(6, Math.hypot(it.x - pose.x, it.z - pose.z) / 30)));
      }
    });
    was.current = { id: job.id, where: job.items.map((it) => it.where) };
  });

  /** In front of somebody on foot, on the roof of somebody's car */
  const carry = (g: THREE.Group, it: Item, stack: Map<number, number>): void => {
    const peer = peerInSlot(it.by);
    const pose = peer ? remotePlayerPosesRef.current.get(peer) : undefined;
    const p = players.find((other) => other.peerId === peer);
    const carId = pose ? p?.carId ?? p?.ride?.carId : drivingCarId ?? p?.ride?.carId;
    const below = stack.get(it.by) ?? 0;
    const { height } = CATALOG[MOVABLES[it.kind].kind];
    stack.set(it.by, below + height);
    const car = carId ? carGroupRefs.current[carId] : null;
    const own = objects.find((o) => o.id === carId);
    g.visible = true;
    if (car && own) {
      g.position.set(0, CATALOG[own.kind].height + below, -0.2).applyEuler(car.rotation).add(car.position);
      g.rotation.copy(car.rotation);
      return;
    }
    const me = localPlayerPose;
    const l = Math.hypot(me.fx, me.fz) || 1;
    const [x, y, z, fx, fz] = pose
      ? [pose.x, pose.y - HEAD, pose.z, -Math.sin(pose.rotY), -Math.cos(pose.rotY)] : [me.x, me.y - HEAD, me.z, me.fx / l, me.fz / l];
    const { length, width } = CATALOG[MOVABLES[it.kind].kind];
    const ahead = 0.55 + Math.max(length, width) / 2;
    g.position.set(x + fx * ahead, y + 0.3 + below, z + fz * ahead);
    g.rotation.set(0, Math.atan2(fx, fz), 0, 'YXZ');
  };

  const items = getJob()?.items ?? [];
  return (
    <>
      {items.map((it, i) => it.where !== 'deck' && (
        <React.Fragment key={i}>
          <group ref={(g) => { refs.current[i] = g; }}><FurnitureModel kind={MOVABLES[it.kind].kind} selected={false} /></group>
          {it.where === 'road' && <group ref={(g) => { arrows.current[i] = g; }}><mesh geometry={CONE} material={ARROW} /></group>}
        </React.Fragment>
      ))}
    </>
  );
};

const tip = new THREE.Vector3();
/** Tall things end up on their backs, low ones on their feet. On the way down they turn over once */
function lie(g: THREE.Group, it: Item, falls: Map<number, { x: number; y: number; z: number; yaw: number; at: number }>, i: number, now: number): void {
  const { width, length, height } = CATALOG[MOVABLES[it.kind].kind];
  const tall = height > Math.min(width, length) * 1.15;
  const roll = tall ? -Math.PI / 2 : 0;
  const fall = falls.get(i);
  const u = fall ? Math.min(1, (now - fall.at) / 1000 / FALL_S) : 1;
  g.rotation.set(roll + (1 - u) * (tall ? Math.PI / 2 : Math.PI * 2), it.yaw, tall ? 0 : 0.06, 'YXZ');
  // Lying on its back: its middle over the point, its depth above the ground
  tip.set(0, tall ? -height / 2 : 0, 0).applyEuler(g.rotation);
  const up = tall ? length / 2 : 0.03;
  const [x, y, z] = [it.x + tip.x * u, it.y + up * u, it.z + tip.z * u];
  if (fall && u < 1) {
    const from = fall;
    g.position.set(from.x + (x - from.x) * u, from.y + (y - from.y) * u + Math.sin(u * Math.PI) * 0.9, from.z + (z - from.z) * u);
    requestShadowMapUpdate(1);
  } else {
    // Its tile may have come since
    g.position.set(x, Math.max(y, getGroundY(it.x, it.z, it.y) + up), z);
    if (fall) { falls.delete(i); requestShadowMapUpdate(2); }
  }
}

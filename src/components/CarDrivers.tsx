import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { assignPlayerColors, PLAYER_PALETTE } from '../utils/playerColors';
import { POSE_STALE_MS, remotePlayerPosesRef } from '../utils/playerPresence';
import { getSprungBody } from '../utils/sprungBody';
import { getWheelRig } from '../utils/wheelRig';
import { PlayerAvatar, type AvatarRig } from './objects/PlayerAvatar';
import { bakeFigure, isFigureBaked, SeatedDriver, TEMPLATE_COLOR } from './objects/seatedDriver';

/** Further than this a driver is a few pixels behind tinted glass (m) */
const MAX_DISTANCE = 70;
/** The camera is inside the driver's head: first-person view (m) */
const OWN_HEAD_RADIUS = 0.9;

const _p = new THREE.Vector3();

interface Seat {
  carId: string;
  kind: ObjectKind;
  color: string;
  /** null = the local player */
  peerId: string | null;
}

interface CarDriversProps {
  objects: SceneObject[];
  drivingCarId: string | null;
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

/**
 * A driver in every driven car: ours from `drivingCarId`, the others' from the room's roster (the same
 * source as the nick above the car). Read-only: takes the car's pose, steering and roll from the scene,
 * so nothing extra goes over the network. Dev: `?driverBots=1` puts somebody in every car.
 */
export const CarDrivers: React.FC<CarDriversProps> = ({ objects, drivingCarId, players, localPeerId, carGroupRefs }) => {
  const template = useRef<AvatarRig>(null);
  const [baked, setBaked] = useState(isFigureBaked);
  useLayoutEffect(() => {
    if (baked || !template.current) return;
    bakeFigure(template.current);
    setBaked(true);
  }, [baked]);

  const seats = useMemo(() => {
    const colors = assignPlayerColors(players);
    const out: Seat[] = [];
    const add = (carId: string, peerId: string | null, color: string) => {
      const kind = objects.find((o) => o.id === carId)?.kind;
      if (kind && !out.some((s) => s.carId === carId)) out.push({ carId, kind, color, peerId });
    };
    if (drivingCarId) add(drivingCarId, null, (localPeerId && colors[localPeerId]) || PLAYER_PALETTE[0]);
    for (const p of players) {
      if (p.carId && p.peerId !== localPeerId) add(p.carId, p.peerId, colors[p.peerId]);
    }
    if (DRIVER_BOTS) {
      objects.filter((o) => CATALOG[o.kind].category === 'car')
        .forEach((o, i) => add(o.id, BOT, PLAYER_PALETTE[i % PLAYER_PALETTE.length]));
    }
    return out;
  }, [objects, drivingCarId, players, localPeerId]);

  if (!baked) return <PlayerAvatar ref={template} color={TEMPLATE_COLOR} hidden />;
  return (
    <>
      {/* Mounted on entering a car, i.e. after whatever moves it: this frame's pose, not the last one's */}
      {seats.map((s) => (
        <CarDriver key={`${s.carId}|${s.kind}|${s.peerId}|${s.color}`} {...s} carGroupRefs={carGroupRefs} />
      ))}
    </>
  );
};

const CarDriver: React.FC<Seat & Pick<CarDriversProps, 'carGroupRefs'>> = ({ carId, kind, color, peerId, carGroupRefs }) => {
  const driver = useMemo(() => new SeatedDriver(kind, color), [kind, color]);

  useFrame(({ camera }) => {
    const { root } = driver;
    root.visible = false;
    // Gone silent (crashed tab, lost link) but still in the roster
    if (peerId && peerId !== BOT) {
      const pose = remotePlayerPosesRef.current.get(peerId);
      if (!pose || performance.now() - pose.lastUpdateMs > POSE_STALE_MS) return;
    }
    const car = carGroupRefs.current[carId];
    const body = car && car.visible ? getSprungBody(car) : null;
    if (!car || !body) return;
    body.updateWorldMatrix(true, false);
    const distance = _p.copy(driver.eye).applyMatrix4(body.matrixWorld).distanceTo(camera.position);
    if (distance > MAX_DISTANCE || (!peerId && distance < OWN_HEAD_RADIUS)) return;
    root.visible = true;
    // Next to the car, not inside it: the cockpit view and the damage rig own the body's meshes
    root.matrix.copy(body.matrixWorld);
    root.matrixWorldNeedsUpdate = true;
    // The body rolls out of the bend and its driver a little further
    const lean = Math.max(-0.14, Math.min(0.14, body.rotation.z * 2.5));
    driver.pose(getWheelRig(car)?.wheels.find(isFront)?.steer ?? 0, lean);
  });

  return <primitive object={driver.root} />;
};

const isFront = (w: { axle: string }) => w.axle === 'front';

const BOT = 'driver-bot';
const DRIVER_BOTS =
  import.meta.env.DEV && new URLSearchParams(window.location.search).get('driverBots') === '1';

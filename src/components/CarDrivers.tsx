import React, { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import { passengerSeatCount } from '../utils/carSeats';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { assignPlayerColors, PLAYER_PALETTE } from '../utils/playerColors';
import { POSE_STALE_MS, remotePlayerPosesRef } from '../utils/playerPresence';
import { isAiRiding, subscribeExam } from '../licence/exam';
import { isArrested, isDriverOut } from '../police/arrest';
import { getSprungBody } from '../utils/sprungBody';
import { getWheelRig } from '../utils/wheelRig';
import { PlayerAvatar, type AvatarRig } from './objects/PlayerAvatar';
import { bakeFigure, isFigureBaked, SeatedDriver, TEMPLATE_COLOR } from './objects/seatedDriver';

/** Further than this a figure is a few pixels behind tinted glass (m) */
const MAX_DISTANCE = 70;
/** Our own head around the camera: first-person view (m) */
const OWN_HEAD_RADIUS = 0.9;

const _p = new THREE.Vector3();
const _tilt = new THREE.Euler();

interface Seat {
  carId: string;
  kind: ObjectKind;
  color: string;
  /** 0 = at the wheel, 1 = next to the driver, 2+ = the rear bench */
  seat: number;
  /** null = the local player */
  peerId: string | null;
}

interface CarDriversProps {
  objects: SceneObject[];
  drivingCarId: string | null;
  /** Looking out of our own eyes, if we sit in a car */
  firstPerson: boolean;
  players: MultiplayerPlayer[];
  localPeerId: string | null;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

/**
 * Everybody who sits in a car: us at the wheel from `drivingCarId`, the other drivers and all passengers
 * from the room's roster (the same source as the nick above the car). Read-only: takes the car's pose, steering and roll from the scene,
 * so nothing extra goes over the network. Dev: `?driverBots=1` puts somebody in every car, `=2` in every seat.
 */
export const CarDrivers: React.FC<CarDriversProps> = ({
  objects, drivingCarId, firstPerson, players, localPeerId, carGroupRefs,
}) => {
  const template = useRef<AvatarRig>(null);
  const [baked, setBaked] = useState(isFigureBaked);
  useLayoutEffect(() => {
    if (baked || !template.current) return;
    bakeFigure(template.current);
    setBaked(true);
  }, [baked]);

  const aiRiding = useSyncExternalStore(subscribeExam, isAiRiding);
  const seats = useMemo(() => {
    const colors = assignPlayerColors(players);
    const out: Seat[] = [];
    const add = (carId: string, peerId: string | null, color: string, seat = 0) => {
      const kind = objects.find((o) => o.id === carId)?.kind;
      if (!kind || seat > passengerSeatCount(kind)) return;
      if (!out.some((s) => s.carId === carId && s.seat === seat)) out.push({ carId, kind, color, seat, peerId });
    };
    if (drivingCarId) add(drivingCarId, null, (localPeerId && colors[localPeerId]) || PLAYER_PALETTE[0]);
    for (const p of players) {
      const local = p.peerId === localPeerId;
      if (p.carId && !local) add(p.carId, p.peerId, colors[p.peerId]);
      else if (p.ride && !(local && drivingCarId)) add(p.ride.carId, local ? null : p.peerId, colors[p.peerId], p.ride.seat);
    }
    // After the players: a friend's place is theirs
    if (aiRiding && drivingCarId) add(drivingCarId, BOT, AI_COLOR, 1);
    if (DRIVER_BOTS) {
      objects.filter((o) => CATALOG[o.kind].category === 'car')
        .forEach((o, i) => {
          const seats = DRIVER_BOTS === '2' ? passengerSeatCount(o.kind) : 0;
          for (let s = 0; s <= seats; s++) add(o.id, BOT, PLAYER_PALETTE[(i + s) % PLAYER_PALETTE.length], s);
        });
    }
    return out;
  }, [objects, drivingCarId, players, localPeerId, aiRiding]);

  if (!baked) return <PlayerAvatar ref={template} color={TEMPLATE_COLOR} hidden />;
  return (
    <>
      {/* Mounted on entering a car, i.e. after whatever moves it: this frame's pose, not the last one's */}
      {seats.map((s) => (
        <CarDriver
          key={`${s.carId}|${s.seat}|${s.kind}|${s.peerId}|${s.color}`}
          {...s}
          firstPerson={firstPerson}
          carGroupRefs={carGroupRefs}
        />
      ))}
    </>
  );
};

const CarDriver: React.FC<Seat & Pick<CarDriversProps, 'firstPerson' | 'carGroupRefs'>> = ({
  carId, kind, color, seat, peerId, firstPerson, carGroupRefs,
}) => {
  const driver = useMemo(() => new SeatedDriver(kind, color, seat), [kind, color, seat]);

  useFrame(({ camera }) => {
    const { root } = driver;
    root.visible = false;
    // Gone silent (crashed tab, lost link) but still in the roster
    const pose = peerId && peerId !== BOT ? remotePlayerPosesRef.current.get(peerId) : null;
    if (peerId && peerId !== BOT) {
      if (!pose || performance.now() - pose.lastUpdateMs > POSE_STALE_MS) return;
    }
    const car = carGroupRefs.current[carId];
    const body = car && car.visible ? getSprungBody(car) : null;
    if (!car || !body) return;
    body.updateWorldMatrix(true, false);
    const distance = _p.copy(driver.eye).applyMatrix4(body.matrixWorld).distanceTo(camera.position);
    if (distance > MAX_DISTANCE || (!peerId && ((firstPerson && !isArrested()) || isDriverOut() || distance < OWN_HEAD_RADIUS))) return;
    root.visible = true;
    // Next to the car, not inside it: the cockpit view and the damage rig own the body's meshes
    root.matrix.copy(body.matrixWorld);
    root.matrixWorldNeedsUpdate = true;
    // The body rolls out of the bend and its driver a little further
    const lean = Math.max(-0.14, Math.min(0.14, body.rotation.z * 2.5));
    // A passenger looks around: their pose carries the camera's heading (0 = -Z, the car's nose is +Z)
    let look = 0;
    if (seat && pose) {
      _tilt.setFromRotationMatrix(body.matrixWorld, 'YXZ');
      const turn = pose.rotY + Math.PI - _tilt.y;
      look = Math.max(-1.2, Math.min(1.2, Math.atan2(Math.sin(turn), Math.cos(turn))));
    }
    driver.pose(getWheelRig(car)?.wheels.find(isFront)?.steer ?? 0, lean, look);
  });

  return <primitive object={driver.root} />;
};

const isFront = (w: { axle: string }) => w.axle === 'front';

/** Nobody's: just sits there */
const BOT = 'driver-bot';
/** The examiner's grey suit */
const AI_COLOR = '#6b7280';
const DRIVER_BOTS =
  import.meta.env.DEV ? new URLSearchParams(window.location.search).get('driverBots') : null;

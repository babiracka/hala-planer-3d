import React, { useEffect, useRef, useState } from 'react';
import { CATALOG, type CameraMode, type SceneObject } from '../types';
import type { DrivingCameraView } from '../utils/driftPhysics';
import { isCityReady } from '../city/cityWorld';
import { showCityNotice } from '../city/cityNotice';
import { POZNAN_RETURN_SPOTS } from '../utils/poznanTravel';
import { acquireUiModal } from '../utils/uiModal';
import { isAwayInRound } from '../chameleon/round';
import { clearTeleport, getTeleport, requestTeleport } from './teleport';
import { clearPlace, hasPlaceSource, isLookPending, readPlace, savePlace, setLook, type ResumePlace } from './resume';

const SAVE_MS = 3000;
const TICK_MS = 120;
/** A room that takes longer to answer does not keep the screen dark: the player stands there and gets in later */
const ROOM_WAIT_MS = 6000;
const GIVE_UP_MS = 60_000;
const SEAT_WAIT_MS = 4000;
const GROUND_WAIT_MS = 8000;
/** Further than this from where we left it, somebody else has driven our car away (m) */
const MOVED_M = 15;
/** Whoever has walked that far no longer waits for the car (m) */
const WALKED_M = 3;
const YARD = POZNAN_RETURN_SPOTS[0];

const isCar = (o: SceneObject) => CATALOG[o.kind].category === 'car';

interface Options {
  /** Where the player was before the refresh; null = an ordinary start */
  place: ResumePlace | null;
  cameraMode: CameraMode;
  view: DrivingCameraView;
  /** The car we are in, at the wheel or not */
  seatedCarId: string | null;
  /** `wait`: the room we were in is being rejoined, its hall is not known yet */
  room: () => 'solo' | 'wait' | 'in';
  objects: () => SceneObject[];
  /** The same with every driven car where it is right now */
  liveObjects: () => SceneObject[];
  enterCar: (carId: string) => boolean;
  claimSeat: (carId: string) => void;
  /** The ground there does not load: nor can anybody fetch the cars from there */
  onUnreachable: () => void;
}

/**
 * Remembers where the player is and brings them back after a refresh: onto their feet first (the teleport loads the
 * ground), then into the car the way anybody gets in. `dark`: the screen is to stay dark. `saveNow`: before a lost room puts us
 * out of the car.
 */
export function useResume(options: Options): { dark: boolean; saveNow: () => void } {
  const latest = useRef(options);
  latest.current = options;
  const [dark, setDark] = useState(options.place !== null);
  /** Nothing is saved until we are back, or a second refresh would remember the hall */
  const busy = useRef(options.place !== null);

  useEffect(() => {
    const { place } = latest.current;
    if (!place || !busy.current) return;
    let release: (() => void) | null = acquireUiModal();
    let lost = place.lost;
    let arrivedAt = 0;
    let askedAt = 0;
    let settlingAt = 0;
    let stood: { x: number; z: number } | null = null;

    const reveal = () => {
      release?.();
      release = null;
      setDark(false);
    };
    const end = () => {
      window.clearInterval(timer);
      setLook(null);
      busy.current = false;
      reveal();
    };
    /** In our seat, or on foot for good */
    const settle = (carId: string | null) => {
      settlingAt = performance.now();
      const onFoot = place.mode === 'foot';
      setLook({
        carId,
        yaw: lost ? 0 : carId || onFoot ? place.yaw : place.rotY + Math.PI,
        pitch: lost ? 0 : place.pitch,
        awayCarId: lost ? null : place.awayCarId,
      });
    };

    const tick = () => {
      const o = latest.current;
      const now = performance.now();
      // Off to the planner: a decision of the player's
      if (o.cameraMode !== 'walkthrough') {
        clearTeleport();
        return end();
      }
      if (!hasPlaceSource()) return;
      if (!arrivedAt) {
        // Again and again in a hidden tab, which draws no frames: its patience must not run out meanwhile
        if (getTeleport() && !document.hidden) return;
        requestTeleport({
          ...(lost ? { x: YARD.x + 2.4, z: YARD.z, exact: { y: 0 } } : { x: place.x, z: place.z, exact: { y: place.y } }),
          onArrive: () => {
            arrivedAt = performance.now();
            if (lost) showCityNotice('Nie da się wrócić w poprzednie miejsce: jesteś przed halą');
          },
          onFail: () => {
            if (!lost) latest.current.onUnreachable();
            lost = true;
          },
        }, null);
        return;
      }
      if (settlingAt) {
        const at = readPlace();
        const ready = !isLookPending() && (!at || isCityReady(at.x, at.z, 60));
        if (ready || now - settlingAt > GROUND_WAIT_MS) end();
        return;
      }
      const { carId } = place;
      if (lost || place.mode === 'foot' || !carId) return settle(null);
      if (o.seatedCarId) return settle(o.seatedCarId);

      const at = readPlace();
      stood ??= at;
      if (!release && at && stood && Math.hypot(at.x - stood.x, at.z - stood.z) > WALKED_M) return end();
      const room = o.room();
      if (room === 'wait') {
        if (now - arrivedAt > GIVE_UP_MS) end();
        else if (release && now - arrivedAt > ROOM_WAIT_MS) {
          setLook({ carId: null, yaw: place.rotY + Math.PI, pitch: 0, awayCarId: place.awayCarId });
          reveal();
        }
        return;
      }
      if (askedAt) {
        if (now - askedAt > SEAT_WAIT_MS) settle(null);
        return;
      }
      const car = o.objects().find((c) => c.id === carId);
      if (!car) return settle(null);
      if (place.mode === 'ride') {
        if (room !== 'in') return settle(null);
        o.claimSeat(carId);
      } else if (Math.hypot(car.x - place.x, car.z - place.z) > MOVED_M || !o.enterCar(carId)) return settle(null);
      askedAt = now;
    };
    const timer = window.setInterval(tick, TICK_MS);
    return () => {
      window.clearInterval(timer);
      release?.();
    };
  }, []);

  const [saveNow] = useState(() => () => {
    if (busy.current || isAwayInRound()) return;
    const o = latest.current;
    if (o.cameraMode !== 'walkthrough') return clearPlace();
    const live = readPlace(); // also notes the height of our car, which `liveObjects` then uses
    if (live) savePlace(live, o.liveObjects(), isCar, o.view);
  });

  // Before the room's own `pagehide`, which lets go of the connection
  useEffect(() => {
    // While the room is away its drivers stand next to their cars. A host with a new version makes them reload
    // then, and they are to be back at the wheel
    const save = () => { if (latest.current.room() !== 'wait') saveNow(); };
    const onHide = () => { if (document.hidden) save(); };
    const timer = window.setInterval(save, SAVE_MS);
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [saveNow]);

  return { dark, saveNow };
}

export const ResumeFade: React.FC<{ on: boolean }> = ({ on }) => (
  <div className={`poznan-fade ${on ? 'on' : ''}`} aria-hidden={!on}>
    {on && <span>Wracasz na swoje miejsce…</span>}
  </div>
);

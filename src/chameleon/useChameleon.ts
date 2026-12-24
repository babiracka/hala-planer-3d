import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { CATALOG, type SceneObject } from '../types';
import { showCityNotice } from '../city/cityNotice';
import { COLORS } from '../traffic/trafficModels';
import { readPlace } from '../travel/resume';
import { clearTeleport, requestTeleport } from '../travel/teleport';
import { cancelTravel } from '../travel/travel';
import { HALL_ELEVATION } from '../utils/geometry';
import type { CarPose } from '../utils/liftOccupancy';
import { sanitizeSceneObject } from '../utils/sanitizeLayout';
import { CHAMELEON_KINDS, isPlayed, isRoundCar, roundCarId } from './rules';
import { isChameleon, mineIn, ownRoundCar, sendChameleon, setLent, setMoving, useChameleonView } from './round';
import type { ChameleonPlayer, ChameleonState, RoundCar } from './types';

/** Whoever cannot be brought to the start by then stays out (ms) */
const GIVE_UP_MS = 45_000;
const RETRY_MS = 800;

function carOf(s: ChameleonState, p: ChameleonPlayer, mine: boolean): SceneObject | null {
  const hidden = p.peerId === s.chameleon;
  // For the others it is a car of the traffic, see disguise.ts
  if (hidden && !mine) return null;
  const [x, z, rotationY, y] = p.start;
  const look: RoundCar = hidden ? { kind: CHAMELEON_KINDS[s.model], color: COLORS[s.color] } : p.car ?? { kind: 'audi_s4_avant' };
  const place = { id: roundCarId(s, p), label: hidden ? 'Kameleon' : p.nickname, x, z, y: y - HALL_ELEVATION, rotationY };
  return sanitizeSceneObject({ ...look, ...place }) ?? sanitizeSceneObject({ kind: 'audi_s4_avant', ...place });
}

interface Options {
  objects: SceneObject[];
  localPeerId: string | null;
  drivingCarId: string | null;
  getLiveCarPose: (carId: string) => CarPose | null;
  /** Is somebody else in it? */
  isTaken: (carId: string) => boolean;
  /** Into this car from wherever we are, or null = onto our feet */
  sit: (carId: string | null) => void;
}
interface Home { carId: string | null; x: number; z: number; y: number }

/**
 * Takes this player into the round and back. The cars of a round never enter the layout: they are derived from its
 * state and only added to what the scene draws and drives. So the hall and the save know nothing of them, and however
 * the round ends (a lost connection too: the state is then null) our own car is where we left it.
 */
export function useChameleon(options: Options): SceneObject[] {
  const { state } = useChameleonView();
  const latest = useRef(options);
  latest.current = options;
  const ownState = useRef(state);
  ownState.current = state;
  const { objects, localPeerId, drivingCarId } = options;
  const key = isPlayed(state) ? `${state.round}:${state.players.map((p) => p.slot).join()}:${localPeerId}` : '';
  const cars = useMemo(
    () => (isPlayed(state) ? state.players.flatMap((p) => carOf(state, p, p.peerId === localPeerId) ?? []) : []),
    // Marks and mistakes change nothing about the cars
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );
  // The one we sit in stays until we are out of it
  const last = useRef<SceneObject | null>(null);
  const seated = cars.find((o) => o.id === drivingCarId) ?? null;
  if (seated) last.current = seated;
  const kept = drivingCarId && isRoundCar(drivingCarId) && !seated && last.current?.id === drivingCarId ? last.current : null;

  const mine = useMemo(ownRoundCar, [state, localPeerId]);
  const home = useRef<Home | null>(null);

  useLayoutEffect(() => {
    const o = latest.current;
    if (!mine) return;
    if (!home.current) {
      const own = o.drivingCarId && !isRoundCar(o.drivingCarId) ? o.drivingCarId : null;
      const at = readPlace();
      home.current = { carId: own, x: at?.x ?? 6, z: at?.z ?? 12, y: at?.y ?? 0 };
    }
    setLent(true);
    setMoving(true);
    cancelTravel();
    clearTeleport();
    o.sit(mine);
    const s = ownState.current!;
    const [x, z, yaw] = mineIn(s)!.start;
    const began = performance.now();
    let timer = 0;
    const go = () => requestTeleport({
      x, z,
      // Somebody of the traffic may stand right there: a little further along the lane then
      places: () => [0, 14, -14, 28, -28].map((d) => ({ x: x + Math.sin(yaw) * d, z: z + Math.cos(yaw) * d, rotY: yaw })),
      onArrive: () => { setMoving(false); sendChameleon({ type: 'ready' }); },
      onFail: () => {
        if (performance.now() - began < GIVE_UP_MS) { timer = window.setTimeout(go, RETRY_MS); return; }
        showCityNotice('Nie udało się wczytać miejsca startu');
        sendChameleon({ type: 'leave' });
      },
    }, isChameleon(s) ? 'Jesteś kameleonem!' : 'Szukasz kameleona…');
    // Once the scene has let go of the car we came in
    timer = window.setTimeout(go, 250);
    return () => { window.clearTimeout(timer); clearTeleport(); setMoving(false); };
  }, [mine]);

  // And back. A layout effect: before the scene draws a car that is no more
  useLayoutEffect(() => {
    const at = home.current;
    if (mine || !at) return;
    home.current = null;
    const o = latest.current;
    const own = at.carId && o.objects.some((c) => c.id === at.carId) && !o.isTaken(at.carId) ? at.carId : null;
    o.sit(own);
    // The ground around our car may have been dropped meanwhile: the jump waits for it, to the very same place
    const pose = own ? o.getLiveCarPose(own) ?? o.objects.find((c) => c.id === own)! : null;
    const spot = pose && { x: pose.x, z: pose.z, rotY: 'rotY' in pose ? pose.rotY : pose.rotationY };
    setMoving(true);
    const done = () => { setMoving(false); setLent(false); };
    const timer = window.setTimeout(() => requestTeleport({
      x: spot?.x ?? at.x, z: spot?.z ?? at.z, ...(spot ? { places: () => [spot] } : { exact: { y: at.y } }), onArrive: done, onFail: done,
    }, 'Wracasz na swoje miejsce…'), 250);
    return () => { window.clearTimeout(timer); done(); };
  }, [mine]);

  useEffect(() => () => { setMoving(false); setLent(false); }, []);

  return useMemo(() => (cars.length || kept ? [...objects, ...cars, ...(kept ? [kept] : [])] : objects), [objects, cars, kept]);
}

/** What a seeker brings along: the car they sit in, else any of theirs that fits */
export function bringCar(objects: SceneObject[], drivingCarId: string | null): RoundCar | null {
  const car = objects.find((o) => o.id === drivingCarId && !isRoundCar(o.id) && CATALOG[o.kind].category === 'car');
  return car ? { kind: car.kind, color: car.color, tuning: car.tuning } : null;
}

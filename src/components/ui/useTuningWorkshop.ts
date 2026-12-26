import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CameraMode, CATALOG, SceneObject } from '../../types';
import { liftOfCar, type LiftOccupancy, type LiveCarPoseLookup } from '../../utils/liftOccupancy';
import { getGroundY } from '../../utils/geometry';
import { localPlayerPose } from '../../utils/playerPresence';
import { funds, isEconomyOn, notePaidTuning, paidTuning, pay, useWallet, zl } from '../../economy/wallet';
import { CarTuning, patchTuning, resolveTuning, tuningPrice } from '../../utils/carTuning';
import { KIT_PARTS, kitFinishKey, KitPartId } from '../../utils/bodyKit';
import { STYLE_KEYS, StyleChoiceKey } from '../../utils/carStyle';
import { isUiModalOpen } from '../../utils/uiModal';
import { pausedWalk, pauseWalk, readPlace, setLook } from '../../travel/resume';
import { getTeleport, requestTeleport } from '../../travel/teleport';
import type { WorkshopFocus } from '../WorkshopCamera';
import type { TuningCategory } from './TuningWorkshop';

interface Options {
  objects: SceneObject[];
  /** Planner: the workshop opens for the selected car, or the car on the selected lift */
  selectedId: string | null;
  /** Which car is on which lift (see liftOccupancy.ts) */
  liftCars: LiftOccupancy;
  getLiveCarPose: LiveCarPoseLookup;
  drivingCarId: string | null;
  /** The car we are in, at the wheel or not */
  seatedCarId: string | null;
  cameraMode: CameraMode;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  /** The walk may not be left right now (it then says why itself) */
  isPlannerShut: () => boolean;
  onSwitchTo3d: () => void;
  /** Back to the walk the workshop was opened from */
  onSwitchToWalk: () => void;
  /** Called when the menu opens (e.g. clear the planner selection and its gizmo) */
  onOpen?: () => void;
  showToast: (msg: string) => void;
}

type View = WorkshopFocus['view'];
const CATEGORY_VIEW: Record<TuningCategory, View> = {
  suspension: 'overview',
  steering: 'wheel',
  tires: 'wheel',
  rims: 'wheel',
  engine: 'front',
  gearbox: 'overview',
  lips: 'front',
  aero: 'rear',
  glass: 'front',
  setups: 'overview',
  builds: 'overview',
};
/** The camera goes to the body kit part that was just changed */
const KIT_VIEW: Record<KitPartId, View> = {
  frontLip: 'front',
  rearLip: 'rear',
  sideSkirts: 'side',
  hoodScoop: 'front',
  wing: 'rear',
  spoiler: 'rear',
  fenders: 'side',
  trim: 'rear',
};
const STYLE_VIEW: Record<StyleChoiceKey, View> = {
  banner: 'front',
  bannerColor: 'front',
  sideDecal: 'side',
  rearDecal: 'rear',
  windowTint: 'side',
  caliper: 'wheel',
  neon: 'overview',
};

/** How often the nearest lift is looked up while walking (ms) */
const NEAREST_POLL_MS = 250;
/** On foot the workshop is offered this near the hall or a lift (m), not in the middle of the city */
const WALK_REACH = 150;

interface LiftedCar {
  lift: SceneObject;
  car: SceneObject;
}

/** The lift the player on foot is closest to: from the hall any of them, elsewhere only one that is near */
function nearestToPlayer(lifted: LiftedCar[]): LiftedCar | null {
  const { x, z } = localPlayerPose;
  const dist = ({ lift }: LiftedCar) => Math.hypot(lift.x - x, lift.z - z);
  const reach = Math.hypot(x, z) < WALK_REACH ? Infinity : WALK_REACH;
  return lifted.reduce<LiftedCar | null>((best, l) => (dist(l) < (best ? dist(best) : reach) ? l : best), null);
}

/**
 * Workshop state: which car is being tuned, when it may open (car on the lift, not being driven
 * by us) and when it must close (car drove / was moved off the lift, deleted, changed into a non-car).
 */
export function useTuningWorkshop({
  objects,
  selectedId,
  liftCars,
  getLiveCarPose,
  drivingCarId,
  seatedCarId,
  cameraMode,
  onUpdateObject,
  isPlannerShut,
  onSwitchTo3d,
  onSwitchToWalk,
  onOpen,
  showToast,
}: Options) {
  const [carId, setCarId] = useState<string | null>(null);
  const [category, setCategoryState] = useState<TuningCategory>('suspension');
  const [view, setView] = useState<View>(CATEGORY_VIEW.suspension);
  const setCategory = useCallback((c: TuningCategory) => {
    setCategoryState(c);
    setView(CATEGORY_VIEW[c]);
  }, []);

  const lifted = useMemo(
    () =>
      objects.flatMap((lift): LiftedCar[] => {
        const on = liftCars.get(lift.id);
        const car = on ? objects.find((o) => o.id === on) : undefined;
        return car ? [{ lift, car }] : [];
      }),
    [objects, liftCars]
  );
  const cars = useMemo(() => lifted.map((l) => l.car), [lifted]);
  /** Closing the workshop leaves nothing selected: opening it again returns to the same car */
  const lastCarId = useRef<string | null>(null);
  const pickCar = useCallback((): SceneObject | null => {
    const picked =
      cameraMode === 'walkthrough'
        ? nearestToPlayer(lifted)
        : lifted.find((l) => l.car.id === selectedId || l.lift.id === selectedId) ??
          lifted.find((l) => l.car.id === lastCarId.current) ??
          lifted[0];
    return picked?.car ?? null;
  }, [lifted, cameraMode, selectedId]);
  // The player walks without React knowing: re-render only when another lift becomes the nearest, or none is near
  const [, setNearestId] = useState<string | null>(null);
  useEffect(() => {
    if (cameraMode !== 'walkthrough' || !lifted.length) return;
    const timer = window.setInterval(() => setNearestId(nearestToPlayer(lifted)?.car.id ?? null), NEAREST_POLL_MS);
    return () => window.clearInterval(timer);
  }, [cameraMode, lifted]);
  const liftCar = pickCar();
  const car = useMemo(() => (carId ? objects.find((o) => o.id === carId) ?? null : null), [carId, objects]);
  // Not while driving any car: switching to the 3D view would pull the player out of it
  // Not for a passenger either: it would take them out of a moving car
  const canOpen = Boolean(liftCar && !seatedCarId);

  const switchTo = useCallback((id: string) => {
    lastCarId.current = id;
    setCarId(id);
  }, []);

  const open = useCallback(() => {
    // Before the view changes: afterwards there is no player and no selection to go by
    const target = pickCar();
    if (!target || seatedCarId || isPlannerShut()) return;
    const place = cameraMode === 'walkthrough' ? readPlace() : null;
    // Flying after a hit, or in photo mode: no place to come back to
    if (cameraMode === 'walkthrough' && !place) return;
    pauseWalk(place);
    if (document.pointerLockElement) document.exitPointerLock?.();
    if (cameraMode !== '3d') onSwitchTo3d();
    onOpen?.();
    switchTo(target.id);
  }, [pickCar, switchTo, seatedCarId, cameraMode, isPlannerShut, onSwitchTo3d, onOpen]);

  const close = useCallback(() => setCarId(null), []);

  // Walking again: from where we stood, not from the start in the hall
  const lastMode = useRef(cameraMode);
  useEffect(() => {
    const back = lastMode.current !== 'walkthrough' && cameraMode === 'walkthrough';
    lastMode.current = cameraMode;
    const place = pausedWalk();
    if (!back || !place) return;
    pauseWalk(null);
    // Got into a car straight from the menu, or already on the way somewhere else
    if (seatedCarId || getTeleport()) return;
    setLook({
      carId: null,
      yaw: place.mode === 'foot' ? place.yaw : place.rotY + Math.PI,
      pitch: place.pitch,
      awayCarId: place.awayCarId,
    });
    requestTeleport({ x: place.x, z: place.z, exact: { y: place.y } }, null);
  }, [cameraMode, seatedCarId]);

  // Closed, whatever the reason: a player who came on foot walks on. After the effect above, which still needs the place
  useEffect(() => {
    if (carId || !pausedWalk()) return;
    if (cameraMode === 'walkthrough') pauseWalk(null);
    else onSwitchToWalk();
  }, [carId, cameraMode, onSwitchToWalk]);

  // Auto-close: car gone, no longer a car (kind changed), off the lift, or we started driving (any car)
  useEffect(() => {
    if (!carId) return;
    let reason: string | null = null;
    if (!car) reason = 'Auto usunięte — zamknięto warsztat';
    else if (CATALOG[car.kind]?.category !== 'car') reason = 'To już nie jest auto — zamknięto warsztat';
    else if (drivingCarId) reason = 'Za kierownicą — zamknięto warsztat';
    else if (liftOfCar(liftCars, carId) === null) reason = 'Auto zjechało z podnośnika — zamknięto warsztat';
    if (reason) {
      setCarId(null);
      showToast(reason);
    }
  }, [carId, car, liftCars, drivingCarId, showToast]);

  // Parts are tried on for free. Leaving the car pays for what is worth more than everything it ever had, or takes it off
  const wallet = useWallet();
  const objectsRef = useRef(objects);
  objectsRef.current = objects;
  const [paid, setPaid] = useState(0);
  // What we changed ourselves: a friend may work on the same car and pays for their own parts
  const mine = useRef({ cost: 0, keys: new Set<string>(), color: false });
  useEffect(() => {
    const find = () => objectsRef.current.find((o) => o.id === carId);
    const before = find();
    if (!carId || !before) return;
    const worth = (o: SceneObject) => tuningPrice(o.kind, resolveTuning(o.tuning));
    const covered = Math.max(paidTuning(carId), worth(before));
    notePaidTuning(carId, covered);
    setPaid(covered);
    const own = { cost: 0, keys: new Set<string>(), color: false };
    mine.current = own;
    return () => {
      const now = find();
      if (!now || now.kind !== before.kind || !isEconomyOn()) return;
      const due = Math.min(worth(now) - covered, own.cost);
      if (due <= 0) return;
      if (pay(due, 'Warsztat')) notePaidTuning(carId, covered + due);
      else {
        // A build brings its paint along
        const old = resolveTuning(before.tuning);
        const undo = Object.fromEntries(Object.entries(old).filter(([key]) => own.keys.has(key)));
        const tuning = patchTuning(now.tuning, undo, carId);
        onUpdateObject(carId, { tuning, ...(own.color && { color: before.color ?? CATALOG[before.kind].defaultColor }) });
        showToast(`Brakuje ${zl(due - funds())}: nowe części wróciły na półkę`);
      }
    };
  }, [carId, onUpdateObject, showToast]);
  const due = car && wallet.on ? Math.max(0, Math.min(tuningPrice(car.kind, resolveTuning(car.tuning)) - paid, mine.current.cost)) : 0;

  // Shortcut U opens the workshop (planner and walkthrough on foot)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyU' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (carId || isUiModalOpen() || !canOpen) return;
      e.preventDefault();
      open();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [carId, canOpen, open]);

  const updateTuning = useCallback(
    (tuning: CarTuning | undefined, color?: string) => {
      if (!carId) return;
      const before = resolveTuning(car?.tuning);
      const after = resolveTuning(tuning);
      const changed = KIT_PARTS.filter(({ id }) => before[id] !== after[id] || before[kitFinishKey(id)] !== after[kitFinishKey(id)]);
      if (changed.length === 1) setView(KIT_VIEW[changed[0].id]);
      const style = STYLE_KEYS.filter((key) => before[key] !== after[key]);
      if (changed.length === 0 && style.length === 1) setView(STYLE_VIEW[style[0]]);
      if (car) mine.current.cost += tuningPrice(car.kind, after) - tuningPrice(car.kind, before);
      for (const key of Object.keys(after) as (keyof typeof after)[]) if (before[key] !== after[key]) mine.current.keys.add(key);
      if (color) mine.current.color = true;
      onUpdateObject(carId, color ? { tuning, color } : { tuning });
    },
    [car, carId, onUpdateObject]
  );

  const focus = useMemo<WorkshopFocus | null>(() => {
    if (!car) return null;
    const spec = CATALOG[car.kind];
    // Its driver may still be seated: then the pose in `objects` is where they got in
    const live = getLiveCarPose(car.id);
    const x = live?.x ?? car.x;
    const z = live?.z ?? car.z;
    const liftHeight = lifted.find((l) => l.car.id === car.id)?.lift.liftHeight ?? 0;
    return {
      x,
      z,
      rotY: live?.rotY ?? car.rotationY,
      y: getGroundY(x, z) + liftHeight + spec.height * 0.45,
      length: spec.length,
      view,
    };
  }, [car, lifted, view, getLiveCarPose]);

  return {
    /** Car shown in the open menu (null = closed) */
    car,
    /** Car the workshop would open for now */
    liftCar,
    /** All cars on lifts, to switch between them in the open menu */
    cars,
    switchTo,
    canOpen,
    category,
    setCategory,
    open,
    close,
    updateTuning,
    /** To pay on leaving, and the money there is; null = everything is free */
    bill: wallet.on ? { due, funds: wallet.cash + wallet.bank } : null,
    focus,
  };
}

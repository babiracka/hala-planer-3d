import { useCallback, useEffect, useMemo, useState } from 'react';
import { CameraMode, CATALOG, SceneObject } from '../../types';
import type { LiftOccupancy, LiveCarPoseLookup } from '../../utils/liftOccupancy';
import { CarTuning, resolveTuning } from '../../utils/carTuning';
import { KIT_PARTS, kitFinishKey, KitPartId } from '../../utils/bodyKit';
import { STYLE_KEYS, StyleChoiceKey } from '../../utils/carStyle';
import { isUiModalOpen } from '../../utils/uiModal';
import type { WorkshopFocus } from '../WorkshopCamera';
import type { TuningCategory } from './TuningWorkshop';

interface Options {
  objects: SceneObject[];
  liftHeight: number;
  /** Which car is on which lift (see liftOccupancy.ts) */
  liftCars: LiftOccupancy;
  getLiveCarPose: LiveCarPoseLookup;
  drivingCarId: string | null;
  cameraMode: CameraMode;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onSwitchTo3d: () => void;
  /** Called when the menu opens (e.g. clear the planner selection and its gizmo) */
  onOpen?: () => void;
  showToast: (msg: string) => void;
}

type View = WorkshopFocus['view'];
const CATEGORY_VIEW: Record<TuningCategory, View> = {
  suspension: 'overview',
  tires: 'wheel',
  engine: 'front',
  lips: 'front',
  aero: 'rear',
  wheels: 'wheel',
  glass: 'front',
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
};
const STYLE_VIEW: Record<StyleChoiceKey, View> = {
  banner: 'front',
  bannerColor: 'front',
  sideDecal: 'side',
  rearDecal: 'rear',
  windowTint: 'side',
  rimStyle: 'wheel',
  rimColor: 'wheel',
  caliper: 'wheel',
  neon: 'overview',
};

/** The first car standing on any lift, or null */
function findAnyCarOnLift(objects: SceneObject[], liftCars: LiftOccupancy): SceneObject | null {
  const [carId] = liftCars.values();
  return objects.find((o) => o.id === carId) ?? null;
}

function isOnAnyLift(carId: string, liftCars: LiftOccupancy): boolean {
  return Array.from(liftCars.values()).includes(carId);
}

/**
 * Workshop state: which car is being tuned, when it may open (car on the lift, not being driven
 * by us) and when it must close (car drove / was moved off the lift, deleted, changed into a non-car).
 */
export function useTuningWorkshop({
  objects,
  liftHeight,
  liftCars,
  getLiveCarPose,
  drivingCarId,
  cameraMode,
  onUpdateObject,
  onSwitchTo3d,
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

  const liftCar = useMemo(() => findAnyCarOnLift(objects, liftCars), [objects, liftCars]);
  const car = useMemo(() => (carId ? objects.find((o) => o.id === carId) ?? null : null), [carId, objects]);
  // Not while driving any car: switching to the 3D view would pull the player out of it
  const canOpen = Boolean(liftCar && !drivingCarId);

  const open = useCallback(() => {
    if (!liftCar || drivingCarId) return;
    if (document.pointerLockElement) document.exitPointerLock?.();
    if (cameraMode !== '3d') onSwitchTo3d();
    onOpen?.();
    setCarId(liftCar.id);
  }, [liftCar, drivingCarId, cameraMode, onSwitchTo3d, onOpen]);

  const close = useCallback(() => setCarId(null), []);

  // Auto-close: car gone, no longer a car (kind changed), off the lift, or we started driving (any car)
  useEffect(() => {
    if (!carId) return;
    let reason: string | null = null;
    if (!car) reason = 'Auto usunięte — zamknięto warsztat';
    else if (CATALOG[car.kind]?.category !== 'car') reason = 'To już nie jest auto — zamknięto warsztat';
    else if (drivingCarId) reason = 'Za kierownicą — zamknięto warsztat';
    else if (!isOnAnyLift(carId, liftCars)) reason = 'Auto zjechało z podnośnika — zamknięto warsztat';
    if (reason) {
      setCarId(null);
      showToast(reason);
    }
  }, [carId, car, liftCars, drivingCarId, showToast]);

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
    (tuning: CarTuning | undefined) => {
      if (!carId) return;
      const before = resolveTuning(car?.tuning);
      const after = resolveTuning(tuning);
      const changed = KIT_PARTS.filter(({ id }) => before[id] !== after[id] || before[kitFinishKey(id)] !== after[kitFinishKey(id)]);
      if (changed.length === 1) setView(KIT_VIEW[changed[0].id]);
      const style = STYLE_KEYS.filter((key) => before[key] !== after[key]);
      if (changed.length === 0 && style.length === 1) setView(STYLE_VIEW[style[0]]);
      onUpdateObject(carId, { tuning });
    },
    [car?.tuning, carId, onUpdateObject]
  );

  const focus = useMemo<WorkshopFocus | null>(() => {
    if (!car) return null;
    const spec = CATALOG[car.kind];
    // Its driver may still be seated: then the pose in `objects` is where they got in
    const live = getLiveCarPose(car.id);
    return {
      x: live?.x ?? car.x,
      z: live?.z ?? car.z,
      rotY: live?.rotY ?? car.rotationY,
      y: liftHeight + spec.height * 0.45,
      length: spec.length,
      view,
    };
  }, [car, liftHeight, view, getLiveCarPose]);

  return {
    /** Car shown in the open menu (null = closed) */
    car,
    liftCar,
    canOpen,
    category,
    setCategory,
    open,
    close,
    updateTuning,
    focus,
  };
}

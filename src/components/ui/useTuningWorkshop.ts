import { useCallback, useEffect, useMemo, useState } from 'react';
import { CameraMode, CATALOG, SceneObject } from '../../types';
import { findCarOnLift } from '../../utils/geometry';
import type { CarTuning } from '../../utils/carTuning';
import { isUiModalOpen } from '../../utils/uiModal';
import type { WorkshopFocus } from '../WorkshopCamera';
import type { TuningCategory } from './TuningWorkshop';

interface Options {
  objects: SceneObject[];
  liftHeight: number;
  drivingCarId: string | null;
  cameraMode: CameraMode;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onSwitchTo3d: () => void;
  /** Called when the menu opens (e.g. clear the planner selection and its gizmo) */
  onOpen?: () => void;
  showToast: (msg: string) => void;
}

/** The first car standing on any lift, or null */
function findAnyCarOnLift(objects: SceneObject[]): SceneObject | null {
  for (const obj of objects) {
    if (obj.kind !== 'ravaglioli_kps32') continue;
    const car = findCarOnLift(obj, objects);
    if (car) return car;
  }
  return null;
}

function isOnAnyLift(carId: string, objects: SceneObject[]): boolean {
  return objects.some((o) => o.kind === 'ravaglioli_kps32' && findCarOnLift(o, objects)?.id === carId);
}

/**
 * Workshop state: which car is being tuned, when it may open (car on the lift, not being driven
 * by us) and when it must close (car drove / was moved off the lift, deleted, changed into a non-car).
 */
export function useTuningWorkshop({
  objects,
  liftHeight,
  drivingCarId,
  cameraMode,
  onUpdateObject,
  onSwitchTo3d,
  onOpen,
  showToast,
}: Options) {
  const [carId, setCarId] = useState<string | null>(null);
  const [category, setCategory] = useState<TuningCategory>('suspension');

  const liftCar = useMemo(() => findAnyCarOnLift(objects), [objects]);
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
    else if (!isOnAnyLift(carId, objects)) reason = 'Auto zjechało z podnośnika — zamknięto warsztat';
    if (reason) {
      setCarId(null);
      showToast(reason);
    }
  }, [carId, car, objects, drivingCarId, showToast]);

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
      if (carId) onUpdateObject(carId, { tuning });
    },
    [carId, onUpdateObject]
  );

  const focus = useMemo<WorkshopFocus | null>(() => {
    if (!car) return null;
    const spec = CATALOG[car.kind];
    return {
      x: car.x,
      z: car.z,
      rotY: car.rotationY,
      y: liftHeight + spec.height * 0.45,
      length: spec.length,
      view: category === 'suspension' ? 'overview' : category === 'tires' ? 'wheel' : 'front',
    };
  }, [car, liftHeight, category]);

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

import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { setLook } from '../travel/resume';
import { requestTeleport } from '../travel/teleport';
import { isArrested, playJailDoor } from './arrest';
import { getPoliceView } from './policeStore';
import { cellPlace, CELLS, impoundPlaces, nearestPoliceStation, setShutCell, type PoliceStation } from './stations';

/**
 * After the BUSTED screen: taken to the nearest police station, a while in a cell, then out through the front room to
 * the car park, where the car waits. Only ours: nobody else sees the door of our cell shut.
 */
/** Behind bars (s) */
const SENTENCE = 15;

export interface JailView {
  /** `ride`: on the way there, the screen is black. `cell`: locked up. `free`: on the way to the car */
  phase: 'off' | 'ride' | 'cell' | 'free';
  station: PoliceStation | null;
  cell: number;
  /** Seconds left */
  left: number;
  /** Is our car on the car park? */
  car: boolean;
}
const OFF: JailView = { phase: 'off', station: null, cell: 0, left: 0, car: false };
let view = OFF;
const listeners = new Set<() => void>();
const set = (next: Partial<JailView>): void => { view = { ...view, ...next }; listeners.forEach((fn) => fn()); };
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const getJail = (): JailView => view;
export const useJail = (): JailView => useSyncExternalStore(subscribe, getJail);
export const isJailed = (): boolean => view.phase === 'ride' || view.phase === 'cell';

/** Why the police will not let the player leave the streets (planner, workshop, fast travel), or null */
export function policeBlock(): string | null {
  if (getPoliceView().stars > 0) return 'Najpierw zgub policję';
  return isArrested() || isJailed() ? 'Najpierw załatw sprawę z policją' : null;
}

let timer = 0;
export function endJail(): void {
  window.clearInterval(timer);
  setShutCell(null, -1);
  if (view.phase !== 'off') { view = OFF; listeners.forEach((fn) => fn()); }
}

/** `carId`: the car we were stopped in; null = on foot, then the one we left somewhere is taken in */
export function goToJail(x: number, z: number, carId: string | null): void {
  endJail();
  const station = nearestPoliceStation(x, z);
  const cell = Math.floor(Math.random() * CELLS);
  const at = cellPlace(station, cell);
  let towed: string | null = null;
  set({ phase: 'ride', station, cell, left: SENTENCE, car: false });
  // Never left in the dark, should another journey replace this one
  timer = window.setTimeout(endJail, 20_000);
  // Out of the car first: getting out needs to know where it stands
  window.setTimeout(() => requestTeleport({
    x: at.x, z: at.z, cell: true,
    tow: { carId, places: (trailer) => impoundPlaces(station, trailer), done: (id) => { towed = id; set({ car: true }); } },
    onArrive: () => {
      window.clearTimeout(timer);
      // The car that goes home with us stays the one the scene knows of
      setLook({ carId: null, yaw: at.yaw, pitch: 0, awayCarId: towed });
      setShutCell(station, cell);
      set({ phase: 'cell' });
      const until = performance.now() + SENTENCE * 1000;
      timer = window.setInterval(() => {
        const left = Math.max(0, Math.ceil((until - performance.now()) / 1000));
        if (left > 0) { if (left !== view.left) set({ left }); return; }
        window.clearInterval(timer);
        setShutCell(null, -1);
        playJailDoor();
        set({ phase: 'free', left: 0 });
      }, 200);
    },
    onFail: () => { endJail(); showCityNotice('Radiowóz nie dojechał na komisariat. Masz szczęście'); },
  }, null), 200);
}

import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

/**
 * What E does right now. Every HUD offers its action while it is on the screen; E runs the most important one and that
 * one shows "E" as its key. The digits and letters the actions had before still work, and are shown for the others.
 * Getting in and out is not an offer: car doors, seats and the scooter are always F, and only F.
 */
export const INTERACT = {
  /** Talking to the police: the rest is off the screen, and E does nothing */
  police: 110,
  /** A question waiting for yes or no */
  question: 100,
  /** In the passenger's seat or on the sofa */
  seat: 90,
  help: 80,
  /** A bolt half turned: nothing else gets in between */
  bolt: 77,
  rope: 75,
  repair: 72,
  carry: 70,
  /** Spanner in hand, or a car part to pick up */
  wrench: 68,
  exam: 65,
  rent: 60,
  kukirin: 52,
  courier: 51,
  sell: 50,
  venue: 45,
  dealer: 44,
  barn: 43,
  /** Before the deposit: both are at petrol stations, and paying in twice must not buy an inspection */
  inspection: 42,
  shop: 41,
  deposit: 40,
  tram: 35,
  travel: 30,
  sight: 25,
  ghost: 20,
  nap: 10,
  sofa: 5,
} as const;

const offers = new Map<string, { priority: number; run: () => void }>();
const listeners = new Set<() => void>();
let winner: string | null = null;

function choose(): void {
  let best: string | null = null;
  for (const [id, { priority }] of offers) if (best === null || priority > offers.get(best)!.priority) best = id;
  if (best === winner) return;
  winner = best;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Offers an action to E, or nothing with `run` null. True: E does this one now */
export function useInteract(id: string, priority: number, run: (() => void) | null): boolean {
  const latest = useRef(run);
  latest.current = run;
  const on = run !== null;
  useLayoutEffect(() => {
    if (!on) return;
    offers.set(id, { priority, run: () => latest.current?.() });
    choose();
    return () => { offers.delete(id); choose(); };
  }, [id, priority, on]);
  return useSyncExternalStore(subscribe, () => winner === id);
}

/** Runs what E stands for, if anything is on offer */
export function runInteract(): void {
  if (winner !== null) offers.get(winner)?.run();
}

let scooter: (() => void) | null = null;

/** Hands the scooter to F, or takes it back with null. It goes before stealing a car, which F does as well */
export function useScooterKey(run: (() => void) | null): void {
  const latest = useRef(run);
  latest.current = run;
  const on = run !== null;
  useLayoutEffect(() => {
    if (!on) return;
    scooter = () => latest.current?.();
    listeners.forEach((fn) => fn());
    return () => { scooter = null; listeners.forEach((fn) => fn()); };
  }, [on]);
}
/** F belongs to the scooter now */
export const useScooterTaken = (): boolean => useSyncExternalStore(subscribe, () => scooter !== null);
/** False: no scooter for F */
export function runScooter(): boolean {
  const run = scooter;
  run?.();
  return run !== null;
}

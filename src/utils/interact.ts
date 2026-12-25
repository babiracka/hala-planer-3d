import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

/**
 * What E does right now. Every HUD offers its action while it is on the screen; E runs the most important one and that
 * one shows "E" as its key. The digits and letters the actions had before still work, and are shown for the others.
 * Car doors, seats and the sofa are not offers: E falls back to them on foot, F is always theirs.
 */
export const INTERACT = {
  /** A question waiting for yes or no */
  question: 100,
  /** In the passenger's seat or on the sofa */
  seat: 90,
  help: 80,
  /** Off the scooter first, then the rest */
  scooterOff: 79,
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
  scooter: 50.5,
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

/** E has something to do before car doors: those are left to F */
export const useInteractTaken = (): boolean => useSyncExternalStore(subscribe, () => winner !== null);

/** Runs what E stands for. False: nothing is on offer */
export function runInteract(): boolean {
  const offer = winner === null ? undefined : offers.get(winner);
  offer?.run();
  return offer !== undefined;
}

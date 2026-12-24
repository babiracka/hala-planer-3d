/** A wreck being pulled up onto the trailer: drawn by BarnWorld, which knows where everything is */
const LASTS_MS = 7000;

export interface Winch {
  carId: string;
  since: number;
  /** We started it, so we strap the car down at the end */
  mine: boolean;
  /** Where it stood, filled in by the first frame */
  from: { x: number; z: number; rotY: number } | null;
}
let winch: Winch | null = null;
export const getWinch = (): Winch | null => winch;
export function startWinch(carId: string, mine: boolean): void {
  if (!winch) winch = { carId, since: performance.now(), mine, from: null };
}
export const stopWinch = (): void => { winch = null; };
export const winchShare = (w: Winch): number => Math.min(1, (performance.now() - w.since) / LASTS_MS);

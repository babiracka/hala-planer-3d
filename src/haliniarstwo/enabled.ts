import { isNormalMode } from '../mode/gameMode';

/** Renting halls, crews and the Backpack belong to the career. Main thread only: a worker does not know the mode */
export const isHaliniarstwoOn = (): boolean => isNormalMode();

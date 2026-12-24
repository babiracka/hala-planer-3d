/** What the pad's button does at a cash machine, the fence, a casino, a bar or the used-car lot right now, as the key it stands for */
export type MoneyKey = 'Digit2' | 'Digit3' | 'Digit4';
let key: MoneyKey | null = null;
/** At the door of a bar, which has nothing to do with the economy being on */
let bar = false;
/** At the safe or the clock of the hall (rent/RentHud.tsx) */
let rent: MoneyKey | null = null;
export const setRentKey = (next: MoneyKey | null): void => { rent = next; };
export const setBarNear = (near: boolean): void => { bar = near; };
/** On the used-car lot, likewise */
let lot = false;
export const setLotNear = (near: boolean): void => { lot = near; };
export const getMoneyKey = (): MoneyKey | null => rent ?? key ?? (bar ? 'Digit4' : lot ? 'Digit3' : null);
export const setMoneyKey = (next: MoneyKey | null): void => { key = next; };

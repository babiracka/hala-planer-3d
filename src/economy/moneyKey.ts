/** What the pad's button does at a cash machine or the fence right now, as the key it stands for */
export type MoneyKey = 'Digit2' | 'Digit3';
let key: MoneyKey | null = null;
export const getMoneyKey = (): MoneyKey | null => key;
export const setMoneyKey = (next: MoneyKey | null): void => { key = next; };

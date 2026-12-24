/** What the pad's button does at a cash machine, the fence or a casino right now, as the key it stands for */
export type MoneyKey = 'Digit2' | 'Digit3' | 'Digit4';
let key: MoneyKey | null = null;
export const getMoneyKey = (): MoneyKey | null => key;
export const setMoneyKey = (next: MoneyKey | null): void => { key = next; };

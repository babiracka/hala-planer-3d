/** Whether the card of an event waits for an answer: a pad's up and down then stand for its two keys. A leaf module, for gamepad.ts */
export const JOIN_KEY = 'Digit8';
export const REFUSE_KEY = 'Digit9';
let up = false;
export const setOfferUp = (on: boolean): void => { up = on; };
export const isOfferUp = (): boolean => up;
export const eventPadKey = (isUp: boolean): string | null => (up ? (isUp ? JOIN_KEY : REFUSE_KEY) : null);

/** What the pad's button does near a pair's start, at an invitation and at the results, as the key it stands for. Set by the HUD */
export const TANDEM_KEY = 'Digit7';
let offered = false;
export const offerTandemKey = (on: boolean): void => { offered = on; };
export const getTandemKey = (): string | null => (offered ? TANDEM_KEY : null);

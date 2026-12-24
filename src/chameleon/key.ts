/** What the pad's button does in the lobby and at the results, as the key it stands for. Set by the HUD */
export const CHAMELEON_KEY = 'Digit6';
let offered = false;
export const offerChameleonKey = (on: boolean): void => { offered = on; };
export const getChameleonKey = (): string | null => (offered ? CHAMELEON_KEY : null);

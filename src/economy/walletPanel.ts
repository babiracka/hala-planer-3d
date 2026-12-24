/** Lets the phone open the wallet, which is a panel of the money HUD */
let open: (() => void) | null = null;
export function offerWallet(fn: () => void): () => void {
  open = fn;
  return () => { if (open === fn) open = null; };
}
export const openWallet = (): void => open?.();

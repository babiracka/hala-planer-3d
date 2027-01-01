/** A stolen car is told by its id (economy/theft.ts). A leaf of its own: Node runs plates/plates.ts, which asks */
const PREFIX = 'stolen-';
export const isStolen = (carId: string): boolean => carId.startsWith(PREFIX);
export const stolenId = (key: number): string => `${PREFIX}${key}-${Date.now()}`;
/** The car of the traffic it was; null = not a stolen one */
export function stolenKey(carId: string): number | null {
  const key = isStolen(carId) ? Number(carId.split('-')[1]) : NaN;
  return Number.isInteger(key) ? key : null;
}

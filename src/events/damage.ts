/**
 * What our car hits, for the events. A leaf module: the driving loop and the street furniture call it all the time,
 * and nobody listens unless an event is on.
 */
type Listener = (target: string, speed: number) => void;
let listener: Listener | null = null;
export const onOwnHit = (fn: Listener | null): void => { listener = fn; };

/** Every frame with a contact. `target` null: a wall, a post that did not give way */
export function noteOwnHit(target: string | null, speed: number): void {
  if (listener && target && speed > 0) listener(target, speed);
}
/** Our car has knocked something over in the street */
export const noteOwnKnock = (what: 'lamp' | 'furniture'): void => listener?.(what, 0);

import { cityBill } from './cityBill';
import { hotCargo } from './hotCargo';
import { meetEvent } from './meetEvent';
import { rallyEvent } from './rallyEvent';
import type { GameEvent } from './types';

/** All the events. Their places go over the wire and are remembered: new ones at the end */
export const EVENTS: readonly GameEvent[] = [hotCargo, cityBill, rallyEvent, meetEvent];
export const MEET = EVENTS.indexOf(meetEvent);

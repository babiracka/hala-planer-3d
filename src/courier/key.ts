/** What others ask about the courier runs. A leaf module: the police and the gamepad must not pull in the rest */
let near = false;
/** Is there something to take or hand over right here? For the gamepad */
export const isCourierNear = (): boolean => near;
export const setCourierNear = (on: boolean): void => { near = on; };

let goods = false;
/** Do we carry anything the police should not find? */
export const hasGoods = (): boolean => goods;
export const setGoods = (on: boolean): void => { goods = on; };

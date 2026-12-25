/** Is there something to load or hand over right here? For the gamepad. A leaf module */
let near = false;
export const isKukirinNear = (): boolean => near;
export const setKukirinNear = (on: boolean): void => { near = on; };

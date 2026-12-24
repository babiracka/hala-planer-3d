/** Is there something to do with a barn find right here? For the pad, which has one button for whatever is near */
let near = false;
export const setBarnNear = (on: boolean): void => { near = on; };
export const isBarnNear = (): boolean => near;

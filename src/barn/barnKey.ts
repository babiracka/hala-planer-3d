/** Is there something to do with a barn find right here? For the pad, which has one button for whatever is near */
let near = false;
export const setBarnNear = (on: boolean): void => { near = on; };
export const isBarnNear = (): boolean => near;

let openNotebook: (() => void) | null = null;
/** BarnHud says how its notebook with the clues is opened: the phone has a button for that */
export const setNotebook = (open: (() => void) | null): void => { openNotebook = open; };
export const showClues = (): void => openNotebook?.();

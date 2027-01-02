/** Small marks on things one could walk up to. A fixed set of them: nothing is made while walking */
export interface Dot { x: number; y: number; z: number; reach: number; on: boolean; visible: boolean; el: HTMLElement | null }
export const DOT_REACH = 12;
export const DOTS: readonly Dot[] = Array.from({ length: 8 }, () => ({ x: 0, y: 0, z: 0, reach: DOT_REACH, on: false, visible: false, el: null }));

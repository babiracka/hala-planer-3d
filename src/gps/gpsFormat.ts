/** public/gps-city.bin, written by scripts/city/build-gps.mjs. Only erasable TypeScript: Node runs this file as is */
export const GPS_ORIGIN = { x: -10950, z: 5500 } as const;
/** Metres per unit */
export const GPS_STEP = 0.5;
export const GPS_ONEWAY = 1;
export const GPS_RING = 2;
/** Where the streets of the hall's own map go on as those of the city */
export const GPS_CITY_JOINTS: ReadonlyArray<readonly [number, number]> = [[-36, 394], [110.5, -450]];

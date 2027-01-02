/** public/gps-city.bin and gps-poznan.bin, written by scripts/city/build-gps.mjs. Only erasable TypeScript: Node runs this file as is */
export const GPS_ORIGIN = { x: -10950, z: 5500 } as const;
/** The same for the streets of Poznań */
export const GPS_POZNAN_ORIGIN = { x: -151000, z: 20000 } as const;
/** Metres per unit */
export const GPS_STEP = 0.5;
export const GPS_ONEWAY = 1;
export const GPS_RING = 2;
/** Where the streets of the hall's own map go on as those of the city */
export const GPS_CITY_JOINTS: ReadonlyArray<readonly [number, number]> = [[-36, 394], [110.5, -450]];
/** The road from Wrocław (public/city/trasa/gps.json) ends here among the streets of Poznań, and the way back begins: points of both */
export const GPS_POZNAN_ARRIVAL = [-149926, 28837] as const;
export const GPS_POZNAN_DEPARTURE = [-149880, 28795] as const;
/** From the last street of Poznań to the gate of Tor Poznań, where its own way in begins */
export const GPS_POZNAN_GATE: ReadonlyArray<readonly [number, number]> = [[-153380, 25843], [-153387, 25811], [-153414, 25746]];

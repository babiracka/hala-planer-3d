import { isLandmark } from './landmarks/sites';
import { Posts } from './lampPosts';

/** Road signs at the zebras (D-6): public/signs-city.bin and signs-poznan.bin, written by scripts/city/build-signs.mjs */
export const signs = new Posts(['signs-city.bin', 'signs-poznan.bin'], [{ radius: 0.07, half: 0 }], 4, isLandmark);

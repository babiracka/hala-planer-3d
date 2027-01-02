import { isLandmark } from './landmarks/sites';
import { Posts, type PostShape } from './lampPosts';

/** Benches and litter bins of both cities: public/furniture-city.bin and furniture-poznan.bin, written by scripts/city/build-furniture.mjs */
export const FURNITURE = { bench: 0, backless: 1, concrete: 2, bin: 3, stoneBin: 4 } as const;
/** In the order of FURNITURE */
const SHAPES: readonly PostShape[] = [
  { radius: 0.27, half: 0.65 }, { radius: 0.24, half: 0.65 }, { radius: 0.26, half: 0.7 },
  { radius: 0.2, half: 0 }, { radius: 0.27, half: 0 },
];
export const furniture = new Posts(['furniture-city.bin', 'furniture-poznan.bin'], SHAPES, 5, isLandmark);

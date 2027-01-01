import { hasHen } from '../barn/trabant';
import { packTable, type ConvertedCarKind, type PackEngine } from '../data/packCar';
import type { SceneObject } from '../types';
import { engineSoundParams } from '../utils/engineModel';
import { fittedEngine, type EngineSwapId } from '../utils/engineSwaps';
import { isElectric } from '../utils/noCat';
import { ENGINE_PARTS, type EnginePart } from './parts';
import { enginePlace } from './places';

export type EngineFamily = 'inline' | 'v' | 'boxer' | 'rotary' | 'twoStroke';

/** What the engine looks like. The same values give the same (shared) geometry, see `specKey` */
export interface EngineLook {
  family: EngineFamily;
  cylinders: number;
  turbos: 0 | 1 | 2;
  air: 'plain' | 'itb' | 'compressor' | 'rotrex';
  /** Cam cover */
  cover: string;
}

type EngineCar = Pick<SceneObject, 'kind' | 'tuning' | 'barn'>;

const PACK: Record<ConvertedCarKind, PackEngine> = packTable((c) => c.engine);
/** Engines with a turbo on each bank, or two in a row */
const TWIN: readonly (EngineSwapId | string)[] = ['n63', 'rb26dett', 'jz2gte', '13brew', 'n57top', 'nissan_300zx', 'bmw_f11_laweta', 'nissan_skyline_r32', 'nissan_skyline_r34', 'bmw_m3_g80', 'bmw_m4_f82'];
const COVERS: Partial<Record<EngineSwapId | string, string>> = {
  f136: '#a3161c', ls1: '#2b2e33', k24t: '#a3161c', rb26dett: '#8f1a20', sr20det: '#a3161c', jz2gte: '#2b2e33', bp18t: '#9aa0a6',
  honda_nsx: '#a3161c', ferrari_512tr: '#a3161c', lamborghini_diablo_vt: '#c9a227', peugeot_106_rallye: '#b3b7bc', nissan_laurel_c33: '#a3161c',
  honda_prelude_88: '#8f959c', mazda_mx5_na: '#9aa0a6', mazda_mx5_na_stock: '#9aa0a6', mazda_mx5_nb: '#9aa0a6', corvette_c6: '#a3161c',
};

/** Null: nothing to look at (electric cars, karts, whatever is no car) */
export function engineLook(car: EngineCar): EngineLook | null {
  if (!enginePlace(car.kind) || isElectric(car as SceneObject)) return null;
  const s = engineSoundParams(car);
  const swap = fittedEngine(car.kind, car.tuning?.engineSwap)?.id ?? null;
  const name = swap ?? car.kind;
  const pack = swap ? undefined : PACK[car.kind as ConvertedCarKind];
  // The sound model has no ten and twelve cylinders
  const long = pack === 'v10' ? 10 : pack === 'v12' ? 12 : 0;
  const family: EngineFamily = long ? 'v'
    : s.layout === 'inline4' || s.layout === 'inline6' ? 'inline'
      : s.layout === 'boxer4' || s.layout === 'boxer6' ? 'boxer'
        : s.layout === 'rotary' ? 'rotary' : s.layout === 'twoStrokeTwin' ? 'twoStroke' : 'v';
  const twin = TWIN.includes(name) || pack === 'v6t' || pack === 'v8t' || pack === 'b6t';
  return {
    family,
    cylinders: long || (family === 'twoStroke' ? 2 : s.cylinders),
    turbos: s.turbo > 0 ? (twin ? 2 : 1) : 0,
    air: s.itb > 0 ? 'itb' : s.blower > 0 ? 'compressor' : s.rotrex > 0 ? 'rotrex' : 'plain',
    cover: COVERS[name] ?? (s.clatter > 0 ? '#1d1f22' : '#33373d'),
  };
}

const NO_PARTS: readonly EnginePart[] = [];
const partsCache = new Map<string, readonly EnginePart[]>();

/** Parts the car's engine is made of, in the order of ENGINE_PARTS; none for electric cars, karts and the hen's Trabant */
export function partsOf(car: EngineCar): readonly EnginePart[] {
  const look = hasHen(car) ? null : engineLook(car);
  if (!look) return NO_PARTS;
  const key = `${car.kind}|${look.family}|${look.turbos}`;
  let parts = partsCache.get(key);
  if (!parts) {
    const none = new Set<EnginePart>();
    if (!look.turbos) none.add('turbo');
    if (enginePlace(car.kind)!.airCooled && look.family !== 'v') none.add('radiator');
    // Rotors in their housings: no head, no camshafts
    if (look.family === 'rotary') none.add('head').add('camCover');
    if (look.family === 'twoStroke') none.add('camCover').add('timing');
    partsCache.set(key, (parts = ENGINE_PARTS.filter((p) => !none.has(p))));
  }
  return parts;
}

import type { ObjectKind, SceneObject } from '../types';
import { sanitizeTuning, type CarTuning } from '../utils/carTuning';
import { detectMobileDevice } from '../utils/mobileControls';

/** Who may turn up in town, and in what. Dark windows: nobody sits inside */
const CREW: ReadonlyArray<{ name: string; kind: ObjectKind; color: string; tuning: Partial<CarTuning> }> = [
  { name: 'Seba_E46', kind: 'bmw_e46_coupe', color: '#1d3f8f', tuning: { rideHeightMm: -60, camberFrontDeg: -4, camberRearDeg: -2, rimDesign: 7, rimColor: 8, rimDeltaIn: 1, spacerRearMm: 15, frontLip: 5, frontLipFinish: 2, rearLip: 5, rearLipFinish: 2, sideSkirts: 5, sideSkirtsFinish: 2, spoiler: 1, spoilerFinish: 2, windowTint: 3, neon: 1, banner: 2, exhaust: 2, engineStage: 2 } },
  { name: 'kasia.drift', kind: 'mazda_rx7_fc', color: '#d8267c', tuning: { rideHeightMm: -55, camberFrontDeg: -5, camberRearDeg: -2, rimDesign: 3, rimColor: 2, rimDeltaIn: 1, frontLip: 5, frontLipFinish: 2, sideSkirts: 4, sideSkirtsFinish: 2, wing: 1, wingFinish: 1, windowTint: 3, neon: 2, banner: 5, bannerColor: 4, sideDecal: 1, exhaust: 2, engineStage: 3 } },
  { name: 'Turbo Mirek', kind: 'nissan_300zx', color: '#d6b21c', tuning: { rideHeightMm: -50, camberFrontDeg: -3, camberRearDeg: -3, rimDesign: 6, rimColor: 5, rimDeltaIn: 1, frontLip: 3, frontLipFinish: 1, rearLip: 3, rearLipFinish: 1, wing: 2, wingFinish: 1, hoodScoop: 2, windowTint: 3, caliper: 1, neon: 3, intake: 1, exhaust: 2, engineStage: 3 } },
  { name: 'bokiem_Bartek', kind: 'bmw_e46_compact', color: '#e8e9eb', tuning: { rideHeightMm: -60, camberFrontDeg: -6, camberRearDeg: -2, rimDesign: 2, rimColor: 6, rimDeltaIn: 1, frontLip: 4, rearLip: 4, sideSkirts: 4, fenders: 1, spoiler: 3, windowTint: 3, banner: 4, bannerColor: 2, rearDecal: 1, exhaust: 2, engineStage: 2 } },
  { name: 'Ola_IS200', kind: 'lexus_is200', color: '#3b2168', tuning: { rideHeightMm: -65, camberFrontDeg: -4, camberRearDeg: -4, rimDesign: 8, rimColor: 1, rimDeltaIn: 2, tireProfileDelta: -10, frontLip: 2, sideSkirts: 2, rearLip: 2, spoiler: 2, spoilerFinish: 2, windowTint: 3, neon: 2, paintFinish: 2, exhaust: 1, engineStage: 2 } },
  { name: 'NSX_Darek', kind: 'honda_nsx', color: '#c01818', tuning: { rideHeightMm: -40, camberFrontDeg: -2, camberRearDeg: -2, rimDesign: 1, rimColor: 3, rimDeltaIn: 1, frontLip: 3, frontLipFinish: 1, rearLip: 3, rearLipFinish: 1, sideSkirts: 3, sideSkirtsFinish: 1, wing: 3, wingFinish: 1, windowTint: 3, caliper: 2, exhaust: 2, engineStage: 2 } },
];

/** The same ones for the whole session: a new car model on every meeting would make the game stutter */
export const RACER_CARS: SceneObject[] = [...CREW]
  .map((c) => ({ c, k: Math.random() }))
  .sort((a, b) => a.k - b.k)
  .slice(0, detectMobileDevice() ? 1 : 3)
  .map(({ c }, i) => ({ id: `racer:${i}`, kind: c.kind, label: c.name, color: c.color, tuning: sanitizeTuning(c.tuning, `racer:${i}`), x: 0, z: 0, rotationY: 0 }));

export const ENGINE_PARTS = ['block', 'pistons', 'head', 'camCover', 'timing', 'intake', 'exhaust', 'turbo', 'radiator', 'alternator', 'battery', 'belt', 'gearbox'] as const;
export type EnginePart = (typeof ENGINE_PARTS)[number];

export { partsOf } from './spec';

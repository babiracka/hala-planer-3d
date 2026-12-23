import { packKinds } from '../data/packCar';
import type { ObjectKind } from '../types';
import { fittedEngine } from './engineSwaps';

/** How the engine breathes. Saves and links hold the number: append only, never reorder. */
export const INTAKE = { stock: 0, itb: 1, compressor: 2, rotrex: 3, turbo: 4 } as const;
export type IntakeId = (typeof INTAKE)[keyof typeof INTAKE];

interface IntakeOption {
  label: string;
  hint: string;
  price: number;
  /** Average pull and top speed; where in the revs it comes is up to `intakePull` */
  accel: number;
  vmax: number;
}

export const INTAKE_OPTIONS: readonly IntakeOption[] = [
  { label: 'Seryjny', hint: 'Tak, jak wyjechał z fabryki', price: 0, accel: 1, vmax: 1 },
  { label: 'ITB', hint: 'Reaguje od razu, ożywa na górze', price: 5200, accel: 1.07, vmax: 1.02 },
  { label: 'Kompresor', hint: 'Moc od samego dołu, słabnie na górze', price: 7800, accel: 1.13, vmax: 1.03 },
  { label: 'Rotrex', hint: 'Im wyższe obroty, tym mocniej', price: 8900, accel: 1.13, vmax: 1.07 },
  // Same numbers as the old "turbo" switch: old saves keep their power
  { label: 'Turbo', hint: 'Najpierw dziura, potem kopie', price: 6500, accel: 1.15, vmax: 1.06 },
];

export const BLOW_OFF_PRICE = 600;

type FactoryAir = 'plain' | 'turbo' | 'compressor' | 'diesel';

const FITS: Record<FactoryAir, readonly IntakeId[]> = {
  plain: [INTAKE.stock, INTAKE.itb, INTAKE.compressor, INTAKE.rotrex, INTAKE.turbo],
  // Already charged: only a bigger turbo fits, or another charger in place of the factory one
  turbo: [INTAKE.stock, INTAKE.turbo],
  compressor: [INTAKE.stock, INTAKE.compressor, INTAKE.rotrex, INTAKE.turbo],
  // No throttle plate to split into four
  diesel: [INTAKE.stock, INTAKE.turbo],
};

/** Petrol cars that leave the factory with a turbo */
const FACTORY_TURBO: readonly ObjectKind[] = ['mazda_rx7_fc', 'nissan_300zx', ...packKinds((c) => c.engine.endsWith('t'))];

const PACK_DIESELS: readonly ObjectKind[] = packKinds((c) => c.engine.endsWith('d'));

function factoryAir(kind: ObjectKind, swap: number | undefined): FactoryAir {
  switch (fittedEngine(kind, swap)?.id) {
    case 'ej25t':
    case 'b48':
    case 'sr20det':
    case 'n63':
    case '13brew':
    case 'rb26dett':
    case '13bt':
    case 'f2t':
    case 'jz2gte':
    case 'bp18t':
    case 'k24t':
      return 'turbo';
    case 'w11':
      return 'compressor';
    case 'n57top':
      return 'diesel';
    case null:
      if (FACTORY_TURBO.includes(kind)) return 'turbo';
      return kind === 'bmw_f11_laweta' || kind === 'range_rover_p38' || PACK_DIESELS.includes(kind) ? 'diesel' : 'plain';
    default:
      return 'plain';
  }
}

/** Intakes that fit the engine in the car */
export function intakesFor(kind: ObjectKind, swap: number | undefined): readonly IntakeId[] {
  return FITS[factoryAir(kind, swap)];
}

/** Intake really fitted; one that doesn't go with this engine counts as the factory one */
export function fittedIntake(kind: ObjectKind, swap: number | undefined, intake: unknown): IntakeId {
  return intakesFor(kind, swap).find((i) => i === intake) ?? INTAKE.stock;
}

/** A blow-off valve needs a turbo and a throttle plate (so no diesels) */
export function takesBlowOff(kind: ObjectKind, swap: number | undefined, intake: unknown): boolean {
  const air = factoryAir(kind, swap);
  if (air === 'diesel') return false;
  return air === 'turbo' || fittedIntake(kind, swap, intake) === INTAKE.turbo;
}

/** Is there a turbo whose pressure can be changed? */
export function isTurbocharged(kind: ObjectKind, swap: number | undefined, intake: unknown): boolean {
  const air = factoryAir(kind, swap);
  return air === 'turbo' || air === 'diesel' || fittedIntake(kind, swap, intake) === INTAKE.turbo;
}

/** Share of the average pull at this point: `revs` 0..1 of the redline, `boost` 0..1 of a turbo */
export function intakePull(intake: IntakeId, revs: number, boost: number): number {
  switch (intake) {
    case INTAKE.itb:
      return 0.96 + 0.1 * revs * revs;
    case INTAKE.compressor:
      return 1.09 - 0.13 * revs;
    case INTAKE.rotrex:
      return 0.89 + 0.2 * revs * revs;
    case INTAKE.turbo:
      return 0.86 + 0.2 * Math.min(1, boost);
    default:
      return 1;
  }
}

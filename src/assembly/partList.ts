import { ENGINE_PARTS, type EnginePart } from '../engineBay/parts';

/** Everything that can be taken off a car. A leaf module: sanitizeLayout reads it, on the room server too */

export const SUSPENSION_PARTS = [
  'strutRR', 'strutRL', 'strutFR', 'strutFL', 'armRR', 'armRL', 'armFR', 'armFL',
] as const;
export type SuspensionPart = (typeof SUSPENSION_PARTS)[number];

/** Wheels in the order of wheelRig.ts. Only ever append: saves hold the numbers */
export const WHEELS = ['wheelRR', 'wheelRL', 'wheelFR', 'wheelFL'] as const;
export type Wheel = (typeof WHEELS)[number];
export const BODY_PARTS = [
  ...WHEELS, 'hood', 'trunk', 'doorL', 'doorR', 'frontBumper', 'rearBumper', 'seatL', 'seatR',
  ...SUSPENSION_PARTS,
] as const;
export type BodyPart = (typeof BODY_PARTS)[number];
export type CarPart = EnginePart | BodyPart;

export const isSuspensionPart = (part: CarPart): part is SuspensionPart => (SUSPENSION_PARTS as readonly string[]).includes(part);
export const isWheel = (part: CarPart): part is Wheel => (WHEELS as readonly string[]).includes(part);
export const wheelFor = (part: SuspensionPart): Wheel => WHEELS[SUSPENSION_PARTS.indexOf(part) % WHEELS.length];

/** In saves the engine's parts count from 0 and those of the body from here, so that both lists can grow */
const BODY = 100;
export const numberOf = (part: CarPart): number => {
  const i = (ENGINE_PARTS as readonly string[]).indexOf(part);
  return i >= 0 ? i : BODY + (BODY_PARTS as readonly string[]).indexOf(part);
};
export const partAt = (n: number): CarPart | undefined => (n >= BODY ? BODY_PARTS[n - BODY] : ENGINE_PARTS[n]);
export const isEnginePart = (part: CarPart): part is EnginePart => (ENGINE_PARTS as readonly string[]).includes(part);

interface Info {
  /** "Brakuje: ..." */
  name: string;
  /** "Zdejmij ..." */
  what: string;
  bolts: number;
  /** Has to be on the car before this one. What stands on a part keeps it from coming off */
  needs?: readonly CarPart[];
}
export const PART_INFO: Record<CarPart, Info> = {
  block: { name: 'blok silnika', what: 'blok silnika', bolts: 4 },
  pistons: { name: 'tłoki', what: 'tłoki', bolts: 4, needs: ['block'] },
  head: { name: 'głowica', what: 'głowicę', bolts: 5, needs: ['block', 'pistons'] },
  camCover: { name: 'pokrywa zaworów', what: 'pokrywę zaworów', bolts: 3, needs: ['head'] },
  timing: { name: 'rozrząd', what: 'rozrząd', bolts: 3, needs: ['head'] },
  intake: { name: 'dolot', what: 'dolot', bolts: 3, needs: ['head'] },
  exhaust: { name: 'kolektor wydechowy', what: 'kolektor wydechowy', bolts: 3, needs: ['head'] },
  turbo: { name: 'turbo', what: 'turbo', bolts: 3, needs: ['exhaust'] },
  radiator: { name: 'chłodnica', what: 'chłodnicę', bolts: 2 },
  alternator: { name: 'alternator', what: 'alternator', bolts: 2, needs: ['block'] },
  battery: { name: 'akumulator', what: 'akumulator', bolts: 2 },
  belt: { name: 'pasek osprzętu', what: 'pasek osprzętu', bolts: 1, needs: ['alternator', 'timing'] },
  gearbox: { name: 'skrzynia biegów', what: 'skrzynię biegów', bolts: 4, needs: ['block'] },
  wheelRR: { name: 'prawe tylne koło', what: 'prawe tylne koło', bolts: 4 },
  wheelRL: { name: 'lewe tylne koło', what: 'lewe tylne koło', bolts: 4 },
  wheelFR: { name: 'prawe przednie koło', what: 'prawe przednie koło', bolts: 4 },
  wheelFL: { name: 'lewe przednie koło', what: 'lewe przednie koło', bolts: 4 },
  hood: { name: 'maska', what: 'maskę', bolts: 2 },
  trunk: { name: 'klapa', what: 'klapę', bolts: 2 },
  doorL: { name: 'lewe drzwi', what: 'lewe drzwi', bolts: 3 },
  doorR: { name: 'prawe drzwi', what: 'prawe drzwi', bolts: 3 },
  frontBumper: { name: 'przedni zderzak', what: 'przedni zderzak', bolts: 3 },
  rearBumper: { name: 'tylny zderzak', what: 'tylny zderzak', bolts: 3 },
  seatL: { name: 'fotel kierowcy', what: 'fotel kierowcy', bolts: 4 },
  seatR: { name: 'fotel pasażera', what: 'fotel pasażera', bolts: 4 },
  strutRR: { name: 'prawy tylny amortyzator ze sprężyną', what: 'prawy tylny amortyzator ze sprężyną', bolts: 2 },
  strutRL: { name: 'lewy tylny amortyzator ze sprężyną', what: 'lewy tylny amortyzator ze sprężyną', bolts: 2 },
  strutFR: { name: 'prawy przedni amortyzator ze sprężyną', what: 'prawy przedni amortyzator ze sprężyną', bolts: 2 },
  strutFL: { name: 'lewy przedni amortyzator ze sprężyną', what: 'lewy przedni amortyzator ze sprężyną', bolts: 2 },
  armRR: { name: 'prawy tylny wahacz', what: 'prawy tylny wahacz', bolts: 3 },
  armRL: { name: 'lewy tylny wahacz', what: 'lewy tylny wahacz', bolts: 3 },
  armFR: { name: 'prawy przedni wahacz', what: 'prawy przedni wahacz', bolts: 3 },
  armFL: { name: 'lewy przedni wahacz', what: 'lewy przedni wahacz', bolts: 3 },
};

/** One part that is not as the factory left it. `bolts` = -1: off the car, lying at x, z. Else the bolts done up so far */
export type PartState = [part: number, bolts: number, x: number, z: number];

/** Untrusted -> clean, by part; undefined = the car is whole */
export function sanitizeParts(raw: unknown, place: (x: number, z: number) => { x: number; z: number }): PartState[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = new Map<number, PartState>();
  for (const entry of raw.slice(0, 64)) {
    if (!Array.isArray(entry)) continue;
    const [n, bolts, x, z] = entry as unknown[];
    if (![n, bolts, x, z].every((v) => typeof v === 'number' && Number.isFinite(v))) continue;
    const part = Number.isInteger(n) ? partAt(n as number) : undefined;
    if (!part || !Number.isInteger(bolts) || (bolts as number) < -1 || (bolts as number) >= PART_INFO[part].bolts) continue;
    const at = bolts === -1 ? place(x as number, z as number) : { x: 0, z: 0 };
    out.set(n as number, [n as number, bolts as number, Math.round(at.x * 100) / 100, Math.round(at.z * 100) / 100]);
  }
  return out.size ? [...out.values()].sort((a, b) => a[0] - b[0]) : undefined;
}
export const sameParts = (a?: readonly PartState[], b?: readonly PartState[]): boolean =>
  a === b || (!!a && !!b && a.length === b.length && a.every((e, i) => e.every((v, k) => v === b[i][k])));

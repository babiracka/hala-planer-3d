/** Electrical load of the hall: what the equipment draws and what the circuits of the fuse boxes carry. An estimate, not a project */
import { fittingType, type Fitting, type FittingShape } from '../installations/fitting';
import { RUN_TYPES } from '../installations/run';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import { isPositionInsideHalina } from '../utils/halina';

/** Saved in the object. Absent = the usual one of its kind, on no circuit */
export interface DevicePower {
  /** Watts */
  w: number;
  phases: 1 | 3;
  /** `id` of a circuit in one of the fuse boxes. It stays when the circuit is deleted, so that undoing brings everything back */
  circuit?: number;
}

/** Saved in the fuse box it starts from */
export interface Circuit {
  /** Different in the whole hall */
  id: number;
  name: string;
  volts: 230 | 400;
  curve: 'B' | 'C' | 'D';
  /** Of the breaker */
  amps: number;
  /** Simultaneity: which part of the load runs at once */
  factor: number;
  /** Index in the sizes of the 230 V or 400 V cable in RUN_TYPES */
  cable?: number;
}

export const VOLTS = [230, 400] as const;
export const CURVES = ['B', 'C', 'D'] as const;
export const BREAKERS = [6, 10, 13, 16, 20, 25, 32, 40, 50, 63];
export const MAX_WATTS = 100_000;
export const MIN_FACTOR = 0.1;
/** Places in the biggest fuse box */
const MAX_CIRCUITS = 36;
const MAX_CIRCUIT_ID = 9999;
const MAX_NAME = 40;
/** Part of the breaker from which it is getting tight */
const TIGHT = 0.8;

/** Rough guesses, except for the lift (2 × 2.6 kW in its data sheet) */
const USUAL: Partial<Record<ObjectKind, DevicePower>> = {
  ravaglioli_kps32: { w: 5200, phases: 3 },
  milling_machine: { w: 7500, phases: 3 },
  compressor: { w: 2200, phases: 1 },
  // It burns fuel: only the fan and the burner
  workshop_heater: { w: 300, phases: 1 },
  // With a microwave
  halina_tv_station: { w: 1300, phases: 1 },
  office_desk: { w: 300, phases: 1 },
  tire_rack_tv: { w: 150, phases: 1 },
  wall_tv: { w: 150, phases: 1 },
  corner_led_lamp: { w: 20, phases: 1 },
};
const USUAL_FITTING: Partial<Record<FittingShape, DevicePower>> = {
  ductFan: { w: 100, phases: 1 },
  wallFan: { w: 150, phases: 1 },
  ceilingFan: { w: 75, phases: 1 },
  // Whatever is plugged in
  socket: { w: 0, phases: 1 },
  socket400: { w: 0, phases: 3 },
};

/**
 * Biggest breaker (A) for each size of the 230 V and 400 V cables in RUN_TYPES: copper in PVC, in a conduit on a wall.
 * Rounded down to a breaker, the way of laying and the length can ask for less
 */
const CABLES = { 230: { type: 3, max: [16, 20, 25] }, 400: { type: 4, max: [20, 25, 32, 40] } } as const;
export const cableSizes = (volts: Circuit['volts']): string[] => RUN_TYPES[CABLES[volts].type].sizes.map((s) => s.label);

export const isFuseBox = (o: { fitting?: Fitting }): boolean => o.fitting !== undefined && fittingType(o.fitting).shape === 'fuses';

/** The old hall is 8 km away: nothing there hangs on our fuse boxes */
export function canHavePower(o: SceneObject): boolean {
  if (CATALOG[o.kind].category === 'car' || o.kind === 'rent' || o.run || isPositionInsideHalina(o.x, o.z)) return false;
  return !o.fitting || USUAL_FITTING[fittingType(o.fitting).shape] !== undefined;
}

const NONE: DevicePower = { w: 0, phases: 1 };
const usualPower = (o: Pick<SceneObject, 'kind' | 'fitting'>): DevicePower =>
  (o.fitting ? USUAL_FITTING[fittingType(o.fitting).shape] : USUAL[o.kind]) ?? NONE;
export const powerOf = (o: Pick<SceneObject, 'kind' | 'fitting' | 'power'>): DevicePower => o.power ?? usualPower(o);

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= MAX_CIRCUIT_ID;

export function sanitizePower(raw: unknown): DevicePower | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Record<string, unknown>;
  if (!finite(p.w)) return undefined;
  return {
    w: Math.round(Math.max(0, Math.min(MAX_WATTS, p.w))),
    phases: p.phases === 3 ? 3 : 1,
    ...(isId(p.circuit) ? { circuit: p.circuit } : {}),
  };
}

export function sanitizeCircuits(raw: unknown): Circuit[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Circuit[] = [];
  for (const entry of raw.slice(0, MAX_CIRCUITS) as unknown[]) {
    if (!entry || typeof entry !== 'object') continue;
    const c = entry as Record<string, unknown>;
    if (!isId(c.id) || out.some((o) => o.id === c.id)) continue;
    const volts = c.volts === 400 ? 400 : 230;
    out.push({
      id: c.id,
      name: typeof c.name === 'string' ? c.name.slice(0, MAX_NAME) : '',
      volts,
      curve: CURVES.find((v) => v === c.curve) ?? 'B',
      amps: BREAKERS.includes(c.amps as number) ? (c.amps as number) : 16,
      factor: finite(c.factor) ? Math.round(Math.max(MIN_FACTOR, Math.min(1, c.factor)) * 100) / 100 : 1,
      ...(cableSizes(volts)[c.cable as number] !== undefined ? { cable: c.cable as number } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

// In a link everything is in one slot: a fuse box has its circuits there, the rest what it draws
type CircuitTuple = [id: number, name: string, volts: number, curve: string, amps: number, factor: number, cable: number | null];
type DeviceTuple = [w: number, phases: number, circuit: number | null];
export type PowerTuple = DeviceTuple | CircuitTuple[];

export function encodePower(o: SceneObject): PowerTuple | null {
  if (o.circuits) {
    return o.circuits.map((c): CircuitTuple => [c.id, c.name, c.volts, c.curve, c.amps, c.factor, c.cable ?? null]);
  }
  return o.power ? [o.power.w, o.power.phases, o.power.circuit ?? null] : null;
}

/** Raw: sanitizeSceneObject drops what does not belong to the object */
export function decodePower(raw: unknown): Pick<SceneObject, 'power' | 'circuits'> {
  if (!Array.isArray(raw)) return {};
  if (Array.isArray(raw[0])) {
    const circuits = sanitizeCircuits(raw.map((t: unknown) => (Array.isArray(t) ? { id: t[0], name: t[1], volts: t[2], curve: t[3], amps: t[4], factor: t[5], cable: t[6] } : null)));
    return circuits ? { circuits } : {};
  }
  const power = sanitizePower({ w: raw[0], phases: raw[1], circuit: raw[2] });
  return power ? { power } : {};
}

/** The change of an object that draws something else, or from another circuit (`circuit: undefined` = from none) */
export function withPower(o: SceneObject, patch: Partial<DevicePower>): Pick<SceneObject, 'power'> {
  const next = sanitizePower({ ...powerOf(o), ...patch });
  const usual = usualPower(o);
  return { power: next && next.circuit === undefined && next.w === usual.w && next.phases === usual.phases ? undefined : next };
}

export function withCircuit(box: SceneObject, id: number, patch: Partial<Circuit> | null): Pick<SceneObject, 'circuits'> {
  return {
    circuits: sanitizeCircuits((box.circuits ?? []).flatMap((c) => {
      if (c.id !== id) return [c];
      // The cables of the other voltage are others
      return patch ? [{ ...c, ...(patch.volts && patch.volts !== c.volts ? { cable: undefined } : {}), ...patch }] : [];
    })),
  };
}

/** A new circuit never takes the number of a deleted one that something still has */
export function addCircuit(box: SceneObject, objects: readonly SceneObject[]): { id: number; patch: Pick<SceneObject, 'circuits'> } {
  const id = Math.max(0, ...objects.flatMap((o) => [o.power?.circuit ?? 0, ...(o.circuits ?? []).map((c) => c.id)])) + 1;
  const made: Circuit = { id, name: `Obwód ${id}`, volts: 230, curve: 'B', amps: 16, factor: 1 };
  return { id, patch: { circuits: sanitizeCircuits([...(box.circuits ?? []), made]) } };
}
export const hasRoom = (box: SceneObject): boolean => (box.circuits?.length ?? 0) < Math.min(MAX_CIRCUITS, box.fitting ? fittingType(box.fitting).count ?? 0 : 0);

export const circuitName = (c: Circuit): string => c.name.trim() || `Obwód ${c.id}`;
export const breakerName = (c: Circuit): string => `${c.volts} V, ${c.curve}${c.amps}`;

/**
 * Current of a circuit (A), as if everything had a power factor of 1. A single-phase device on a 400 V circuit loads
 * one phase only: the biggest first, each on the least loaded phase, and the fullest one counts
 */
export function currentOf(circuit: Pick<Circuit, 'volts' | 'factor'>, devices: readonly DevicePower[]): number {
  if (circuit.volts === 230) return (devices.reduce((sum, d) => sum + d.w, 0) / 230) * circuit.factor;
  const even = devices.reduce((sum, d) => sum + (d.phases === 3 ? d.w : 0), 0) / (Math.sqrt(3) * 400);
  const phases = [even, even, even];
  for (const d of devices.filter((o) => o.phases === 1).sort((a, b) => b.w - a.w)) {
    phases[phases.indexOf(Math.min(...phases))] += d.w / 230;
  }
  return Math.max(...phases) * circuit.factor;
}

export interface CircuitLoad {
  circuit: Circuit;
  box: SceneObject;
  devices: SceneObject[];
  watts: number;
  /** A */
  current: number;
  /** Of the breaker, 1 = all of it */
  part: number;
  level: 'ok' | 'tight' | 'over';
  warnings: string[];
}

export interface HallPower {
  boxes: SceneObject[];
  circuits: CircuitLoad[];
  /** Draws something and hangs on no circuit that is there */
  loose: SceneObject[];
  /** Watts of everything, and with the factors of the circuits */
  total: number;
  atOnce: number;
}

const amperes = (v: number): string => `${v.toFixed(1).replace('.', ',')}\u00a0A`;

export function hallPower(objects: readonly SceneObject[]): HallPower {
  const boxes = objects.filter(isFuseBox);
  const devices = objects.filter(canHavePower);
  const seen = new Set<number>();
  const circuits: CircuitLoad[] = [];
  for (const box of boxes) {
    for (const circuit of box.circuits ?? []) {
      if (seen.has(circuit.id)) continue;
      seen.add(circuit.id);
      const on = devices.filter((o) => o.power?.circuit === circuit.id);
      const powers = on.map(powerOf);
      const current = currentOf(circuit, powers);
      const part = current / circuit.amps;
      const warnings: string[] = [];
      if (part > 1) warnings.push(`Przeciążony: ${amperes(current)} przy bezpieczniku ${circuit.amps}\u00a0A.`);
      if (circuit.volts === 230 && powers.some((p) => p.phases === 3)) warnings.push('Urządzenie trójfazowe na obwodzie 230\u00a0V.');
      const max = circuit.cable === undefined ? undefined : CABLES[circuit.volts].max[circuit.cable];
      if (max !== undefined && circuit.amps > max) {
        warnings.push(`Przewód ${cableSizes(circuit.volts)[circuit.cable!]} za cienki: zwykle bezpiecznik do ${max}\u00a0A.`);
      }
      circuits.push({ circuit, box, devices: on, watts: powers.reduce((s, p) => s + p.w, 0), current, part, level: part > 1 ? 'over' : part >= TIGHT ? 'tight' : 'ok', warnings });
    }
  }
  const loose = devices.filter((o) => powerOf(o).w > 0 && !seen.has(o.power?.circuit ?? 0));
  const spare = loose.reduce((s, o) => s + powerOf(o).w, 0);
  return {
    boxes, circuits, loose,
    total: circuits.reduce((s, c) => s + c.watts, spare),
    atOnce: circuits.reduce((s, c) => s + c.watts * c.circuit.factor, spare),
  };
}

import { HALL, type SceneObject } from '../types';
import { countedBags, MONTHS, type RentItem, type ResultRow, type Round, type RoundResult } from './rules';

/**
 * The round lives in objects of the hall of the kind `rent`: they are shared with the room, and outlive a player who
 * leaves, as they are. Nobody sees them as objects: the planner, the collisions and saved layouts get the
 * hall without them (`withoutRent`).
 */
export const SAFE_ID = 'rent-safe';

export const isRentObject = (o: SceneObject): boolean => o.kind === 'rent';
export const rentObject = (id: string, item: RentItem): SceneObject =>
  ({ id, kind: 'rent', label: 'Czynsz', x: HALL.LENGTH / 2, z: HALL.WIDTH / 2, rotationY: 0, rent: item });

export const rentItemsOf = (objects: readonly SceneObject[]): RentItem[] => objects.flatMap((o) => (o.rent ? [o.rent] : []));

export const withoutRent = (objects: SceneObject[]): SceneObject[] =>
  objects.some(isRentObject) ? objects.filter((o) => !isRentObject(o)) : objects;

/** Cars standing in the hall as part of the rent of the round that is on */
export function handedOverIds(objects: readonly SceneObject[]): Set<string> {
  const items = rentItemsOf(objects);
  const safe = items.find((i) => i.t === 'safe');
  const round = safe?.t === 'safe' ? safe.round : null;
  return new Set(round ? countedBags(items, round.id).flatMap((b) => (b.car ? [b.car.id] : [])) : []);
}

/** What belongs to the round: its objects and the cars handed over */
export function roundObjects(objects: readonly SceneObject[]): SceneObject[] {
  const cars = handedOverIds(objects);
  return objects.filter((o) => isRentObject(o) || cars.has(o.id));
}

/** The round is off, without a result and so without a penalty. The month of the hall stays */
export function cancelRound(objects: SceneObject[]): SceneObject[] {
  const safe = objects.find((o) => o.id === SAFE_ID)?.rent;
  if (safe?.t !== 'safe' || !safe.round) return objects;
  const gone = new Set(roundObjects(objects).map((o) => o.id));
  return [...objects.filter((o) => !gone.has(o.id)), rentObject(SAFE_ID, { ...safe, round: null, result: null })];
}

/** A whole new layout is put in place of the current one: the round and its cars stay */
export function keepRent(next: SceneObject[], current: readonly SceneObject[]): SceneObject[] {
  const kept = roundObjects(current);
  const ids = new Set(kept.map((o) => o.id));
  return [...next.filter((o) => !isRentObject(o) && !ids.has(o.id)), ...kept];
}

// --- Data from the room and from storage ----------------------------------------------------------

type Raw = Record<string, unknown>;
const MAX_PLAYERS = 16;
const MAX_KINDS = 30;
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 80): string => (typeof v === 'string' ? v.slice(0, max) : '');
const sum = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1e9, Math.round(v))) : 0);
const texts = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.slice(0, max).map((s) => text(s)).filter(Boolean) : []);
const month = (v: unknown): number => Math.min(MONTHS.length * 20, sum(v));

function readRound(raw: unknown): Round | null {
  if (!isRaw(raw) || !text(raw.id)) return null;
  const { startsAt, endsAt } = raw;
  if (typeof startsAt !== 'number' || typeof endsAt !== 'number' || !Number.isFinite(startsAt) || !Number.isFinite(endsAt)) return null;
  return { id: text(raw.id), month: month(raw.month), rent: sum(raw.rent), startsAt, endsAt, startPeers: texts(raw.startPeers, MAX_PLAYERS) };
}

function readResult(raw: unknown): RoundResult | null {
  if (!isRaw(raw) || !text(raw.round)) return null;
  const rows = (Array.isArray(raw.rows) ? raw.rows : []).filter(isRaw).slice(0, MAX_PLAYERS * 2).map((r): ResultRow => ({
    player: text(r.player), name: text(r.name, 30), given: sum(r.given), cash: sum(r.cash), cars: texts(r.cars, MAX_KINDS), banked: sum(r.banked),
  }));
  return {
    round: text(raw.round), endedAt: typeof raw.endedAt === 'number' && Number.isFinite(raw.endedAt) ? raw.endedAt : 0,
    month: month(raw.month), rent: sum(raw.rent), total: sum(raw.total), won: raw.won === true, rows,
    present: texts(raw.present, MAX_PLAYERS), bailiff: text(raw.bailiff) || null,
  };
}

export function sanitizeRentItem(raw: unknown): RentItem | null {
  if (!isRaw(raw)) return null;
  if (raw.t === 'safe') {
    return {
      t: 'safe', round: readRound(raw.round), result: readResult(raw.result),
      ...(typeof raw.month === 'number' ? { month: month(raw.month) } : {}),
    };
  }
  const [round, player, name] = [text(raw.round), text(raw.player), text(raw.name, 30)];
  if (!round || !player) return null;
  if (raw.t === 'slip') return { t: 'slip', round, player, peer: text(raw.peer), name, start: raw.start === true, banked: sum(raw.banked) };
  if (raw.t !== 'bag') return null;
  const car = isRaw(raw.car) && text(raw.car.id) && text(raw.car.kind) ? { id: text(raw.car.id), kind: text(raw.car.kind) } : null;
  return { t: 'bag', round, player, name, amount: sum(raw.amount), car };
}

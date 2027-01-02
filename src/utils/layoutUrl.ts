import {
  CATALOG,
  isRackKind, sanitizeStretch, type Stretch,
  isWidthConfigurableKind,
  LIFT_SPECS,
  ObjectKind,
  RACK_SPECS,
  SceneObject,
  WIDTH_SPECS,
} from '../types';
import { sanitizeFitting } from '../installations/fitting';
import { sanitizeRun, type RunPoint } from '../installations/run';
import { decodePower, encodePower, type PowerTuple } from '../planner/power';
import { decodePalletRack, encodePalletRack, type PalletRackTuple } from '../planner/palletRack';
import type { PartState } from '../assembly/partList';
import { hasRoof } from '../roof/roof';
import { isBannerId } from '../haliniarstwo/banners';
import { sanitizeFlagDesign } from '../haliniarstwo/flagData';
import { decodeTuningTuple, encodeTuningTuple, TuningTuple } from './carTuning';

export interface SavedLayoutPayload {
  version: 1;
  savedAt: string;
  liftHeight: number;
  objects: SceneObject[];
}

/** Bogdan's trailer: hitch, load, flip, angle, x, z, rotY, type */
type TrailerTuple = [string | null, string | null, 0 | 1, number, number, number, number, number?];

/** A car from the used-car lot: faults, history, paid */
type PastTuple = [number, number, number];

/** A car found in a barn: place, step, day */
type BarnTuple = [number, number, number];

/** A duct, pipe or cable: type, size, points */
type RunTuple = [number, number, RunPoint[]];

/** A vent, fan, socket, fuse box or hole: type, height, width of the duct, width and height of the hole */
type FittingTuple = [number, number, (number | null)?, number?, number?];

/** A garage's own flag: text, font, text colour, background, pattern */
type FlagTuple = [string, string, string, string, string];

/** One object. New slots only at the end: old links lack them */
type ObjectTuple = [
  id: string, kind: ObjectKind, label: string, x: number, z: number, rotDeg: number,
  color?: string | null, customHeight?: number | null, shelfLevels?: number | null, customWidth?: number | null,
  tuning?: TuningTuple | null, trailer?: TrailerTuple | null, liftHeight?: number | null,
  fuel?: number | null, past?: PastTuple | null, barn?: BarnTuple | null, parts?: PartState[] | null,
  run?: RunTuple | null, fitting?: FittingTuple | null, stretch?: Stretch | number | null, locked?: 1 | null,
  power?: PowerTuple | null, rack?: PalletRackTuple | null, roof?: 0 | 1 | null,
  customFlag?: FlagTuple | null, bannerId?: string | null,
];

/** Compact tuple format for sharing layout inside URL query param (?layout=...) */
interface CompactUrlPayload {
  v: 1;
  /** Height shared by all lifts in old links; now 0, each lift has its own in its tuple */
  l: number;
  o: ObjectTuple[];
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm + '='.repeat((4 - (norm.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/** Build a shareable URL containing the full current hall layout in ?layout=... */
export function buildShareableLayoutUrl(
  objects: SceneObject[]
): string {
  const compact: CompactUrlPayload = {
    v: 1,
    l: 0,
    o: objects.map((obj) => {
      const tuple: ObjectTuple = [
        obj.id,
        obj.kind,
        obj.label,
        Math.round(obj.x * 100) / 100,
        Math.round(obj.z * 100) / 100,
        Math.round(((obj.rotationY * 180) / Math.PI) * 10) / 10,
        obj.color,
      ];
      if (
        obj.customHeight !== undefined ||
        obj.shelfLevels !== undefined ||
        obj.customWidth !== undefined ||
        obj.tuning ||
        obj.trailer
      ) {
        // null (not undefined) so JSON keeps the positions when only the tuning slot is used
        tuple.push(
          obj.customHeight !== undefined ? Math.round(obj.customHeight * 100) / 100 : null,
          obj.shelfLevels ?? null,
          obj.customWidth !== undefined ? Math.round(obj.customWidth * 100) / 100 : null
        );
      }
      if (obj.tuning) {
        if (tuple.length === 6) tuple.push(null);
        tuple.push(encodeTuningTuple(obj.tuning));
      }
      if (obj.trailer) {
        const t = obj.trailer;
        const r = (v: number) => Math.round(v * 1000) / 1000;
        if (!obj.tuning) tuple.push(null);
        tuple.push([t.hitch, t.load, t.flip ? 1 : 0, r(t.angle), r(t.x), r(t.z), r(t.rotY), t.type ?? 0]);
      }
      if (obj.kind === 'ravaglioli_kps32') {
        while (tuple.length < 12) tuple.push(null);
        tuple.push(Math.round((obj.liftHeight ?? 0) * 100) / 100);
      }
      if (obj.fuel !== undefined) {
        while (tuple.length < 13) tuple.push(null);
        tuple.push(Math.round(obj.fuel * 10) / 10);
      }
      if (obj.past) {
        while (tuple.length < 14) tuple.push(null);
        tuple.push([obj.past.faults, obj.past.history, obj.past.paid]);
      }
      if (obj.barn) {
        while (tuple.length < 15) tuple.push(null);
        tuple.push([obj.barn.place, obj.barn.step, obj.barn.day]);
      }
      if (obj.parts) {
        while (tuple.length < 16) tuple.push(null);
        tuple.push(obj.parts);
      }
      if (obj.run) {
        while (tuple.length < 17) tuple.push(null);
        tuple.push([obj.run.type, obj.run.size, obj.run.points]);
      }
      if (obj.fitting) {
        while (tuple.length < 18) tuple.push(null);
        const { type, y, duct, w, h } = obj.fitting;
        if (w !== undefined && h !== undefined) tuple.push([type, y, duct ?? null, w, h]);
        else tuple.push(duct === undefined ? [type, y] : [type, y, duct]);
      }
      if (obj.stretch) {
        while (tuple.length < 19) tuple.push(null);
        tuple.push(obj.stretch);
      }
      if (obj.locked) {
        while (tuple.length < 20) tuple.push(null);
        tuple.push(1);
      }
      const power = encodePower(obj);
      if (power) {
        while (tuple.length < 21) tuple.push(null);
        tuple.push(power);
      }
      if (obj.rack) {
        while (tuple.length < 22) tuple.push(null);
        tuple.push(encodePalletRack(obj.rack));
      }
      if (obj.roof) {
        while (tuple.length < 23) tuple.push(null);
        tuple.push(obj.roof === 'open' ? 1 : 0);
      }
      if (obj.customFlag) {
        while (tuple.length < 24) tuple.push(null);
        const f = obj.customFlag;
        tuple.push([f.text, f.fontId, f.textColor, f.bgColor, f.patternId]);
      }
      if (obj.bannerId) {
        while (tuple.length < 25) tuple.push(null);
        tuple.push(obj.bannerId);
      }
      return tuple;
    }),
  };
  const encoded = toBase64Url(JSON.stringify(compact));
  const url = new URL(window.location.href);
  url.searchParams.set('layout', encoded);
  return url.toString();
}

/** Parse ?layout=... from current browser URL if present and valid */
export function parseLayoutFromUrl(): { objects: SceneObject[]; liftHeight: number } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('layout');
    if (!raw) return null;

    const json = fromBase64Url(raw);
    const parsed = JSON.parse(json) as Partial<CompactUrlPayload>;
    if (!Array.isArray(parsed.o) || parsed.o.length === 0) return null;

    const objects: SceneObject[] = [];
    for (const entry of parsed.o) {
      if (!Array.isArray(entry) || entry.length < 6) continue;
      const [id, kind, label, x, z, rotDeg, color, customHeight, shelfLevels, customWidth, tuningTuple, trailerTuple, liftHeight, fuel, past, barn, parts, runTuple, fittingTuple, stretchSlot, lockedSlot, powerSlot, rackSlot, roofSlot, flagSlot, bannerSlot] = entry;
      if (!(kind in CATALOG)) continue;
      const objKind = kind as ObjectKind;
      const run = objKind === 'installation' && Array.isArray(runTuple)
        ? sanitizeRun({ type: runTuple[0], size: runTuple[1], points: runTuple[2] })
        : null;
      const fitting = objKind === 'installation' && Array.isArray(fittingTuple)
        ? sanitizeFitting({ type: fittingTuple[0], y: fittingTuple[1], duct: fittingTuple[2], w: fittingTuple[3], h: fittingTuple[4] })
        : null;
      const parsedHeight =
        isRackKind(objKind) && typeof customHeight === 'number' && !Number.isNaN(customHeight)
          ? Math.max(RACK_SPECS.MIN_HEIGHT, Math.min(RACK_SPECS.MAX_HEIGHT, customHeight))
          : undefined;
      const parsedLevels =
        isRackKind(objKind) && typeof shelfLevels === 'number' && !Number.isNaN(shelfLevels)
          ? Math.max(RACK_SPECS.MIN_LEVELS, Math.min(RACK_SPECS.MAX_LEVELS, Math.round(shelfLevels)))
          : undefined;
      const parsedWidth =
        isWidthConfigurableKind(objKind) && typeof customWidth === 'number' && !Number.isNaN(customWidth)
          ? Math.max(WIDTH_SPECS.MIN_WIDTH, Math.min(WIDTH_SPECS.MAX_WIDTH, customWidth))
          : undefined;
      const rack = objKind === 'pallet_rack' ? decodePalletRack(rackSlot) : undefined;
      const stretch = sanitizeStretch(objKind, stretchSlot);
      const isFlag = objKind === 'halina_banner';
      const customFlag = isFlag && Array.isArray(flagSlot)
        ? sanitizeFlagDesign({ text: flagSlot[0], fontId: flagSlot[1], textColor: flagSlot[2], bgColor: flagSlot[3], patternId: flagSlot[4] })
        : undefined;
      objects.push({
        id: String(id),
        kind: objKind,
        label: String(label),
        x: Number(x) || 0,
        z: Number(z) || 0,
        rotationY: ((Number(rotDeg) || 0) * Math.PI) / 180,
        color: typeof color === 'string' ? color : undefined,
        ...(parsedHeight !== undefined ? { customHeight: parsedHeight } : {}),
        ...(parsedLevels !== undefined ? { shelfLevels: parsedLevels } : {}),
        ...(parsedWidth !== undefined ? { customWidth: parsedWidth } : {}),
        ...(stretch ? { stretch } : {}),
        ...(lockedSlot === 1 ? { locked: true as const } : {}),
        ...(rack ? { rack } : {}),
        ...(run ? { run } : {}),
        ...(fitting ? { fitting } : {}),
        ...decodePower(powerSlot),
        ...(customFlag ? { customFlag } : {}),
        ...(isFlag && isBannerId(bannerSlot) ? { bannerId: bannerSlot } : {}),
      });
      if (CATALOG[objKind].category === 'car') {
        const tuning = decodeTuningTuple(tuningTuple, String(id));
        if (tuning) objects[objects.length - 1].tuning = tuning;
        if (hasRoof(objKind) && (roofSlot === 0 || roofSlot === 1)) objects[objects.length - 1].roof = roofSlot ? 'open' : 'closed';
        if (typeof fuel === 'number') objects[objects.length - 1].fuel = fuel;
        // Checked by the caller, as the trailer below
        if (Array.isArray(past)) objects[objects.length - 1].past = { faults: past[0], history: past[1], paid: past[2] };
        if (Array.isArray(barn)) objects[objects.length - 1].barn = { place: barn[0], step: barn[1], day: barn[2] };
        if (Array.isArray(parts)) objects[objects.length - 1].parts = parts;
      }
      if (objKind === 'ravaglioli_kps32' && typeof liftHeight === 'number') {
        objects[objects.length - 1].liftHeight = liftHeight;
      }
      if (Array.isArray(trailerTuple)) {
        // Raw: the caller runs the layout through sanitizeLayoutPayload
        const [hitch, load, flip, angle, tx, tz, rotY, type] = trailerTuple;
        objects[objects.length - 1].trailer = { hitch, load, flip: flip === 1, angle, x: tx, z: tz, rotY, type, rev: 1 };
      }
    }

    if (objects.length === 0) return null;
    const liftHeight =
      typeof parsed.l === 'number'
        ? Math.max(0, Math.min(LIFT_SPECS.MAX_LIFT_HEIGHT, parsed.l))
        : 0;

    return { objects, liftHeight };
  } catch {
    return null;
  }
}

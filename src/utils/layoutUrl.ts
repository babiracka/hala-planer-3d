import {
  CATALOG,
  isRackKind,
  isWidthConfigurableKind,
  LIFT_SPECS,
  ObjectKind,
  RACK_SPECS,
  SceneObject,
  WIDTH_SPECS,
} from '../types';

export interface SavedLayoutPayload {
  version: 1;
  savedAt: string;
  liftHeight: number;
  objects: SceneObject[];
}

/** Compact tuple format for sharing layout inside URL query param (?layout=...) */
interface CompactUrlPayload {
  v: 1;
  l: number; // liftHeight
  o: Array<[string, ObjectKind, string, number, number, number, string?, number?, number?, number?]>;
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
  objects: SceneObject[],
  liftHeight: number
): string {
  const compact: CompactUrlPayload = {
    v: 1,
    l: Math.round(liftHeight * 100) / 100,
    o: objects.map((obj) => {
      const tuple: [string, ObjectKind, string, number, number, number, string?, number?, number?, number?] = [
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
        obj.customWidth !== undefined
      ) {
        tuple.push(
          obj.customHeight !== undefined ? Math.round(obj.customHeight * 100) / 100 : undefined,
          obj.shelfLevels,
          obj.customWidth !== undefined ? Math.round(obj.customWidth * 100) / 100 : undefined
        );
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
      const [id, kind, label, x, z, rotDeg, color, customHeight, shelfLevels, customWidth] = entry;
      if (!(kind in CATALOG)) continue;
      const objKind = kind as ObjectKind;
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
      });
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

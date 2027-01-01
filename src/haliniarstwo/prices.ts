import { CATALOG, type ObjectKind } from '../types';
import type { PropertyKind } from './properties';

/** Whether an item of this kind can be placed in the given property tier */
export function canPlaceInProperty(kind: ObjectKind, propKind: PropertyKind): { ok: boolean; reason?: string } {
  const spec = CATALOG[kind];
  if (!spec) return { ok: false, reason: 'Nieznany obiekt' };
  if (spec.category === 'car') return { ok: true };
  if (propKind === 'parking') {
    return { ok: false, reason: 'Na parkingu nie postawisz mebli ani flag — wynajmij blaszak lub halę!' };
  }
  if (spec.category === 'lift' && propKind === 'blaszak') {
    return { ok: false, reason: 'Podnośnik wymaga pełnej hali — w blaszaku się nie zmieści!' };
  }
  return { ok: true };
}

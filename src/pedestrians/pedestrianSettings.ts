/** People in the streets on / off. Everybody has their own, also in a room, so everybody decides for themselves */
const STORAGE_KEY = 'planer_hali_piesi_v1';

let on = true;
try { on = localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { /* private mode */ }
const listeners = new Set<() => void>();

export const arePedestriansOn = (): boolean => on;
export function setPedestriansOn(next: boolean): void {
  on = next;
  try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off'); } catch { /* for this session only */ }
  listeners.forEach((fn) => fn());
}
export function subscribePedestrians(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

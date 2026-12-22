/** Short messages from the driving loop to `CityHud`, without re-rendering the app */
let text: string | null = null;
let timer = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

export function showCityNotice(message: string): void {
  text = message;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => { text = null; emit(); }, 2600);
  emit();
}
export const getCityNotice = (): string | null => text;
export function subscribeCityNotice(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

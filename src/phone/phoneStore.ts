import { useSyncExternalStore } from 'react';

/** Is the phone out of the pocket, on which screen, and may it make a sound */
export type Screen = 'chat' | 'todo' | 'calendar' | 'league' | 'contacts';
interface PhoneView { open: boolean; screen: Screen; muted: boolean }

const KEY = 'planer_hali_telefon_v1';
const readMuted = (): boolean => { try { return localStorage.getItem(KEY) === 'cisza'; } catch { return false; } };

let view: PhoneView = { open: false, screen: 'todo', muted: readMuted() };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const getPhone = (): PhoneView => view;
export const usePhone = (): PhoneView => useSyncExternalStore(subscribe, getPhone);
export const usePhoneOpen = (): boolean => useSyncExternalStore(subscribe, () => view.open);

export function setPhone(next: Partial<PhoneView>): void {
  if (next.muted !== undefined && next.muted !== view.muted) {
    try { localStorage.setItem(KEY, next.muted ? 'cisza' : ''); } catch { /* for this session only */ }
  }
  view = { ...view, ...next };
  listeners.forEach((fn) => fn());
}

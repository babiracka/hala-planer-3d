import { useSyncExternalStore } from 'react';

/** Is the phone out of the pocket, on which screen, and may it make a sound */
export type Screen = 'chat' | 'todo' | 'calendar' | 'garages' | 'league' | 'contacts';
export type PhoneSubView = 'map' | 'wallet' | 'photo';
interface PhoneView { open: boolean; screen: Screen; muted: boolean; reopenAfter: PhoneSubView | null }

const KEY = 'planer_hali_telefon_v1';
const readMuted = (): boolean => { try { return localStorage.getItem(KEY) === 'cisza'; } catch { return false; } };

let view: PhoneView = { open: false, screen: 'todo', muted: readMuted(), reopenAfter: null };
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

/** Hide the phone temporarily while Map / Wallet / Photo is open, so closing it restores the phone */
export function suspendPhoneFor(sub: PhoneSubView): void {
  setPhone({ open: false, reopenAfter: sub });
}

/** Re-open the phone if it was suspended for this sub-view */
export function resumePhoneFrom(sub: PhoneSubView): void {
  if (view.reopenAfter === sub) {
    setPhone({ open: true, reopenAfter: null });
  }
}

import { useLayoutEffect, useRef, type RefObject } from 'react';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { acquireUiModal } from '../utils/uiModal';
import type { Screen } from './phoneStore';

export const PHONE_KEY = 'Tab';
const ORDER: readonly Screen[] = isHaliniarstwoOn() ? ['chat', 'todo', 'garages', 'league', 'contacts'] : ['chat', 'todo', 'league', 'contacts'];
const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * As under the big map: the world goes on, but the keys belong to the phone. A layout effect, so that closing the
 * phone lets go of them at once and another screen can take over in the same click.
 */
export function usePhoneKeys(screen: Screen, onScreen: (s: Screen) => void, onClose: () => void): RefObject<HTMLDivElement> {
  const panel = useRef<HTMLDivElement>(null);
  const live = useRef({ screen, onScreen, onClose });
  live.current = { screen, onScreen, onClose };
  useLayoutEffect(() => {
    const release = acquireUiModal();
    const lockedOn = document.pointerLockElement;
    if (lockedOn) document.exitPointerLock?.();
    resetMobileDriveInput();
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const { screen: now, onScreen: show, onClose: close } = live.current;
      const on = document.activeElement;
      const typing = on instanceof HTMLInputElement;
      if (e.code === PHONE_KEY || e.code === 'Escape') {
        if (!e.repeat) close();
        // Back to looking around without another click (Esc means "give me the cursor")
        if (e.code === PHONE_KEY && lockedOn?.isConnected) {
          const again = lockedOn.requestPointerLock?.() as unknown as Promise<void> | undefined;
          again?.catch?.(() => {});
        }
      } else if (typing) {
        // The field gets its letters, the game below does not. Enter is dealt with by the form
        e.stopImmediatePropagation();
        return;
      } else if (e.ctrlKey || e.metaKey || e.altKey || e.code === 'KeyV') return; // browser shortcuts, push-to-talk
      else if (e.code === 'KeyQ' || e.code === 'KeyE') {
        if (!e.repeat) show(ORDER[(ORDER.indexOf(now) + (e.code === 'KeyE' ? 1 : ORDER.length - 1)) % ORDER.length]);
      } else if (STEP[e.code]) {
        const all = [...(panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        const at = all.indexOf(on as HTMLButtonElement);
        all[at < 0 ? 0 : (at + STEP[e.code] + all.length) % all.length]?.focus();
      } else if (e.code === 'Enter' || e.code === 'Space') {
        e.stopImmediatePropagation();
        // The pad's A: a real Enter clicks by itself
        if (!e.isTrusted && on instanceof HTMLButtonElement && panel.current?.contains(on)) on.click();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      release();
    };
  }, []);
  return panel;
}

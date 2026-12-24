import { useEffect, useRef, type RefObject } from 'react';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { acquireUiModal } from '../utils/uiModal';

/** A panel over the game: it owns the keys, arrows go through its buttons, Esc closes it. The pad works the same way */
export function useModalPanel(onClose: () => void): RefObject<HTMLDivElement> {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const release = acquireUiModal();
    if (document.pointerLockElement) document.exitPointerLock?.();
    resetMobileDriveInput();
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.code];
      const on = document.activeElement;
      if (e.code === 'Escape') close.current();
      else if (step) {
        const all = [...(panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        const at = all.indexOf(on as HTMLButtonElement);
        all[at < 0 ? 0 : (at + step + all.length) % all.length]?.focus();
      } else if (e.code === 'Enter' && !e.isTrusted) {
        // The pad's A: a real Enter clicks by itself
        if (on instanceof HTMLButtonElement && panel.current?.contains(on)) on.click();
      } else return;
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

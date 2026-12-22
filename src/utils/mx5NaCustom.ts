import { requestShadowMapUpdate } from './renderControl';

// === GLOBAL POP-UP HEADLIGHTS STATE (TOGGLED BY KEY '1': CLICK ON, CLICK OFF) ===
let popupHeadlightsOpen = false;
let keyListenerAttached = false;

function ensureKeyListener(): void {
  if (keyListenerAttached || typeof window === 'undefined') return;
  keyListenerAttached = true;
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Digit1' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    popupHeadlightsOpen = !popupHeadlightsOpen;
    requestShadowMapUpdate(2);
  });
}

export function isPopupHeadlightsOpen(): boolean {
  ensureKeyListener();
  return popupHeadlightsOpen;
}

export function togglePopupHeadlights(): void {
  ensureKeyListener();
  popupHeadlightsOpen = !popupHeadlightsOpen;
  requestShadowMapUpdate(2);
}

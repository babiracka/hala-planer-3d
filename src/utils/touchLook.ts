const TOUCH_SPEED = 0.005; // rad/px

/** Dragging one finger over `dom` while `active()`; `onLook` gets the turn (rad, + = right / down) */
export function attachTouchLook(
  dom: HTMLElement, active: () => boolean, onLook: (dx: number, dy: number) => void
): () => void {
  let id: number | null = null;
  let x = 0;
  let y = 0;
  const onStart = (e: TouchEvent) => {
    if (!active() || id !== null) return;
    const t = e.changedTouches[0];
    id = t.identifier;
    x = t.clientX;
    y = t.clientY;
  };
  const onMove = (e: TouchEvent) => {
    if (!active()) return;
    e.preventDefault(); // no page scroll or zoom
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier !== id) continue;
      // The view follows the finger, like dragging with the mouse
      onLook((t.clientX - x) * TOUCH_SPEED, (t.clientY - y) * TOUCH_SPEED);
      x = t.clientX;
      y = t.clientY;
    }
  };
  const onEnd = (e: TouchEvent) => {
    if (Array.from(e.changedTouches).some((t) => t.identifier === id)) id = null;
  };
  dom.addEventListener('touchstart', onStart, { passive: true });
  dom.addEventListener('touchmove', onMove, { passive: false });
  dom.addEventListener('touchend', onEnd);
  dom.addEventListener('touchcancel', onEnd);
  return () => {
    dom.removeEventListener('touchstart', onStart);
    dom.removeEventListener('touchmove', onMove);
    dom.removeEventListener('touchend', onEnd);
    dom.removeEventListener('touchcancel', onEnd);
  };
}

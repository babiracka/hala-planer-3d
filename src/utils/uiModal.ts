/**
 * Global "a modal UI owns the keyboard" flag. While set, scene / planner shortcuts and
 * walking / driving keys must be ignored (the workshop menu uses arrows, WASD, Enter, Esc).
 */
let modalDepth = 0;

export function isUiModalOpen(): boolean {
  return modalDepth > 0;
}

/** Marks a modal as open; returns the release function (idempotent). */
export function acquireUiModal(): () => void {
  modalDepth++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    modalDepth = Math.max(0, modalDepth - 1);
  };
}

/** The key went into a text field: shortcuts leave it alone */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable));
}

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

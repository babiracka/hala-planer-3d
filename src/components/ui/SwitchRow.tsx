import React from 'react';

/** A setting that is on or off */
export const SwitchRow: React.FC<{ label: string; hint?: string; on: boolean; disabled?: boolean; onToggle: () => void }> = ({
  label,
  hint,
  on,
  disabled,
  onToggle,
}) => (
  <button
    type="button"
    role="switch"
    className="switch-row"
    aria-checked={on}
    disabled={disabled}
    onClick={(e) => {
      // After a click of the mouse the space bar belongs to the game again
      if (e.detail > 0) e.currentTarget.blur();
      onToggle();
    }}
  >
    <span>
      {label}
      {hint && <small>{hint}</small>}
    </span>
    <i />
  </button>
);

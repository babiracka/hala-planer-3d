import React from 'react';
import { usePadHints } from '../../utils/gamepad';
import { LiftButton, useLiftBusyWith, useLiftHeight } from '../../utils/liftMotion';

const ACTION: Record<LiftButton, string> = {
  up: 'podnosić',
  down: 'opuszczać',
  stop: 'zatrzymać',
};

const TOUCH = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false);

/** Walkthrough: what the lift button under the crosshair does */
export const LiftHint: React.FC<{ liftId: string; button: LiftButton }> = ({ liftId, button }) => {
  const height = useLiftHeight(liftId);
  const busy = useLiftBusyWith(liftId) !== null;
  const padHints = usePadHints();
  const verb = button === 'stop' ? 'Naciśnij' : 'Przytrzymaj';
  return (
    <div className="prompt lift-hint">
      <strong>Podnośnik {height.toFixed(2)} m</strong>
      <span>
        {busy && button !== 'stop' ? (
          'Steruje nim teraz inny gracz'
        ) : (
          <>
            {verb}
            {padHints ? (
              <>
                {' '}
                <kbd>Y</kbd>
              </>
            ) : TOUCH ? (
              ' przycisk'
            ) : (
              <>
                {' '}
                <kbd>E</kbd> lub przycisk myszy
              </>
            )}
            , żeby {ACTION[button]}
          </>
        )}
      </span>
    </div>
  );
};

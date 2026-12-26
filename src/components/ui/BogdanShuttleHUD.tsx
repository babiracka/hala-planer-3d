import React, { useEffect, useState } from 'react';
import { FastForward, Flag, Truck, X } from 'lucide-react';
import { usePadHints } from '../../utils/gamepad';
import { INTERACT, useInteract } from '../../utils/interact';
import { isTyping, isUiModalOpen } from '../../utils/uiModal';
import {
  BogdanShuttleSnapshot,
  dismissBogdanPrompt,
  getBogdanShuttleSnapshot,
  skipBogdanDriveToTrack,
  startBogdanShuttle,
  subscribeBogdanShuttle,
} from '../../utils/bogdanShuttle';

interface BogdanShuttleHUDProps {
  active: boolean;
}

/**
 * Floating HUD prompt & ride status for Bogdan's BMW F11 + trailer shuttle to Tor Krzywa.
 */
export const BogdanShuttleHUD: React.FC<BogdanShuttleHUDProps> = React.memo(({ active }) => {
  const [state, setState] = useState<BogdanShuttleSnapshot>(getBogdanShuttleSnapshot);
  const padHints = usePadHints();

  useEffect(() => {
    setState(getBogdanShuttleSnapshot());
    return subscribeBogdanShuttle(setState);
  }, []);

  useInteract('bogdan', INTERACT.question, active && state.phase === 'prompt' ? startBogdanShuttle : null);
  // Besides E: [G] to accept "Jedź na Krzywą" while driving with pointer-lock
  useEffect(() => {
    if (!active || state.phase !== 'prompt') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen() || isTyping(e.target)) return;
      if (e.code === 'KeyG' || e.code === 'Enter') {
        e.preventDefault();
        // G is the cruise control too
        e.stopImmediatePropagation();
        startBogdanShuttle();
      } else if (e.code === 'KeyN' || e.code === 'Escape') {
        dismissBogdanPrompt();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, state.phase]);

  if (!active || state.phase === 'idle') return null;

  if (state.phase === 'prompt') {
    return (
      <div className="track-timer-overlay" role="dialog" aria-label="Laweta Bogdana">
        <div className="track-timer-prompt">
          <div className="track-timer-prompt-head">
            <Truck size={18} className="track-timer-icon-amber" />
            <div>
              <div className="track-timer-title">Laweta Bogdana (BMW F11)</div>
              <div className="track-timer-sub">Zawieźć auto na Tor Krzywa? Możesz też sam wjechać po najazdach.</div>
            </div>
          </div>
          <div className="track-timer-prompt-actions">
            <button className="btn-emerald small" onClick={startBogdanShuttle}>
              <Flag size={13} />
              <span>Jedź na Krzywą</span> <kbd>{padHints ? '✚↑' : 'E'}</kbd>
            </button>
            <button className="btn-secondary small" onClick={dismissBogdanPrompt}>
              <X size={13} />
              <span>Nie</span> <kbd>{padHints ? '✚↓' : 'N'}</kbd>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const label =
    state.phase === 'loading'
      ? 'Wjeżdżanie na lawetę Bogdana…'
      : state.phase === 'departing'
        ? 'Autostradą A4 na Tor Krzywa…'
        : `Bogdan rusza na Tor Krzywa… (${Math.round(state.progress * 100)}%)`;

  return (
    <div className="track-timer-overlay">
      <div className="track-timer-bar armed">
        <Truck size={16} className="track-timer-icon-amber" />
        <span className="track-timer-armed-text">
          <strong>Bogdan</strong> {label}
        </span>
        {state.phase === 'driving_to_track' && (
          <button
            className="btn-secondary small"
            onClick={skipBogdanDriveToTrack}
            title="Przeskocz od razu pod wjazd na Tor Krzywa"
          >
            <FastForward size={13} />
            <span>Pomiń{padHints ? ' [✚↑]' : ''}</span>
          </button>
        )}
      </div>
    </div>
  );
});

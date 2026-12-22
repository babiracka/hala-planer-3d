import React, { useEffect, useState } from 'react';
import { FastForward, Flag, Truck, X } from 'lucide-react';
import { usePadHints } from '../../utils/gamepad';
import { requestPoznanTrip } from '../../utils/poznanTravel';
import {
  BogdanShuttleSnapshot,
  dismissBogdanPrompt,
  getBogdanShuttleSnapshot,
  skipBogdanDriveToTrack,
  startBogdanShuttle,
  subscribeBogdanShuttle,
} from '../../utils/bogdanShuttle';

function goToPoznan(): void {
  dismissBogdanPrompt();
  requestPoznanTrip('track');
}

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

  // Keyboard shortcut [G] to accept "Jedź na Krzywą" while driving with pointer-lock
  useEffect(() => {
    if (!active || state.phase !== 'prompt') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyG' || e.code === 'Enter') {
        e.preventDefault();
        startBogdanShuttle();
      } else if (e.code === 'KeyP') {
        goToPoznan();
      } else if (e.code === 'KeyN' || e.code === 'Escape') {
        dismissBogdanPrompt();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, state.phase]);

  if (!active || state.phase === 'idle' || state.phase === 'returning') return null;

  if (state.phase === 'prompt') {
    return (
      <div className="track-timer-overlay" role="dialog" aria-label="Laweta Bogdana">
        <div className="track-timer-prompt">
          <div className="track-timer-prompt-head">
            <Truck size={18} className="track-timer-icon-amber" />
            <div>
              <div className="track-timer-title">Laweta Bogdana (BMW F11)</div>
              <div className="track-timer-sub">Na który tor jedziemy?</div>
            </div>
          </div>
          <div className="track-timer-prompt-actions">
            <button className="btn-emerald small" onClick={startBogdanShuttle}>
              <Flag size={13} />
              <span>Jedź na Krzywą [{padHints ? '✚↑' : 'G'}]</span>
            </button>
            <button className="btn-emerald small" onClick={goToPoznan}>
              <Flag size={13} />
              <span>Tor Poznań [{padHints ? '✚→' : 'P'}]</span>
            </button>
            <button className="btn-secondary small" onClick={dismissBogdanPrompt}>
              <X size={13} />
              <span>Nie [{padHints ? '✚↓' : 'N'}]</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const label =
    state.phase === 'loading'
      ? 'Wjeżdżanie na lawetę Bogdana…'
      : state.phase === 'unloading'
        ? 'Zjeżdżanie z lawety przy wjeździe na Tor Krzywa…'
        : `Bogdan wiezie Cię na Tor Krzywa… (${Math.round(state.progress * 100)}%)`;

  return (
    <div className="track-timer-overlay">
      <div className="track-timer-bar armed">
        <Truck size={16} className="track-timer-icon-amber" />
        <span className="track-timer-armed-text">
          <strong>Bogdan</strong> • {label}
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

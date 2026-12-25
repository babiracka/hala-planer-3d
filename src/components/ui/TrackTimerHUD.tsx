import React, { useEffect, useState } from 'react';
import { Flag, Play, Square, Timer, Trophy, X } from 'lucide-react';
import { usePadHints } from '../../utils/gamepad';
import { INTERACT, useInteract } from '../../utils/interact';
import { isTyping, isUiModalOpen } from '../../utils/uiModal';
import { LapSplitsStrip } from './LapSplitsStrip';
import {
  acceptTrackTimer,
  dismissTrackTimerPrompt,
  formatLapTime,
  getTrackTimerSnapshot,
  resetTrackTimer,
  subscribeTrackTimer,
  TrackTimerSnapshot,
} from '../../utils/trackTimer';

interface TrackTimerHUDProps {
  active: boolean;
}

/**
 * Floating motorsport HUD for Tor Krzywa lap timing:
 * - Prompts when entering the red-white cone entry chute (Enter / click to start, N / click to skip)
 * - Shows armed banner until entering the roundabout
 * - Shows live lap stopwatch, lap number, last lap & best lap while running
 */
export const TrackTimerHUD: React.FC<TrackTimerHUDProps> = React.memo(({ active }) => {
  const [state, setState] = useState<TrackTimerSnapshot>(getTrackTimerSnapshot);
  const padHints = usePadHints();

  useEffect(() => {
    if (!active) {
      resetTrackTimer();
      return;
    }
    setState(getTrackTimerSnapshot());
    return subscribeTrackTimer(setState);
  }, [active]);

  useInteract('timer', INTERACT.question, active && state.phase === 'prompt' ? acceptTrackTimer : null);
  // Besides E: quick keyboard confirmation (Enter / Y to start, N to skip) while driving with pointer lock
  useEffect(() => {
    if (!active || state.phase !== 'prompt') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen() || isTyping(e.target)) return;
      if (e.code === 'Enter' || e.code === 'KeyT' || e.code === 'KeyY') {
        e.preventDefault();
        acceptTrackTimer();
      } else if (e.code === 'KeyN' || e.code === 'Escape') {
        dismissTrackTimerPrompt();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, state.phase]);

  if (!active || state.phase === 'idle') return null;

  if (state.phase === 'prompt') {
    return (
      <div className="track-timer-overlay lap-hud" role="dialog" aria-label="Tor Krzywa pomiar czasu">
        <div className="track-timer-prompt">
          <div className="track-timer-prompt-head">
            <Flag size={18} className="track-timer-icon-red" />
            <div>
              <div className="track-timer-title">Tor Krzywa</div>
              <div className="track-timer-sub">Rozpocząć mierzenie czasu okrążeń?</div>
            </div>
          </div>
          <div className="track-timer-prompt-actions">
            <button className="btn-emerald small" onClick={acceptTrackTimer}>
              <Play size={13} />
              <span>Tak, mierz czas</span> <kbd>{padHints ? '✚↑' : 'E'}</kbd>
            </button>
            <button className="btn-secondary small" onClick={dismissTrackTimerPrompt}>
              <X size={13} />
              <span>Nie</span> <kbd>{padHints ? '✚↓' : 'N'}</kbd>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state.phase === 'armed') {
    return (
      <div className="track-timer-overlay lap-hud">
        <div className="track-timer-bar armed">
          <Flag size={16} className="track-timer-icon-amber" />
          <span className="track-timer-armed-text">
            <strong>Tor Krzywa.</strong> Pomiar ruszy na rondzie
          </span>
          <button
            className="track-timer-stop-btn"
            onClick={resetTrackTimer}
            title="Anuluj pomiar"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="track-timer-overlay lap-hud">
      <div className="track-timer-bar running">
        <div className="track-timer-lap-badge">
          <Flag size={14} />
          <span>OKR. {state.lap}</span>
        </div>

        <div className="track-timer-clock">
          <Timer size={15} className="track-timer-icon-green" />
          <strong>{formatLapTime(state.currentLapMs)}</strong>
        </div>

        {state.lastLapMs !== null && (
          <div className="track-timer-split" title="Poprzednie okrążenie">
            <span>Ost:</span>
            <strong>{formatLapTime(state.lastLapMs)}</strong>
          </div>
        )}

        {state.recordMs !== null && (
          <div className="track-timer-split best" title="Najlepsze okrążenie">
            <Trophy size={13} />
            <strong>{formatLapTime(state.recordMs)}</strong>
          </div>
        )}

        <button
          className="track-timer-stop-btn"
          onClick={resetTrackTimer}
          title="Zakończ pomiar czasu"
        >
          <Square size={12} />
        </button>
      </div>
      <LapSplitsStrip splits={state.splits} deltaMs={state.deltaMs} />
    </div>
  );
});

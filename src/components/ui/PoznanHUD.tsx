import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Flag, Home, Timer, TriangleAlert, Trophy, X } from 'lucide-react';
import { usePadHints } from '../../utils/gamepad';
import { formatLapTime } from '../../utils/trackTimer';
import { getPoznanTimer, stopPoznanTimer, subscribePoznanTimer } from '../../utils/poznanTimer';
import {
  dismissPoznanRoadPrompt,
  getPoznanTravel,
  requestPoznanTrip,
  subscribePoznanTravel,
} from '../../utils/poznanTravel';
import { isUiModalOpen } from '../../utils/uiModal';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable));
}

/** Everything on screen for Tor Poznań: road prompt, lap clock, way back to the hall, transfer fade */
export const PoznanHUD: React.FC<{ active: boolean; driving: boolean }> = React.memo(({ active, driving }) => {
  const { atTrack, trip, roadPrompt } = useSyncExternalStore(subscribePoznanTravel, getPoznanTravel);
  const padHints = usePadHints();
  const [timer, setTimer] = useState(getPoznanTimer);
  useEffect(() => subscribePoznanTimer(setTimer), []);
  useEffect(() => {
    if (!active || !driving || !atTrack) stopPoznanTimer();
  }, [active, driving, atTrack]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || isUiModalOpen() || isTyping(e.target)) return;
      if (atTrack && e.code === 'KeyH') requestPoznanTrip('hall');
      else if (roadPrompt && (e.code === 'KeyP' || e.code === 'Enter')) requestPoznanTrip('track');
      else if (roadPrompt && e.code === 'KeyN') dismissPoznanRoadPrompt();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, atTrack, roadPrompt]);

  if (!active) return null;

  return (
    <>
      {roadPrompt && (
        <div className="track-timer-overlay" role="dialog" aria-label="Wyjazd na Tor Poznań">
          <div className="track-timer-prompt">
            <div className="track-timer-prompt-head">
              <Flag size={18} className="track-timer-icon-red" />
              <div>
                <div className="track-timer-title">Drogowskaz: Tor Poznań</div>
                <div className="track-timer-sub">Pojechać na tor w Przeźmierowie?</div>
              </div>
            </div>
            <div className="track-timer-prompt-actions">
              <button className="btn-emerald small" onClick={() => requestPoznanTrip('track')}>
                <Flag size={13} />
                <span>Jedź na Tor Poznań [{padHints ? '✚↑' : 'P'}]</span>
              </button>
              <button className="btn-secondary small" onClick={dismissPoznanRoadPrompt}>
                <X size={13} />
                <span>Nie [{padHints ? '✚↓' : 'N'}]</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {atTrack && (
        <div className="track-timer-overlay">
          <div className={`track-timer-bar poznan-bar ${timer.phase === 'running' ? 'running' : 'armed'}`}>
            {timer.phase === 'idle' ? (
              <>
                <Flag size={16} className="track-timer-icon-amber" />
                <span className="track-timer-armed-text">
                  <strong>Tor Poznań</strong>
                  {driving ? ' • Pomiar ruszy na linii startu' : ''}
                </span>
              </>
            ) : (
              <div className="track-timer-lap-badge">
                <Flag size={14} />
                <span>OKR. {timer.lap}</span>
              </div>
            )}
            {timer.phase === 'running' && (
              <div className="track-timer-clock">
                <Timer size={15} className="track-timer-icon-green" />
                <strong>{formatLapTime(timer.currentLapMs)}</strong>
              </div>
            )}
            {timer.phase === 'invalid' && (
              <span className="track-timer-armed-text">
                <TriangleAlert size={14} className="track-timer-icon-amber" /> Skrót: okrążenie nieważne
              </span>
            )}
            {timer.lastLapMs !== null && (
              <div className="track-timer-split" title="Poprzednie okrążenie">
                <span>Ost:</span>
                <strong>{formatLapTime(timer.lastLapMs)}</strong>
              </div>
            )}
            {timer.recordMs !== null && (
              <div className="track-timer-split best" title="Twój rekord Toru Poznań">
                <Trophy size={13} />
                <strong>{formatLapTime(timer.recordMs)}</strong>
              </div>
            )}
            <button className="btn-secondary small poznan-home-btn" onClick={() => requestPoznanTrip('hall')} title="Wróć do hali (H)">
              <Home size={13} />
              <span>Do hali [{padHints ? 'View' : 'H'}]</span>
            </button>
          </div>
        </div>
      )}

      <div className={`poznan-fade ${trip ? 'on' : ''}`} aria-hidden={!trip}>
        {trip && <span>{trip === 'track' ? 'Droga na Tor Poznań…' : 'Powrót do hali…'}</span>}
      </div>
    </>
  );
});

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Flag, Home, Timer, TriangleAlert, Trophy } from 'lucide-react';
import { usePadHints } from '../../utils/gamepad';
import { formatLapTime } from '../../utils/trackTimer';
import { getKartTimer, KART_COURSES, stopKartTimer, subscribeKartTimer } from '../../utils/kartTimer';
import { LapSplitsStrip } from './LapSplitsStrip';
import { getPoznanTimer, stopPoznanTimer, subscribePoznanTimer } from '../../utils/poznanTimer';
import { getPoznanTravel, requestTripHome, subscribePoznanTravel } from '../../utils/poznanTravel';
import { getTireOffView, subscribeTireOff } from '../../utils/tireOff';
import { isUiModalOpen } from '../../utils/uiModal';
import { useRealRun } from '../../utils/realDriveSettings';
import { isNormalMode } from '../../mode/gameMode';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable));
}

/** Everything on screen for Tor Poznań and the kart tracks: lap clock, the short way home and its fade */
export const PoznanHUD: React.FC<{
  active: boolean;
  driving: boolean;
  /** A passenger goes home when the driver does */
  passenger: boolean;
  /** At the wheel of a stolen car */
  stolen: boolean;
}> = React.memo(({ active, driving, passenger, stolen }) => {
  const { atTrack, away, region, trip } = useSyncExternalStore(subscribePoznanTravel, getPoznanTravel);
  const { stranded } = useSyncExternalStore(subscribeTireOff, getTireOffView);
  const kart = useSyncExternalStore(subscribeKartTimer, getKartTimer);
  const padHints = usePadHints();
  const real = useRealRun();
  const [poznan, setPoznan] = useState(getPoznanTimer);
  useEffect(() => subscribePoznanTimer(setPoznan), []);
  useEffect(() => {
    if (!active || !driving) stopKartTimer();
  }, [active, driving]);
  // On a kart track its clock takes the place of the circuit's
  const timer = kart.track ? kart : poznan;
  const track = kart.track ? KART_COURSES[kart.track].name : 'Tor Poznań';
  useEffect(() => {
    if (!active || !driving || !atTrack) stopPoznanTimer();
  }, [active, driving, atTrack]);

  useEffect(() => {
    if (!active || !away || passenger || stranded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen() || isTyping(e.target)) return;
      if (e.code === 'KeyH') requestTripHome(stolen);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, away, passenger, stranded, stolen]);

  if (!active) return null;

  const homeButton = !isNormalMode() && !passenger && !stranded && (
    <button className="btn-secondary small poznan-home-btn" onClick={() => requestTripHome(stolen)} title="Wróć do hali na skróty (H)">
      <Home size={13} />
      <span>Do hali</span> <kbd>{padHints ? 'View' : 'H'}</kbd>
    </button>
  );

  return (
    <>
      {(atTrack || kart.track) && (
        <div className="track-timer-overlay lap-hud">
          <div className={`track-timer-bar poznan-bar ${timer.phase === 'running' ? 'running' : 'armed'}`}>
            {timer.phase === 'idle' ? (
              <>
                <Flag size={16} className="track-timer-icon-amber" />
                <span className="track-timer-armed-text">
                  <strong>{track}</strong>
                  {driving ? (real ? '. Realistyczna jazda: bez pomiaru' : '. Pomiar ruszy na linii startu') : ''}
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
              <div className="track-timer-split best" title={`Twój rekord: ${track}`}>
                <Trophy size={13} />
                <strong>{formatLapTime(timer.recordMs)}</strong>
              </div>
            )}
            {atTrack && homeButton}
          </div>
          {!kart.track && poznan.phase === 'running' && <LapSplitsStrip splits={poznan.splits} deltaMs={poznan.deltaMs} />}
        </div>
      )}

      {region && !atTrack && !passenger && (
        <div className="track-timer-overlay region-home">
          <div className="track-timer-bar armed">
            <span className="track-timer-armed-text">
              <strong>{region.name}</strong>
            </span>
            {homeButton}
          </div>
        </div>
      )}

      <div className={`poznan-fade ${trip ? 'on' : ''}`} aria-hidden={!trip}>
        {trip && <span>{trip === 'home' ? 'Powrót do hali…' : `W drogę: ${trip.name}…`}</span>}
      </div>
    </>
  );
});

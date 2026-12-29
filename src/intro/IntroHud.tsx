import React, { useEffect, useRef } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { isCityReady } from '../city/cityWorld';
import { useSceneWarm } from '../components/SceneWarmup';
import { speak, hush } from '../rally/voice';
import { loadTrafficPack } from '../traffic/trafficPack';
import { hasPlaceSource, setLook } from '../travel/resume';
import { clearTeleport, requestTeleport } from '../travel/teleport';
import { resumeAudio } from '../utils/audioContext';
import { carAudioBusGain, getCarAudioSettings } from '../utils/carAudioSettings';
import { setRoundEnv, settleWeather } from '../utils/envState';
import { HALINA_PLACE } from '../utils/halina';
import { acquireUiModal } from '../utils/uiModal';
import { markIntroSeen } from './introSeen';
import { STANDS } from './IntroScene';
import { clock, getIntro, resetIntro, setIntro, useIntro } from './introStore';
import { startMusic, stopMusic } from './music';
import { ACTS, NAMES, VOICES } from './script';
import './intro.css';
import { isNormalMode } from '../mode/gameMode';
import { PLACES } from '../travel/stops';

const HALL_POST = PLACES[0].posts[0];

/** Trees, the station and the cars come in a moment after the ground (ms) */
const SETTLE_MS = 2500;
/** A slow line: whatever is not there by then does without (ms) */
const GIVE_UP_MS = 25_000;
const FADE_MS = 450;

export function askIntro(): void {
  if (getIntro().phase === 'off') setIntro({ phase: 'ask' });
}

/** Leads the player from place to place, and shows everything that is not the 3D scene */
export const IntroHud: React.FC<{ onWalk: () => void }> = ({ onWalk }) => {
  const view = useIntro();
  const warm = useSceneWarm();
  const { phase, act, line } = view;
  const button = useRef<HTMLButtonElement>(null);
  /** On the way to the hall for good */
  const leaving = useRef(false);

  const close = (): void => {
    markIntroSeen();
    leaving.current = false;
    resetIntro();
  };
  const start = (): void => {
    markIntroSeen();
    resumeAudio();
    leaving.current = false;
    setRoundEnv({ hour: () => 16, season: 'summer', weather: 'clear' });
    settleWeather();
    setIntro({ phase: 'load', act: 0, dark: true, card: null, line: null });
    onWalk();
    startMusic();
  };
  const skip = (): void => {
    if (leaving.current) return;
    leaving.current = true;
    hush();
    stopMusic();
    setIntro({ dark: true, line: null, card: null });
    window.setTimeout(() => {
      const now = getIntro();
      // Also while the first scene is still loading: the game starts at the hall, not at the station
      if (now.phase === 'play' || (now.phase === 'load' && now.act === 0)) setIntro({ phase: 'load', act: 1 });
    }, FADE_MS);
  };
  const latest = useRef({ start, skip, close });
  latest.current = { start, skip, close };

  const shown = phase === 'ask' ? warm : phase !== 'off';
  useEffect(() => {
    if (!shown) return;
    const release = acquireUiModal();
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !['Escape', 'Enter', 'Space'].includes(e.code)) return;
      e.preventDefault();
      e.stopPropagation();
      const l = latest.current;
      if (getIntro().phase !== 'ask') l.skip();
      else if (e.code === 'Escape') l.close();
      else if (document.activeElement instanceof HTMLButtonElement && document.activeElement.dataset.close) l.close();
      else l.start();
    };
    window.addEventListener('keydown', onKey, true);
    return () => { release(); window.removeEventListener('keydown', onKey, true); };
  }, [shown]);
  useEffect(() => { if (shown && phase === 'ask') button.current?.focus(); }, [shown, phase]);

  // On the way: ground, then a moment for the rest, then the act (or the game)
  useEffect(() => {
    if (phase !== 'load') return;
    const since = performance.now();
    const [x, z] = STANDS[act];
    let arrived = 0;
    let asked = false;
    let cars = false;
    loadTrafficPack().catch(() => null).then(() => { cars = true; });
    const timer = window.setInterval(() => {
      const now = performance.now();
      const late = now - since > GIVE_UP_MS;
      if (!hasPlaceSource() && !late) return;
      if (!asked) {
        asked = true;
        // About as high as the ground there: it is not loaded yet
        requestTeleport({
          x, z, exact: { y: act ? HALINA_PLACE.y : -9 },
          onArrive: () => { arrived = performance.now(); },
          // No station then: straight to the hall
          onFail: () => { if (act === 0) { asked = false; setIntro({ act: 1 }); } else arrived = performance.now(); },
        }, null);
        return;
      }
      if (!late && (!arrived || !cars || now - arrived < SETTLE_MS || !isCityReady(x, z, 60))) return;
      if (leaving.current) { if (act) finish(); return; }
      if (late && act === 0 && !arrived) return setIntro({ act: 1 });
      clock.t = 0;
      setIntro({ phase: 'play', dark: false });
    }, 100);
    return () => window.clearInterval(timer);
  }, [phase, act]);

  // The end of an act
  useEffect(() => {
    if (phase !== 'play') return;
    const timer = window.setInterval(() => {
      if (clock.t < ACTS[act].end || leaving.current) return;
      if (act === 0) setIntro({ phase: 'load', act: 1, dark: true, line: null });
      else finish();
    }, 100);
    return () => window.clearInterval(timer);
  }, [phase, act]);

  useEffect(() => {
    if (!line) return;
    const volume = carAudioBusGain(getCarAudioSettings());
    const [rate, pitch] = VOICES[line.who];
    if (volume) speak(line.text, rate, Math.min(1, volume * 1.8), pitch);
  }, [line]);

  if (!shown) return null;
  if (phase === 'ask') {
    return (
      <div className="intro-ui intro-ask" role="dialog" aria-label="Początek gry">
        <h1 className="intro-logo">Hala<br />Andreas</h1>
        <p>Wracasz do Wrocławia po pięciu latach. Co mogło pójść nie tak?</p>
        <div>
          <button ref={button} type="button" onClick={start}>Zaczynamy</button>
          <button type="button" data-close="1" className="intro-quiet" onClick={close}>Pomiń scenkę</button>
        </div>
      </div>
    );
  }
  return (
    <div className="intro-ui">
      <i className="intro-bar" />
      <i className="intro-bar intro-bar-low" />
      <div className={`intro-dark ${view.dark ? 'on' : ''}`} />
      {phase === 'load' && !leaving.current && <p className="intro-wait">{act ? 'Tymczasem na Karmelkowej…' : 'Pięć lat później…'}</p>}
      {view.card === 'place' && <p className="intro-place">Wrocław Główny</p>}
      {view.card === 'title' && <h1 className="intro-logo intro-title">Hala<br />Andreas</h1>}
      {view.card === 'passed' && <p className="intro-passed">Misja zaliczona!<small>Szacun +</small></p>}
      {line && <p className="intro-line" aria-live="polite"><b>{NAMES[line.who]}</b>{line.text}</p>}
      {!leaving.current && <button type="button" className="intro-skip" onClick={skip}>Pomiń</button>}
      <span className="intro-credit">© OpenStreetMap contributors · GUGiK (geoportal.gov.pl)</span>
    </div>
  );
};

if (import.meta.env.DEV) (window as unknown as { __intro?: unknown }).__intro = { clock, getIntro, setIntro, ACTS };

/** Into the game: in front of the gate, looking inside */
function finish(): void {
  clearTeleport();
  hush();
  stopMusic(1.5);
  // Heading of the camera: 0 looks towards -Z, the gate faces -X in the hall's own axes
  setLook({ carId: null, yaw: HALINA_PLACE.rotY - Math.PI / 2, pitch: 0, awayCarId: null });
  setRoundEnv(null);
  settleWeather();
  resetIntro();
  if (isNormalMode()) {
    // The cars are 8 km away and there is no fast travel: the scene ends in front of them
    requestTeleport({ x: HALL_POST.x, z: HALL_POST.z, home: true }, 'Kumple podrzucają cię pod halę w Smardzowie');
    return;
  }
  showCityNotice('Auta stoją w hali w Smardzowie. Dojedziesz tam szybką podróżą z przystanku obok');
}

import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { Camera } from 'lucide-react';
import { cityState } from '../city/CityTiles';
import {
  flushEnvSettings, getEnvUiSnapshot, setEnvSettings, settleWeather, subscribeEnv, type EnvSettings,
} from '../utils/envState';
import { WEATHER_KINDS, WEATHER_PRESETS, type WeatherKind } from '../utils/weather';
import { filterMouse } from '../utils/mouseFilter';
import { CREDIT } from './capture';
import {
  enterPhoto, exitPhoto, FILTERS, photo, photoInput, setPhotoSettings, usePhoto, type PhotoFilter,
} from './photoState';
import './PhotoMode.css';

interface PhotoModeProps {
  /** On foot, driving or riding */
  available: boolean;
  /** Others are here: the world goes on, and time and weather are not ours to change */
  inRoom: boolean;
  /** Getting in or out of a car, or sitting down, ends photo mode */
  context: string;
}

const takePhoto = () => {
  photo.captureRequested = true;
};

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el?.tagName) return false;
  if (el.tagName === 'INPUT') return !['range', 'checkbox', 'button'].includes((el as HTMLInputElement).type);
  return el.tagName === 'TEXTAREA' || el.isContentEditable;
}

/** Entry button and the key P; inside the mode: the input layer, the grid, the filter and the panel */
export const PhotoMode: React.FC<PhotoModeProps> = ({ available, inRoom, context }) => {
  const { active, settings } = usePhoto();

  useEffect(() => {
    exitPhoto();
  }, [context]);

  useEffect(() => {
    photo.alone = !inRoom;
  }, [inRoom]);

  useEffect(() => {
    if (!active) return returnEnv();
    // Closing the tab must not leave the picture's weather in the saved settings
    const onPageHide = () => {
      returnEnv();
      flushEnvSettings();
    };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, [active]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (!photo.active) {
        if (e.code === 'KeyP' && !e.repeat && available) {
          e.stopImmediatePropagation();
          enterPhoto(!inRoom);
        }
        return;
      }
      // Nothing else hears the keyboard while a picture is framed
      e.stopImmediatePropagation();
      // Also letters: a focused list would jump to the option starting with W, S, D...
      if (e.code === 'Space' || e.code === 'Enter' || /^(Arrow|Key|Digit)/.test(e.code)) e.preventDefault();
      if (e.code === 'Escape' || (e.code === 'KeyP' && !e.repeat)) exitPhoto();
      else if (e.code === 'Enter' && !e.repeat) takePhoto();
      else if (e.code === 'KeyH' && !e.repeat) setPhotoSettings({ panel: !photo.settings.panel });
      else photoInput.keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      photoInput.keys.delete(e.code);
    };
    const onBlur = () => photoInput.keys.clear();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [available, inRoom]);

  if (!active) {
    return available ? (
      <button type="button" className="rail-btn photo-enter" onClick={(e) => { e.currentTarget.blur(); enterPhoto(!inRoom); }} title="Zrób zdjęcie (P)" aria-label="Zrób zdjęcie">
        <Camera size={20} />
      </button>
    ) : null;
  }

  const tint = FILTERS[settings.filter].tint;
  return (
    <div className="photo-ui">
      {tint && <div className="photo-tint" style={{ background: tint.color, mixBlendMode: tint.blend, opacity: tint.alpha }} />}
      <PhotoInputLayer />
      {settings.grid && <div className="photo-grid" />}
      {cityState.awake && <div className="photo-credit">{CREDIT}</div>}
      {settings.panel ? (
        <PhotoPanel inRoom={inRoom} />
      ) : (
        <button type="button" className="photo-show" onClick={() => setPhotoSettings({ panel: true })} title="Pokaż panel (H)">
          ⚙
        </button>
      )}
    </div>
  );
};

/** Drag to look; two fingers move: pinch = forward and back, drag = sideways and up; wheel = lens */
const PhotoInputLayer: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current!;
    const pointers = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = Array.from(pointers.values());
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    };
    const onDown = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const onMove = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      if (pointers.size === 1) {
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        // A mouse gets the same guard against bogus jumps as in the game; a finger cannot report one
        const move = e.pointerType === 'mouse' ? filterMouse(dx, dy) : { dx, dy };
        photoInput.lookX += (move?.dx ?? 0) * 0.0032;
        photoInput.lookY += (move?.dy ?? 0) * 0.0032;
        p.x = e.clientX;
        p.y = e.clientY;
        return;
      }
      const before = spread();
      p.x = e.clientX;
      p.y = e.clientY;
      const after = spread();
      photoInput.forward += (after.d - before.d) * 0.02;
      photoInput.right -= (after.x - before.x) * 0.01;
      photoInput.up += (after.y - before.y) * 0.01;
    };
    const onUp = (e: PointerEvent) => pointers.delete(e.pointerId);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const fov = photo.settings.fov + Math.sign(e.deltaY) * 3;
      setPhotoSettings({ fov: Math.max(15, Math.min(100, fov)) });
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  return <div ref={ref} className="photo-input" />;
};

/** Time and weather changed for the picture only: what was set before comes back on the way out */
let borrowed: EnvSettings | null = null;
let weatherTouched = false;

function borrowEnv(patch: Partial<EnvSettings>): void {
  borrowed ??= getEnvUiSnapshot().settings;
  setEnvSettings(patch);
  // Wet roads and snow fade in over minutes; the picture wants them now
  if (patch.weather) {
    weatherTouched = true;
    settleWeather();
  }
}

/** Also undoes the jump to the picture's weather: it would otherwise stay on the tyres for minutes */
function returnEnv(): void {
  if (!borrowed) return;
  setEnvSettings(borrowed);
  if (weatherTouched) settleWeather();
  borrowed = null;
  weatherTouched = false;
}

const PhotoPanel: React.FC<{ inRoom: boolean }> = ({ inRoom }) => {
  const { settings } = usePhoto();
  const env = useSyncExternalStore(subscribeEnv, getEnvUiSnapshot);

  return (
    <div className="photo-panel">
      <label>
        Obiektyw {Math.round(12 / Math.tan((settings.fov * Math.PI) / 360))} mm
        <input type="range" min={15} max={100} value={settings.fov} onChange={(e) => setPhotoSettings({ fov: Number(e.target.value) })} />
      </label>
      <label>
        Przechył {settings.roll}°
        <input type="range" min={-45} max={45} value={settings.roll} onChange={(e) => setPhotoSettings({ roll: Number(e.target.value) })} />
      </label>
      <label>
        Filtr
        <select value={settings.filter} onChange={(e) => setPhotoSettings({ filter: e.target.value as PhotoFilter })}>
          {Object.entries(FILTERS).map(([key, f]) => <option key={key} value={key}>{f.label}</option>)}
        </select>
      </label>
      {!inRoom && !env.hostControlled && (
        <>
          <label>
            Godzina {String(Math.floor(env.hour)).padStart(2, '0')}:{String(Math.floor((env.hour % 1) * 60)).padStart(2, '0')}
            <input type="range" min={0} max={23.75} step={0.25} value={env.hour} onChange={(e) => borrowEnv({ timeMode: 'manual', hour: Number(e.target.value) })} />
          </label>
          <label>
            Pogoda
            <select value={env.weather} onChange={(e) => borrowEnv({ weather: e.target.value as WeatherKind })}>
              {WEATHER_KINDS.map((k) => <option key={k} value={k}>{WEATHER_PRESETS[k].label}</option>)}
            </select>
          </label>
        </>
      )}
      <div className="photo-checks">
        <label><input type="checkbox" checked={settings.grid} onChange={(e) => setPhotoSettings({ grid: e.target.checked })} /> Siatka</label>
        <label><input type="checkbox" checked={settings.labels} onChange={(e) => setPhotoSettings({ labels: e.target.checked })} /> Podpisy</label>
        <label><input type="checkbox" checked={settings.hiRes} onChange={(e) => setPhotoSettings({ hiRes: e.target.checked })} /> 2×</label>
      </div>
      <button type="button" className="photo-shot" onClick={takePhoto}>Zapisz zdjęcie (Enter)</button>
      <div className="photo-row">
        <button type="button" onClick={() => setPhotoSettings({ panel: false })}>Ukryj (H)</button>
        <button type="button" onClick={exitPhoto}>Wyjdź (P)</button>
      </div>
      <div className="photo-help">WSAD ruch · E/Q góra, dół · Shift wolniej · przeciągnij: obrót · dwa palce: ruch</div>
    </div>
  );
};

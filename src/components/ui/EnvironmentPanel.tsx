import React, { useState, useSyncExternalStore } from 'react';
import { Cloud, CloudFog, CloudLightning, CloudRain, LucideIcon, Moon, Snowflake, Sun, Sunrise, X } from 'lucide-react';
import { formatHour, Season } from '../../utils/dayCycle';
import {
  ACCELERATED_RATE,
  SEASONS,
  TimeMode,
  getEnvUiSnapshot,
  setEnvSettings,
  subscribeEnv,
} from '../../utils/envState';
import { WEATHER_KINDS, WEATHER_PRESETS, WeatherKind } from '../../utils/weather';
import { isTrafficLocked, isTrafficOn, setTrafficOn, subscribeTraffic } from '../../traffic/trafficSettings';
import { setEconomyOn, useWallet } from '../../economy/wallet';
import { setSurvivalOn, useSurvival } from '../../needs/survival';
import { isFuelLocked, isFuelOn, setFuelOn, subscribeFuel } from '../../fuel/fuelSettings';
import { areRacersOn, setRacersOn, subscribeRacers } from '../../racers/racerSettings';
import { isPoliceLocked, isPoliceOn, setPoliceOn, subscribePolice } from '../../police/policeSettings';
import './EnvironmentPanel.css';

const WEATHER_ICON: Record<WeatherKind, LucideIcon> = {
  clear: Sun,
  cloudy: Cloud,
  rain: CloudRain,
  storm: CloudLightning,
  fog: CloudFog,
  snow: Snowflake,
};

const TIME_MODE_LABEL: Record<TimeMode, string> = {
  realtime: 'Rzeczywisty',
  accelerated: `Szybki ×${ACCELERATED_RATE}`,
  manual: 'Ręczny',
};

const TIME_MODE_HINT: Record<TimeMode, string> = {
  realtime: 'Godzina z zegara komputera',
  accelerated: 'Pełna doba w 20 minut',
  manual: 'Godzina z suwaka',
};

const SEASON_LABEL: Record<Season, string> = {
  today: 'Dzisiejsza data',
  spring: 'Wiosna (21.03)',
  summer: 'Lato (21.06)',
  autumn: 'Jesień (23.09)',
  winter: 'Zima (21.12)',
};

/**
 * Time of day & weather: a small pill next to the FPS badge that opens a panel.
 * State lives in envState (localStorage); in a multiplayer room the host's settings win.
 */
export const EnvironmentPanel: React.FC<{ onIntro?: () => void }> = ({ onIntro }) => {
  const [open, setOpen] = useState(false);
  const env = useSyncExternalStore(subscribeEnv, getEnvUiSnapshot);
  const locked = env.hostControlled;
  const traffic = useSyncExternalStore(subscribeTraffic, isTrafficOn);
  const trafficLocked = useSyncExternalStore(subscribeTraffic, isTrafficLocked);
  const racersOn = useSyncExternalStore(subscribeRacers, areRacersOn);
  const police = useSyncExternalStore(subscribePolice, isPoliceOn);
  const policeLocked = useSyncExternalStore(subscribePolice, isPoliceLocked);
  const fuel = useSyncExternalStore(subscribeFuel, isFuelOn);
  const fuelLocked = useSyncExternalStore(subscribeFuel, isFuelLocked);
  const survival = useSurvival();
  const { on: economy } = useWallet();
  const isNight = env.sunAltDeg < -4;
  const WeatherIcon = WEATHER_ICON[env.weather];
  const TimeIcon = isNight ? Moon : env.sunAltDeg < 8 ? Sunrise : Sun;

  return (
    <>
      <button
        type="button"
        className={`env-pill ${open ? 'active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        title="Pora dnia i pogoda"
      >
        <TimeIcon size={13} />
        <span className="env-pill-time">{formatHour(env.hour)}</span>
        <WeatherIcon size={13} />
        <span className="env-pill-weather">{WEATHER_PRESETS[env.weather].label}</span>
      </button>

      {open && (
        <div className="env-panel" role="dialog" aria-label="Pora dnia i pogoda">
          <div className="env-header">
            <span className="env-title">Pora dnia i pogoda</span>
            <button className="icon-btn" onClick={() => setOpen(false)} title="Zamknij panel">
              <X size={14} />
            </button>
          </div>

          {locked && <div className="env-lock">Steruje host pokoju — ustawienia wrócą po wyjściu z pokoju.</div>}

          <div className="env-clock">
            <span className="env-clock-time">{formatHour(env.hour)}</span>
            <span className="env-clock-sun">
              słońce {env.sunAltDeg >= 0 ? '+' : ''}
              {env.sunAltDeg.toFixed(0)}°
            </span>
          </div>
          <input
            className="env-slider"
            type="range"
            min={0}
            max={23.99}
            step={0.05}
            value={env.hour}
            disabled={locked}
            onChange={(e) => setEnvSettings({ timeMode: 'manual', hour: Number(e.target.value) })}
            aria-label="Godzina"
          />
          <div className="env-ticks" aria-hidden>
            <span>0</span>
            <span>6</span>
            <span>12</span>
            <span>18</span>
            <span>24</span>
          </div>

          <div className="env-label">Czas</div>
          <div className="env-segment">
            {(['realtime', 'accelerated', 'manual'] as TimeMode[]).map((m) => (
              <button
                key={m}
                type="button"
                className={env.timeMode === m ? 'active' : ''}
                disabled={locked}
                onClick={() => setEnvSettings({ timeMode: m })}
                title={TIME_MODE_HINT[m]}
              >
                {TIME_MODE_LABEL[m]}
              </button>
            ))}
          </div>

          <div className="env-label">Data</div>
          <select
            className="env-select"
            value={env.season}
            disabled={locked}
            onChange={(e) => setEnvSettings({ season: e.target.value as Season })}
          >
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {SEASON_LABEL[s]}
              </option>
            ))}
          </select>

          <div className="env-label">Pogoda</div>
          <div className="env-weather-grid">
            {WEATHER_KINDS.map((w) => {
              const Icon = WEATHER_ICON[w];
              return (
                <button
                  key={w}
                  type="button"
                  className={env.weather === w ? 'active' : ''}
                  disabled={locked}
                  onClick={() => setEnvSettings({ weather: w })}
                >
                  <Icon size={16} />
                  <span>{WEATHER_PRESETS[w].label}</span>
                </button>
              );
            })}
          </div>
          {(env.weather === 'rain' || env.weather === 'storm' || env.weather === 'snow') && (
            <p className="env-hint">
              {env.weather === 'snow'
                ? 'Śnieg: na zewnątrz dużo mniejsza przyczepność. Posadzka hali bez zmian.'
                : 'Mokro: na zewnątrz dłuższa droga hamowania. Posadzka hali bez zmian.'}
            </p>
          )}

          <div className="env-label">Ruch: auta, tramwaje i pociągi</div>
          <div className="env-segment env-segment-2">
            {[true, false].map((on) => (
              <button
                key={String(on)}
                type="button"
                className={traffic === on ? 'active' : ''}
                disabled={trafficLocked}
                onClick={() => setTrafficOn(on)}
                title={trafficLocked ? 'W pokoju ruch włącza i wyłącza host' : undefined}
              >
                {on ? 'Włączony' : 'Wyłączony'}
              </button>
            ))}
          </div>
          {trafficLocked && <p className="env-hint">Ruch włącza i wyłącza host pokoju.</p>}

          <div className="env-label">Szybcy kierowcy</div>
          <div className="env-segment env-segment-2">
            {[true, false].map((on) => (
              <button key={String(on)} type="button" className={racersOn === on ? 'active' : ''} disabled={!traffic} onClick={() => setRacersOn(on)}>
                {on ? 'Włączeni' : 'Wyłączeni'}
              </button>
            ))}
          </div>
          <p className="env-hint">{traffic ? 'Driftują po mieście i zaczepiają do wyścigu. W pokoju każdy ma swoich.' : 'Jeżdżą tylko przy włączonym ruchu.'}</p>

          <div className="env-label">Policja i fotoradary</div>
          <div className="env-segment env-segment-2">
            {[true, false].map((on) => (
              <button
                key={String(on)}
                type="button"
                className={police === on ? 'active' : ''}
                disabled={policeLocked || !traffic}
                onClick={() => setPoliceOn(on)}
                title={policeLocked ? 'W pokoju policję włącza i wyłącza host' : undefined}
              >
                {on ? 'Włączone' : 'Wyłączone'}
              </button>
            ))}
          </div>
          {!traffic ? <p className="env-hint">Policja działa tylko przy włączonym ruchu.</p>
            : policeLocked && <p className="env-hint">Policję włącza i wyłącza host pokoju.</p>}

          <div className="env-label">Zużycie paliwa</div>
          <div className="env-segment env-segment-2">
            {[true, false].map((on) => (
              <button
                key={String(on)}
                type="button"
                className={fuel === on ? 'active' : ''}
                disabled={fuelLocked}
                onClick={() => setFuelOn(on)}
                title={fuelLocked ? 'W pokoju zużycie paliwa włącza i wyłącza host' : undefined}
              >
                {on ? 'Włączone' : 'Wyłączone'}
              </button>
            ))}
          </div>
          {fuelLocked && <p className="env-hint">Zużycie paliwa włącza i wyłącza host pokoju.</p>}

          <div className="env-label">Awarie, głód i zmęczenie</div>
          <div className="env-segment env-segment-2">
            {[true, false].map((on) => (
              <button key={String(on)} type="button" className={survival === on ? 'active' : ''} onClick={() => setSurvivalOn(on)}>
                {on ? 'Włączone' : 'Wyłączone'}
              </button>
            ))}
          </div>

          <div className="env-label">Pieniądze</div>
          <div className="env-segment env-segment-2">
            {[true, false].map((on) => (
              <button key={String(on)} type="button" className={economy === on ? 'active' : ''} onClick={() => setEconomyOn(on)}>
                {on ? 'Włączone' : 'Wyłączone'}
              </button>
            ))}
          </div>
          <p className="env-hint">{economy ? 'Każdy ma własny portfel, także w pokoju.' : 'Wszystko jest za darmo. Portfel czeka na później.'}</p>

          {onIntro && (
            <>
              <div className="env-label">Scenka na początek</div>
              <div className="env-segment env-segment-1">
                <button type="button" onClick={() => { setOpen(false); onIntro(); }}>Obejrzyj jeszcze raz</button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
};

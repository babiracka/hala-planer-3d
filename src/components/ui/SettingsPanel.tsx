import React, { useEffect, useSyncExternalStore } from 'react';
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  Download,
  Github,
  LucideIcon,
  Moon,
  Snowflake,
  Sun,
  SunSnow,
  X,
} from 'lucide-react';
import { formatHour, Season } from '../../utils/dayCycle';
import { ACCELERATED_RATE, SEASONS, TimeMode, getEnvUiSnapshot, setEnvSettings, subscribeEnv } from '../../utils/envState';
import { WEATHER_KINDS, WEATHER_PRESETS, WeatherKind } from '../../utils/weather';
import { arePedestriansOn, setPedestriansOn, subscribePedestrians } from '../../pedestrians/pedestrianSettings';
import { isTrafficLocked, isTrafficOn, setTrafficOn, subscribeTraffic } from '../../traffic/trafficSettings';
import { setEconomyOn, useWallet } from '../../economy/wallet';
import { setSurvivalOn, useSurvival } from '../../needs/survival';
import { isFuelLocked, isFuelOn, setFuelOn, subscribeFuel } from '../../fuel/fuelSettings';
import { areRacersOn, setRacersOn, subscribeRacers } from '../../racers/racerSettings';
import { isPoliceLocked, isPoliceOn, setPoliceOn, subscribePolice } from '../../police/policeSettings';
import {
  ACTIVE_ANTIALIAS,
  GRAPHICS_PRESETS,
  GraphicsKey,
  GraphicsPreset,
  GraphicsSettings,
  TRACING,
  presetOf,
  setGraphics,
  useGraphics,
} from '../../utils/graphicsSettings';
import { resumeAudio } from '../../utils/audioContext';
import { setCarAudioSettings } from '../../utils/carAudioSettings';
import { usePwaInstall } from '../../utils/mobileControls';
import { useCarAudio } from './carAudio';
import { SwitchRow } from './SwitchRow';
import { CHANGELOG } from '../../data/changelog';
import { isNormalMode, MODES, setGameMode, type GameMode } from '../../mode/gameMode';

const GITHUB_URL = 'https://github.com/babiracka/hala-planer-3d';

export type SettingsTab = 'world' | 'game' | 'graphics' | 'sound' | 'changes';

const TABS: Array<[SettingsTab, string]> = [['world', 'Świat'], ['game', 'Gra'], ['graphics', 'Grafika'], ['sound', 'Dźwięk'], ['changes', 'Zmiany']];

const WEATHER_ICON: Record<WeatherKind, LucideIcon> = {
  clear: Sun,
  cloudy: Cloud,
  rain: CloudRain,
  storm: CloudLightning,
  fog: CloudFog,
  snow: Snowflake,
};

const TIME_MODES: Array<[TimeMode, string]> = [['realtime', 'Prawdziwy'], ['accelerated', `Szybki ×${ACCELERATED_RATE}`], ['manual', 'Stoi']];

const TIME_MODE_HINT: Record<TimeMode, string> = {
  realtime: 'Godzina z zegara komputera.',
  accelerated: 'Cała doba mija w 20 minut.',
  manual: 'Zostaje godzina z suwaka.',
};

const SEASON_LABEL: Record<Season, string> = {
  today: 'Dzisiejsza data',
  spring: 'Wiosna (21.03)',
  summer: 'Lato (21.06)',
  autumn: 'Jesień (23.09)',
  winter: 'Zima (21.12)',
};

const PRESETS: Array<[GraphicsPreset, string]> = [['low', 'Niska'], ['medium', 'Średnia'], ['high', 'Wysoka']];

const TRACING_LEVELS = Object.keys(TRACING) as GraphicsSettings['tracing'][];
const TRACING_LABELS: Record<GraphicsSettings['tracing'], string> = { low: 'Oszczędna', medium: 'Średnia', high: 'Wysoka', max: 'Najwyższa' };

type Row = { [K in GraphicsKey]: { key: K; label: string; options: Array<[GraphicsSettings[K], string]> } }[GraphicsKey];

const ROWS: Row[] = [
  { key: 'resolution', label: 'Rozdzielczość', options: [['low', 'Niska'], ['medium', 'Średnia'], ['full', 'Pełna']] },
  { key: 'shadows', label: 'Cienie', options: [['off', 'Brak'], ['low', 'Proste'], ['full', 'Pełne']] },
  { key: 'view', label: 'Zasięg widoku', options: [['short', 'Krótki'], ['full', 'Pełny']] },
  { key: 'sky', label: 'Chmury i odbicia nieba', options: [['low', 'Proste'], ['medium', 'Średnie'], ['high', 'Pełne'], ['auto', 'Auto']] },
  { key: 'grass', label: 'Trawa', options: [['off', 'Brak'], ['low', 'Rzadka'], ['full', 'Gęsta']] },
  { key: 'fog', label: 'Mgła przestrzenna', options: [['off', 'Brak'], ['low', 'Prosta'], ['full', 'Pełna']] },
  { key: 'effects', label: 'Dym, iskry, deszcz i śnieg', options: [['off', 'Brak'], ['low', 'Mniej'], ['full', 'Pełne']] },
];

/** One of a few values of a setting */
function Segment<T extends string>({ label, value, options, disabled, onChange }: {
  label: string;
  value: T | null;
  options: Array<[T, string]>;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div className="segment" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          className={value === id ? 'active' : ''}
          aria-pressed={value === id}
          disabled={disabled}
          onClick={(e) => {
            if (e.detail > 0) e.currentTarget.blur();
            onChange(id);
          }}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Time of day and weather. State lives in envState (localStorage); in a room the host's settings win */
const WorldTab: React.FC<{ onIntro?: () => void }> = ({ onIntro }) => {
  const env = useSyncExternalStore(subscribeEnv, getEnvUiSnapshot);
  const locked = env.hostControlled;
  /** In the normal mode the time goes by itself */
  const normal = isNormalMode();
  const wet = env.weather === 'rain' || env.weather === 'storm';
  return (
    <>
      {locked && <p className="settings-lock">Czas i pogodę ustawia host pokoju. Twoje ustawienia wrócą, gdy wyjdziesz.</p>}
      {env.planDay && <p className="settings-hint">W planie hali zawsze jest jasny dzień. Tę porę i pogodę zobaczysz w grze.</p>}
      <div className="settings-field">
        <span className="settings-clock">{formatHour(env.hour)}</span>
        <input
          type="range"
          min={0}
          max={23.99}
          step={0.05}
          value={env.hour}
          disabled={locked || normal}
          onChange={(e) => setEnvSettings({ timeMode: 'manual', hour: Number(e.target.value) })}
          aria-label="Godzina"
        />
      </div>
      <div className="settings-field">
        <div className="settings-label">Upływ czasu</div>
        <Segment label="Upływ czasu" value={env.timeMode} options={TIME_MODES} disabled={locked || normal} onChange={(timeMode) => setEnvSettings({ timeMode })} />
        <p className="settings-hint">{TIME_MODE_HINT[env.timeMode]}{normal && !locked && ' W trybie normalnym czasu nie da się zatrzymać.'}</p>
      </div>
      <div className="settings-field">
        <label htmlFor="settings-season">Pora roku</label>
        <select id="settings-season" value={env.season} disabled={locked} onChange={(e) => setEnvSettings({ season: e.target.value as Season })}>
          {SEASONS.map((s) => <option key={s} value={s}>{SEASON_LABEL[s]}</option>)}
        </select>
      </div>
      <div className="settings-field">
        <div className="settings-label">Pogoda</div>
        <div className="settings-weather">
          <button type="button" className={`auto${env.auto ? ' active' : ''}`} aria-pressed={env.auto} disabled={locked} onClick={() => { if (!env.auto) setEnvSettings({ auto: true }); }}>
            <SunSnow size={20} />
            Zmienna
          </button>
          {WEATHER_KINDS.map((w) => {
            const Icon = WEATHER_ICON[w];
            return (
              <button key={w} type="button" className={!env.auto && env.weather === w ? 'active' : ''} aria-pressed={!env.auto && env.weather === w} disabled={locked} onClick={() => setEnvSettings({ weather: w })}>
                <Icon size={20} />
                {WEATHER_PRESETS[w].label}
              </button>
            );
          })}
        </div>
        {env.auto && <p className="settings-hint">Pogoda zmienia się sama. Teraz: {WEATHER_PRESETS[env.weather].label.toLowerCase()}. W górach bywa inna niż w mieście.</p>}
        {(wet || env.weather === 'snow') && (
          <p className="settings-hint">{wet ? 'Mokro: na dworze dłużej hamujesz.' : 'Na dworze jest bardzo ślisko.'} W hali bez zmian.</p>
        )}
      </div>
      {onIntro && <button type="button" className="btn-secondary" onClick={onIntro}>Obejrzyj scenkę na początek</button>}
    </>
  );
};

const ModeField: React.FC<{ alone: boolean }> = ({ alone }) => {
  const mode: GameMode = isNormalMode() ? 'normal' : 'creative';
  const change = (next: GameMode): void => {
    if (next === mode) return;
    if (window.confirm(`Włączyć tryb ${next === 'normal' ? 'normalny' : 'kreatywny'}? Gra wczyta się od nowa. Każdy tryb ma osobny zapis, więc nic nie przepadnie.`)) setGameMode(next);
  };
  return (
    <div className="settings-field">
      <div className="settings-label">Tryb gry</div>
      <Segment label="Tryb gry" value={mode} options={MODES} disabled={!alone} onChange={change} />
      <p className="settings-hint">
        {!alone ? 'To tryb tego pokoju. Swój zmienisz po wyjściu z niego.'
          : mode === 'normal' ? 'Zaczynasz ze starym Nissanem Cube. Zarabiasz, zdobywasz poziomy i kupujesz coraz mocniejsze auta. Wszędzie trzeba dojechać.'
            : 'Wszystko od ręki: darmowy katalog, teleporty i szybka podróż.'}
      </p>
    </div>
  );
};

const GameTab: React.FC<{ alone: boolean }> = ({ alone }) => {
  const traffic = useSyncExternalStore(subscribeTraffic, isTrafficOn);
  const trafficLocked = useSyncExternalStore(subscribeTraffic, isTrafficLocked);
  const racers = useSyncExternalStore(subscribeRacers, areRacersOn);
  const pedestrians = useSyncExternalStore(subscribePedestrians, arePedestriansOn);
  const police = useSyncExternalStore(subscribePolice, isPoliceOn);
  const policeLocked = useSyncExternalStore(subscribePolice, isPoliceLocked);
  const fuel = useSyncExternalStore(subscribeFuel, isFuelOn);
  const fuelLocked = useSyncExternalStore(subscribeFuel, isFuelLocked);
  const survival = useSurvival();
  const { on: economy } = useWallet();
  const HOST = 'Ustawia host pokoju';
  const NEEDS_TRAFFIC = 'Tylko przy włączonym ruchu';
  const normal = isNormalMode();
  const ALWAYS = 'Zawsze włączone w trybie normalnym';
  return (
    <>
    <ModeField alone={alone} />
    <div className="settings-switches">
      <SwitchRow label="Ruch uliczny" hint={trafficLocked ? HOST : normal ? ALWAYS : 'Auta, tramwaje i pociągi'} on={traffic} disabled={trafficLocked || normal} onToggle={() => setTrafficOn(!traffic)} />
      <SwitchRow label="Piesi" hint="Chodzą po chodnikach i przechodzą przez pasy" on={pedestrians} onToggle={() => setPedestriansOn(!pedestrians)} />
      <SwitchRow label="Szybcy kierowcy" hint={traffic ? 'Driftują po mieście i zaczepiają do wyścigu' : NEEDS_TRAFFIC} on={racers} disabled={!traffic} onToggle={() => setRacersOn(!racers)} />
      <SwitchRow label="Policja i fotoradary" hint={!traffic ? NEEDS_TRAFFIC : policeLocked ? HOST : normal ? ALWAYS : undefined} on={police} disabled={policeLocked || !traffic || normal} onToggle={() => setPoliceOn(!police)} />
      <SwitchRow label="Zużycie paliwa" hint={fuelLocked ? HOST : normal ? ALWAYS : undefined} on={fuel} disabled={fuelLocked || normal} onToggle={() => setFuelOn(!fuel)} />
      <SwitchRow label="Awarie, głód i zmęczenie" hint={normal ? ALWAYS : undefined} on={survival} disabled={normal} onToggle={() => setSurvivalOn(!survival)} />
      <SwitchRow label="Pieniądze" hint={economy ? 'Każdy ma własny portfel, także w pokoju' : 'Wszystko jest za darmo, portfel czeka'} on={economy} disabled={normal} onToggle={() => setEconomyOn(!economy)} />
    </div>
    </>
  );
};

/** State lives in graphicsSettings (localStorage) */
const GraphicsTab: React.FC<{ rayTracing: boolean; onToggleRayTracing: () => void }> = ({ rayTracing, onToggleRayTracing }) => {
  const settings = useGraphics();
  const preset = presetOf(settings);
  return (
    <>
      <div className="settings-field">
        <div className="settings-label">Jakość{!preset && <span>własna</span>}</div>
        <Segment label="Jakość" value={preset} options={PRESETS} onChange={(id) => setGraphics(GRAPHICS_PRESETS[id])} />
        <p className="settings-hint">Gra się zacina? Zacznij od niskiej.</p>
      </div>
      <div className="settings-field">
        <SwitchRow label="Ray tracing" hint="Odbicia w posadzce, wodzie i szybach" on={rayTracing} onToggle={onToggleRayTracing} />
        {rayTracing && (
          <>
            <div className="settings-label">Jakość ray tracingu <span>{TRACING_LABELS[settings.tracing]}</span></div>
            <input
              type="range"
              min={0}
              max={TRACING_LEVELS.length - 1}
              step={1}
              value={TRACING_LEVELS.indexOf(settings.tracing)}
              onChange={(e) => setGraphics({ tracing: TRACING_LEVELS[Number(e.target.value)] })}
              aria-label="Jakość ray tracingu"
              aria-valuetext={TRACING_LABELS[settings.tracing]}
            />
          </>
        )}
      </div>
      {ROWS.map((row) => (
        <div key={row.key} className="settings-field">
          <div className="settings-label">{row.label}</div>
          <Segment<string> label={row.label} value={settings[row.key]} options={row.options} onChange={(value) => setGraphics({ [row.key]: value })} />
        </div>
      ))}
      <div className="settings-switches">
        <SwitchRow label="Lusterka w kabinie" on={settings.mirrors === 'on'} onToggle={() => setGraphics({ mirrors: settings.mirrors === 'on' ? 'off' : 'on' })} />
        <SwitchRow
          label="Wygładzanie krawędzi"
          hint={settings.antialias !== ACTIVE_ANTIALIAS ? 'Zmieni się po odświeżeniu strony' : undefined}
          on={settings.antialias === 'on'}
          onToggle={() => setGraphics({ antialias: settings.antialias === 'on' ? 'off' : 'on' })}
        />
      </div>
    </>
  );
};

const SoundTab: React.FC = () => {
  const audio = useCarAudio();
  const pct = Math.round(audio.volume * 100);
  return (
    <div className="settings-field">
      <SwitchRow label="Dźwięk aut" on={audio.enabled} onToggle={() => { resumeAudio(); setCarAudioSettings({ enabled: !audio.enabled }); }} />
      <div className="settings-label">Głośność <span>{pct}%</span></div>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={pct}
        disabled={!audio.enabled}
        aria-label="Głośność aut"
        onChange={(e) => {
          resumeAudio();
          setCarAudioSettings({ volume: Number(e.target.value) / 100 });
        }}
      />
    </div>
  );
};

// Noon, so that no time zone moves the day
const changeDate = (date: string): string => new Date(`${date}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });

const ChangesTab: React.FC = () => (
  <>
    {CHANGELOG.map(({ date, changes }) => (
      <section key={date} className="settings-changes">
        <h3><time dateTime={date}>{changeDate(date)}</time></h3>
        <ul>{changes.map((change) => <li key={change}>{change}</li>)}</ul>
      </section>
    ))}
  </>
);

interface SettingsPanelProps {
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
  rayTracing: boolean;
  onToggleRayTracing: () => void;
  /** Not in a room: the mode can be changed */
  alone: boolean;
  onIntro?: () => void;
}

/** Every setting of the game in one place */
export const SettingsPanel: React.FC<SettingsPanelProps> = ({ tab, onTab, onClose, rayTracing, onToggleRayTracing, alone, onIntro }) => {
  const { canInstall, promptInstall } = usePwaInstall();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="settings" role="dialog" aria-label="Ustawienia">
      <header>
        <h2>Ustawienia</h2>
        <button type="button" className="icon-btn" onClick={onClose} title="Zamknij" aria-label="Zamknij">
          <X size={18} />
        </button>
      </header>
      <Segment label="Dział" value={tab} options={TABS} onChange={onTab} />
      <div className="settings-body" key={tab}>
        {tab === 'world' && <WorldTab onIntro={onIntro && (() => { onClose(); onIntro(); })} />}
        {tab === 'game' && <GameTab alone={alone} />}
        {tab === 'graphics' && <GraphicsTab rayTracing={rayTracing} onToggleRayTracing={onToggleRayTracing} />}
        {tab === 'sound' && <SoundTab />}
        {tab === 'changes' && <ChangesTab />}
      </div>
      <footer>
        {canInstall && <button type="button" onClick={promptInstall}><Download size={15} /> Zainstaluj grę</button>}
        {/* A new tab: following it must not drop the room or the game */}
        <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer"><Github size={15} /> Kod gry na GitHubie</a>
      </footer>
    </div>
  );
};

/** The clock and the weather in the corner, a way to their settings; next to them the frame rate */
export const StatusLine: React.FC<{ onOpen: () => void; fpsRef: React.RefObject<HTMLSpanElement> }> = ({ onOpen, fpsRef }) => {
  const env = useSyncExternalStore(subscribeEnv, getEnvUiSnapshot);
  const Icon = env.weather === 'clear' && env.sunAltDeg < -4 ? Moon : WEATHER_ICON[env.weather];
  return (
    <div className="status-line">
      <button type="button" onClick={onOpen} title={`Pora dnia i pogoda: ${WEATHER_PRESETS[env.weather].label}`}>
        <Icon size={15} />
        {formatHour(env.hour)}
      </button>
      <span ref={fpsRef} title="Klatki na sekundę">60 FPS</span>
    </div>
  );
};

import React from 'react';
import { X } from 'lucide-react';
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
import './EnvironmentPanel.css';
import './GraphicsPanel.css';

const PRESETS: Array<[GraphicsPreset, string]> = [['low', 'Niska'], ['medium', 'Średnia'], ['high', 'Wysoka']];

const TRACING_LEVELS = Object.keys(TRACING) as GraphicsSettings['tracing'][];
const TRACING_LABELS: Record<GraphicsSettings['tracing'], string> = { low: 'Oszczędny', medium: 'Średni', high: 'Wysoki', max: 'Maksymalny' };

type Row = { [K in GraphicsKey]: { key: K; label: string; options: Array<[GraphicsSettings[K], string]> } }[GraphicsKey];

const ROWS: Row[] = [
  { key: 'resolution', label: 'Rozdzielczość', options: [['low', 'Niska'], ['medium', 'Średnia'], ['full', 'Pełna']] },
  { key: 'shadows', label: 'Cienie', options: [['off', 'Brak'], ['low', 'Proste'], ['full', 'Pełne']] },
  { key: 'view', label: 'Zasięg widoku', options: [['short', 'Krótki'], ['full', 'Pełny']] },
  { key: 'sky', label: 'Chmury i odbicia nieba', options: [['low', 'Proste'], ['medium', 'Średnie'], ['high', 'Pełne'], ['auto', 'Auto']] },
  { key: 'grass', label: 'Trawa', options: [['off', 'Brak'], ['low', 'Rzadka'], ['full', 'Gęsta']] },
  { key: 'effects', label: 'Dym, iskry, deszcz i śnieg', options: [['off', 'Brak'], ['low', 'Mniej'], ['full', 'Pełne']] },
  { key: 'mirrors', label: 'Lusterka w kabinie', options: [['off', 'Wyłączone'], ['on', 'Włączone']] },
  { key: 'antialias', label: 'Wygładzanie krawędzi', options: [['off', 'Wyłączone'], ['on', 'Włączone']] },
];

/** Graphics settings, opened from the top bar. State lives in graphicsSettings (localStorage) */
export const GraphicsPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const settings = useGraphics();
  const preset = presetOf(settings);
  return (
    <div className="env-panel gfx-panel" role="dialog" aria-label="Ustawienia grafiki">
      <div className="env-header">
        <span className="env-title">Grafika</span>
        <button type="button" className="icon-btn" onClick={onClose} title="Zamknij panel" aria-label="Zamknij panel">
          <X size={14} />
        </button>
      </div>

      <div className="env-label">Jakość{preset ? '' : ': własna'}</div>
      <div className="env-segment" role="group" aria-label="Jakość">
        {PRESETS.map(([id, label]) => (
          <button key={id} type="button" className={preset === id ? 'active' : ''} aria-pressed={preset === id} onClick={() => setGraphics(GRAPHICS_PRESETS[id])}>
            {label}
          </button>
        ))}
      </div>
      <p className="env-hint">Gra się zacina? Zacznij od niskiej. Ustawienia dotyczą tylko tego urządzenia.</p>

      <div className="env-label">Ray Tracing: {TRACING_LABELS[settings.tracing]}</div>
      <input
        className="env-slider"
        type="range"
        min={0}
        max={TRACING_LEVELS.length - 1}
        step={1}
        value={TRACING_LEVELS.indexOf(settings.tracing)}
        onChange={(e) => setGraphics({ tracing: TRACING_LEVELS[Number(e.target.value)] })}
        aria-label="Jakość Ray Tracingu"
        aria-valuetext={TRACING_LABELS[settings.tracing]}
      />
      <div className="env-ticks" aria-hidden>
        <span>szybciej</span>
        <span>ładniej</span>
      </div>
      <p className="env-hint">Działa, gdy Ray Tracing jest włączony.</p>

      {ROWS.map((row) => (
        <React.Fragment key={row.key}>
          <div className="env-label">{row.label}</div>
          <div className={`env-segment gfx-${row.options.length}`} role="group" aria-label={row.label}>
            {row.options.map(([value, label]) => {
              const on = settings[row.key] === value;
              return (
                <button key={value} type="button" className={on ? 'active' : ''} aria-pressed={on} onClick={() => setGraphics({ [row.key]: value })}>
                  {label}
                </button>
              );
            })}
          </div>
        </React.Fragment>
      ))}
      {settings.antialias !== ACTIVE_ANTIALIAS && <p className="env-hint">Wygładzanie zmieni się po odświeżeniu strony.</p>}
    </div>
  );
};

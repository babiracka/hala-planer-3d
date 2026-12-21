import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { resumeAudio } from '../../utils/audioContext';
import {
  CarAudioSettings,
  getCarAudioSettings,
  setCarAudioSettings,
  subscribeCarAudioSettings,
} from '../../utils/carAudioSettings';
import './CarAudioControls.css';

/** Car sound on/off (also key M) + volume slider. Settings persist in localStorage. */
export const CarAudioControls: React.FC = () => {
  const [settings, setSettings] = useState<CarAudioSettings>(getCarAudioSettings);

  useEffect(() => subscribeCarAudioSettings(setSettings), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      setCarAudioSettings({ enabled: !getCarAudioSettings().enabled });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pct = Math.round(settings.volume * 100);
  return (
    <div className="car-audio-controls" onPointerDown={(e) => e.stopPropagation()}>
      <button
        className={`btn-secondary small ${settings.enabled ? 'active' : ''}`}
        onClick={() => {
          resumeAudio();
          setCarAudioSettings({ enabled: !settings.enabled });
        }}
        title={settings.enabled ? 'Wycisz dźwięk aut (skrót: M)' : 'Włącz dźwięk aut (skrót: M)'}
        aria-pressed={settings.enabled}
      >
        {settings.enabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
        <span>{settings.enabled ? 'Dźwięk [M]' : 'Wyciszone [M]'}</span>
      </button>
      <input
        type="range"
        className="car-audio-volume"
        min={0}
        max={100}
        step={1}
        value={pct}
        disabled={!settings.enabled}
        aria-label="Głośność aut"
        title={`Głośność aut: ${pct}%`}
        onChange={(e) => {
          resumeAudio();
          setCarAudioSettings({ volume: Number(e.target.value) / 100 });
        }}
      />
    </div>
  );
};

import { useEffect, useState } from 'react';
import { CarAudioSettings, getCarAudioSettings, setCarAudioSettings, subscribeCarAudioSettings } from '../../utils/carAudioSettings';
import { isUiModalOpen } from '../../utils/uiModal';

export function useCarAudio(): CarAudioSettings {
  const [settings, setSettings] = useState<CarAudioSettings>(getCarAudioSettings);
  useEffect(() => subscribeCarAudioSettings(setSettings), []);
  return settings;
}

/** Key O: the sound of the cars on and off */
export function useCarAudioKey(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyO' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      setCarAudioSettings({ enabled: !getCarAudioSettings().enabled });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

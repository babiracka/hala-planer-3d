/**
 * Car sound on/off + volume, persisted in localStorage. Tiny store with subscribe for the UI.
 */
export interface CarAudioSettings {
  enabled: boolean;
  /** 0..1 */
  volume: number;
}

const STORAGE_KEY = 'planer_hali_car_audio_v1';
const DEFAULTS: CarAudioSettings = { enabled: true, volume: 0.7 };

function load(): CarAudioSettings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (!raw) return { ...DEFAULTS };
    const p = JSON.parse(raw) as Partial<CarAudioSettings>;
    return {
      enabled: typeof p.enabled === 'boolean' ? p.enabled : DEFAULTS.enabled,
      volume:
        typeof p.volume === 'number' && Number.isFinite(p.volume)
          ? Math.min(1, Math.max(0, p.volume))
          : DEFAULTS.volume,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

let current: CarAudioSettings = load();
const listeners = new Set<(s: CarAudioSettings) => void>();

export function getCarAudioSettings(): CarAudioSettings {
  return current;
}

export function setCarAudioSettings(patch: Partial<CarAudioSettings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* private mode: keep it for this session */
  }
  for (const fn of listeners) fn(current);
}

export function subscribeCarAudioSettings(fn: (s: CarAudioSettings) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Perceptual volume curve for the bus gain */
export function carAudioBusGain(s: CarAudioSettings): number {
  return s.enabled ? s.volume * s.volume : 0;
}

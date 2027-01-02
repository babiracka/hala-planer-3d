import { useEffect, useState } from 'react';

export interface MobileDriveInput {
  throttle: boolean;
  brakeRev: boolean;
  /** -1 left .. +1 right; a full ±1 counts as a key held down */
  steer: number;
  handbrake: boolean;
  clutchKick: boolean;
  /** The fuel button (X on a keyboard) */
  fuel: boolean;
}

/**
 * Shared mutable 60 FPS touch-control state (read directly inside R3F useFrame with zero React re-renders).
 */
export const mobileDriveInput: MobileDriveInput = {
  throttle: false,
  brakeRev: false,
  steer: 0,
  handbrake: false,
  clutchKick: false,
  fuel: false,
};

/** The walking stick, as `pad` has it: +x right, +y forward, length up to 1. `run`: pushed to the edge */
export const mobileWalkInput = { moveX: 0, moveY: 0, run: false };

/** For what the controls keep themselves, like the automatic gas and the finger on a pedal */
const resetListeners = new Set<() => void>();
export function onMobileDriveReset(fn: () => void): () => void {
  resetListeners.add(fn);
  return () => { resetListeners.delete(fn); };
}

export function resetMobileDriveInput(): void {
  mobileDriveInput.throttle = false;
  mobileDriveInput.brakeRev = false;
  mobileDriveInput.steer = 0;
  mobileDriveInput.handbrake = false;
  mobileDriveInput.clutchKick = false;
  mobileDriveInput.fuel = false;
  mobileWalkInput.moveX = mobileWalkInput.moveY = 0;
  mobileWalkInput.run = false;
  for (const fn of resetListeners) fn();
}

export function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = window.innerWidth <= 920;
  const hasTouch = (navigator.maxTouchPoints ?? 0) > 0;
  return (coarse && hasTouch) || (narrow && hasTouch) || window.innerWidth <= 768;
}

export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(detectMobileDevice);

  useEffect(() => {
    const update = () => setIsMobile(detectMobileDevice());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isMobile;
}

/** Keeps the screen lit: a thumb resting on the gas is no touch to the phone, and it would go dark */
export function useWakeLock(on: boolean): void {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const take = () => {
      if (document.hidden) return;
      navigator.wakeLock.request('screen').then((l) => {
        if (gone) void l.release();
        else lock = l;
      }).catch(() => { /* battery saver: the phone decides */ });
    };
    take();
    // The browser drops it whenever the page is hidden
    document.addEventListener('visibilitychange', take);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', take);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}

/** Browser Fullscreen API hook (hides Chrome/Android top & bottom bars in 1 tap) */
export function useFullscreen(): {
  isFullscreen: boolean;
  canFullscreen: boolean;
  toggleFullscreen: () => void;
} {
  const canFullscreen =
    typeof document !== 'undefined' &&
    Boolean(
      document.documentElement.requestFullscreen ||
        (document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> })
          .webkitRequestFullscreen
    );

  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );

  useEffect(() => {
    const onChange = () => {
      const fs =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement;
      setIsFullscreen(Boolean(fs));
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const toggleFullscreen = () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };

    const current = doc.fullscreenElement || doc.webkitFullscreenElement;
    if (current) {
      if (doc.exitFullscreen) {
        doc.exitFullscreen().catch(() => {});
      } else if (doc.webkitExitFullscreen) {
        doc.webkitExitFullscreen().catch(() => {});
      }
    } else if (root.requestFullscreen) {
      root.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions).catch(() => {});
    } else if (root.webkitRequestFullscreen) {
      root.webkitRequestFullscreen().catch(() => {});
    }
  };

  return { isFullscreen, canFullscreen, toggleFullscreen };
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Captures Android Chrome's PWA install prompt so users can install the app in 1 tap */
export function usePwaInstall(): {
  canInstall: boolean;
  promptInstall: () => Promise<void>;
} {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setDeferredPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const promptInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    try {
      await deferredPrompt.userChoice;
    } catch {
      // ignore
    }
    setDeferredPrompt(null);
  };

  return { canInstall: Boolean(deferredPrompt), promptInstall };
}

import { useEffect, useState } from 'react';

export interface MobileDriveInput {
  throttle: boolean;
  brakeRev: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  handbrake: boolean;
  clutchKick: boolean;
}

/**
 * Shared mutable 60 FPS touch-control state (read directly inside R3F useFrame with zero React re-renders).
 */
export const mobileDriveInput: MobileDriveInput = {
  throttle: false,
  brakeRev: false,
  steerLeft: false,
  steerRight: false,
  handbrake: false,
  clutchKick: false,
};

export function resetMobileDriveInput(): void {
  mobileDriveInput.throttle = false;
  mobileDriveInput.brakeRev = false;
  mobileDriveInput.steerLeft = false;
  mobileDriveInput.steerRight = false;
  mobileDriveInput.handbrake = false;
  mobileDriveInput.clutchKick = false;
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

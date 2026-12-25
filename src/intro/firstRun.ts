import { isProgress } from '../account/account';

/**
 * Is this somebody's first visit? Asked after signing in, when the browser holds the progress of the account, but before
 * the rest of the game is imported (App.tsx): other modules save their own settings as soon as they load.
 */
const KEY = 'planer_hali_intro_v1';

let fresh = false;
try {
  const seen = localStorage.getItem(KEY);
  const player = Object.keys(localStorage).some(isProgress);
  // Remembered as owed: whoever came through a friend's link sees it on their next visit
  if (!seen && !player) localStorage.setItem(KEY, 'pending');
  fresh = seen === 'pending' || (!seen && !player);
  // Playing before there was an intro
  if (!seen && player) localStorage.setItem(KEY, 'seen');
} catch { /* no storage: it would come back on every visit */ }

export const isFirstRun = (): boolean => fresh;
export function markIntroSeen(): void {
  fresh = false;
  try { localStorage.setItem(KEY, 'seen'); } catch { /* no storage */ }
}

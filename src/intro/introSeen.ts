/**
 * Has this player seen the opening yet? Everybody gets it once, old players included. It is part of their progress, so
 * it follows the account. Whoever comes for something else (a friend's link, a refresh) sees it on their next visit.
 *
 * Raise the number to show it to everybody again.
 */
const KEY = 'planer_hali_intro_v2';

let owed = false;
try {
  owed = localStorage.getItem(KEY) !== 'seen';
} catch { /* no storage: it would come back on every visit */ }

export const isIntroOwed = (): boolean => owed;
export function markIntroSeen(): void {
  owed = false;
  try { localStorage.setItem(KEY, 'seen'); } catch { /* no storage */ }
}

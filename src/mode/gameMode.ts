/**
 * The two ways to play. Creative: the planner and the game as they have always been, everything at hand. Normal:
 * a career from one old car, with no fast travel and nothing for free. Each keeps its own progress: entries of the
 * normal mode in localStorage have a suffix. A leaf module, read once: changing the mode reloads the game.
 */
export type GameMode = 'normal' | 'creative';

const KEY = 'planer_hali_tryb_v1';
/** Somebody who has played before there were modes goes on with what they had */
const BEFORE_MODES = ['planer_hali_portfel_v1', 'planer_hali_3d_layout_v13', 'planer_hali_discovery_v1', 'hala-planer-env-v1'];

function readMode(): GameMode {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'normal' || saved === 'creative') return saved;
    const first: GameMode = BEFORE_MODES.some((k) => localStorage.getItem(k) !== null) ? 'creative' : 'normal';
    localStorage.setItem(KEY, first);
    return first;
  } catch { return 'normal'; }
}

/** Somebody's hall or ghost from a link is shown in creative, and the mode of this player stays as it was */
function isFromLink(): boolean {
  try { return new URLSearchParams(window.location.search).has('layout') || /^#(d|duch)=/.test(window.location.hash); } catch { return false; }
}

const chosen = readMode();
const mode: GameMode = isFromLink() ? 'creative' : chosen;

export const isNormalMode = (): boolean => mode === 'normal';
/** Where this mode keeps an entry of localStorage */
export const modeKey = (key: string): string => (mode === 'normal' ? `${key}_normal` : key);

/** Said when something would move the player in the normal mode */
export const NO_JUMPS = 'W trybie normalnym wszędzie trzeba dojechać';

export function setGameMode(next: GameMode): void {
  if (next === mode) return;
  try { localStorage.setItem(KEY, next); } catch { return; }
  const url = new URL(window.location.href);
  url.searchParams.delete('layout');
  url.hash = '';
  window.history.replaceState(null, '', url);
  window.location.reload();
}

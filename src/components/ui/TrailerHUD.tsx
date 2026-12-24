import React, { useEffect, useSyncExternalStore } from 'react';
import { Link2, Link2Off, Lock, Truck } from 'lucide-react';
import { usePadHints } from '../../utils/gamepad';
import { isUiModalOpen } from '../../utils/uiModal';
import { getTrailerHud, requestTrailerAction, subscribeTrailerHud, type TrailerAction } from '../../utils/trailer';
import { TRAILERS } from '../../utils/trailerTypes';
import { getBogdanShuttleSnapshot, subscribeBogdanShuttle } from '../../utils/bogdanShuttle';

const ACTIONS: Record<TrailerAction, { label: string; icon: React.ReactNode }> = {
  hitch: { label: 'Zapnij', icon: <Link2 size={13} /> },
  unhitch: { label: 'Odepnij', icon: <Link2Off size={13} /> },
  strap: { label: 'Zabezpiecz auto i wysiądź', icon: <Lock size={13} /> },
};

/** Trailer hints and its one context action: key K or this button (the same on a phone) */
export const TrailerHUD: React.FC<{ active: boolean }> = React.memo(({ active }) => {
  const { action, hint, type } = useSyncExternalStore(subscribeTrailerHud, getTrailerHud);
  const padHints = usePadHints();
  const shuttle = useSyncExternalStore(subscribeBogdanShuttle, getBogdanShuttleSnapshot).phase;

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyK' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      requestTrailerAction();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);

  // Bogdan's own question and ride status use the same place
  if (!active || (!action && !hint) || (shuttle !== 'idle' && shuttle !== 'returning')) return null;
  return (
    <div className="track-timer-overlay trailer-hud" role="status">
      <div className="track-timer-bar">
        <Truck size={16} className="track-timer-icon-amber" />
        {hint && <span>{hint}</span>}
        {action && (
          <button className="btn-emerald small" onClick={requestTrailerAction}>
            {ACTIONS[action].icon}
            <span>{ACTIONS[action].label}{action !== 'strap' && ` ${TRAILERS[type].whom}`} [{padHints ? '✚←' : 'K'}]</span>
          </button>
        )}
      </div>
    </div>
  );
});

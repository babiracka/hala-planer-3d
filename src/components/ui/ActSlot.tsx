import React, { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useIsMobile } from '../../utils/mobileControls';
import './actStack.css';

/**
 * Everything one can do here shares one column, in the order it turned up. With a place of its own for each the
 * buttons lay on top of each other wherever two of them met (a petrol station has five).
 */
let host: HTMLElement | null = null;
const listeners = new Set<() => void>();
const setHost = (el: HTMLElement | null): void => { host = el; listeners.forEach((fn) => fn()); };
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export const ActStack: React.FC = () => <div className="act-stack" ref={setHost} />;

/** Its children go into the column. `own`: on a computer they have a place of their own, away from it */
export const ActSlot: React.FC<{ children: React.ReactNode; own?: boolean }> = ({ children, own }) => {
  const at = useSyncExternalStore(subscribe, () => host);
  const touch = useIsMobile();
  return at && (touch || !own) ? createPortal(children, at) : <>{children}</>;
};

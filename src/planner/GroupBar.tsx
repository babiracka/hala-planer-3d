import React from 'react';
import { Copy, Lock, LockOpen, RotateCcw, RotateCw, Trash2 } from 'lucide-react';

/** What can be done with several selected objects */
export const GroupBar: React.FC<{
  count: number;
  locked: boolean;
  onTurn: (by: number) => void;
  onCopy: () => void;
  onLock: () => void;
  onDelete: () => void;
}> = ({ count, locked, onTurn, onCopy, onLock, onDelete }) => {
  const button = (label: string, icon: React.ReactNode, act: () => void) => (
    <button type="button" className="btn-secondary" title={label} aria-label={label} onClick={(e) => { e.currentTarget.blur(); act(); }}>{icon}</button>
  );
  return (
    <>
      <strong>Zaznaczone: {count}</strong>
      {button('Obróć razem o 90° w lewo', <RotateCcw size={16} />, () => onTurn(Math.PI / 2))}
      {button('Obróć razem o 90° w prawo', <RotateCw size={16} />, () => onTurn(-Math.PI / 2))}
      {button('Weź kopię (Ctrl+D)', <Copy size={16} />, onCopy)}
      {button(locked ? 'Odblokuj (L)' : 'Zablokuj (L)', locked ? <LockOpen size={16} /> : <Lock size={16} />, onLock)}
      {button('Usuń (Delete)', <Trash2 size={16} />, onDelete)}
    </>
  );
};

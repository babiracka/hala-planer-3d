import React, { useState } from 'react';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical,
  AlignVerticalSpaceAround, Copy, Lock, LockOpen, PackagePlus, RotateCcw, RotateCw, Trash2, type LucideIcon,
} from 'lucide-react';
import type { SceneObject } from '../types';
import { alignedTo, centred, spread } from './align';
import { editGroup, type Patches } from './group';

type Members = readonly SceneObject[];
/** Sides as they are on the screen */
const ALIGN: Array<[string, LucideIcon, (m: Members) => Patches]> = [
  ['Wyrównaj do lewej', AlignStartVertical, (m) => alignedTo(m, 'left')],
  ['Środki w jednej kolumnie', AlignCenterVertical, (m) => centred(m, 'up')],
  ['Wyrównaj do prawej', AlignEndVertical, (m) => alignedTo(m, 'right')],
  ['Wyrównaj do góry', AlignStartHorizontal, (m) => alignedTo(m, 'up')],
  ['Środki w jednym rzędzie', AlignCenterHorizontal, (m) => centred(m, 'across')],
  ['Wyrównaj do dołu', AlignEndHorizontal, (m) => alignedTo(m, 'down')],
  ['Równe odstępy w poziomie', AlignHorizontalSpaceAround, (m) => spread(m, 'across')],
  ['Równe odstępy w pionie', AlignVerticalSpaceAround, (m) => spread(m, 'up')],
];

/** What can be done with several selected objects */
export const GroupBar: React.FC<{
  members: Members;
  onTurn: (by: number) => void;
  onCopy: () => void;
  onSaveSet: (name: string) => void;
  onLock: () => void;
  onDelete: () => void;
}> = ({ members, onTurn, onCopy, onSaveSet, onLock, onDelete }) => {
  const [open, setOpen] = useState<'align' | 'save' | null>(null);
  const locked = members.every((o) => o.locked);
  const loose = members.filter((o) => o.kind !== 'installation').length;
  const button = (label: string, Icon: LucideIcon, act: () => void, more?: { active?: boolean; disabled?: boolean }) => (
    <button
      key={label}
      type="button"
      className={`btn-secondary ${more?.active ? 'active' : ''}`}
      title={label}
      aria-label={label}
      aria-expanded={more?.active}
      disabled={more?.disabled}
      onClick={(e) => { e.currentTarget.blur(); act(); }}
    >
      <Icon size={16} />
    </button>
  );
  return (
    <div className="group-bar">
      {open === 'align' && (
        <div>{ALIGN.map(([label, icon, patches], i) => button(label, icon, () => editGroup(patches(members)), { disabled: loose < (i < 6 ? 2 : 3) }))}</div>
      )}
      {open === 'save' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveSet(String(new FormData(e.currentTarget).get('name') ?? ''));
            setOpen(null);
          }}
        >
          <input name="name" autoFocus maxLength={40} placeholder="Nazwa zestawu" aria-label="Nazwa zestawu" onKeyDown={(e) => { if (e.key === 'Escape') setOpen(null); }} />
          <button type="submit" className="btn-primary">Zapisz</button>
        </form>
      )}
      <div>
        <strong>Zaznaczone: {members.length}</strong>
        {button('Wyrównaj i rozstaw', AlignStartVertical, () => setOpen(open === 'align' ? null : 'align'), { active: open === 'align' })}
        {button('Obróć razem o 90° w lewo', RotateCcw, () => onTurn(Math.PI / 2))}
        {button('Obróć razem o 90° w prawo', RotateCw, () => onTurn(-Math.PI / 2))}
        {button('Weź kopię (Ctrl+D)', Copy, onCopy)}
        {button('Zapisz jako zestaw w katalogu', PackagePlus, () => setOpen(open === 'save' ? null : 'save'), { active: open === 'save' })}
        {button(locked ? 'Odblokuj (L)' : 'Zablokuj (L)', locked ? LockOpen : Lock, onLock)}
        {button('Usuń (Delete)', Trash2, onDelete)}
      </div>
    </div>
  );
};

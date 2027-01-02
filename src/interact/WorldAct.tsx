import React, { useLayoutEffect, useRef } from 'react';
import { dropAct, putAct, useWorldIcons, type Act, type Anchor } from './store';

interface Props extends Omit<Act, 'group' | 'at'> {
  group?: string;
  /** Null: it has no place in the world, and the button stays */
  at: Anchor | null;
  /** What is shown where there are no icons in the world */
  children?: React.ReactNode;
}

/** An action as an icon on its object in the world. On a computer, or without a place, its children are shown instead */
export const WorldAct: React.FC<Props> = ({ children, ...props }) => {
  const on = useWorldIcons() && props.at !== null;
  const { id, group = id, icon, label, title, disabled, progress, keyLabel, live, order } = props;
  const latest = useRef(props);
  latest.current = props;
  const holds = props.hold !== undefined;

  useLayoutEffect(() => {
    if (!on) return;
    putAct({
      id, group, icon, label, title, disabled, progress, keyLabel, live, order,
      at: () => { const { at } = latest.current; return typeof at === 'function' ? at() : at; },
      run: () => latest.current.run?.(),
      hold: holds ? (down) => latest.current.hold?.(down) : undefined,
    });
  }, [on, id, group, icon, label, title, disabled, progress, keyLabel, live, order, holds]);
  // Apart from the one above: an action that only changes its words keeps its place and the finger on it
  useLayoutEffect(() => (on ? () => dropAct(id) : undefined), [on, id]);

  return on ? null : <>{children}</>;
};

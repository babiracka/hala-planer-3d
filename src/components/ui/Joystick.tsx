import React, { useEffect, useRef } from 'react';
import { mountStick, STICK_RADIUS, type StickAt } from '../../utils/touchLook';
import './Joystick.css';

interface Props {
  /** -1..1 each, +x right, +y up; `full`: pushed to the edge. Zeros once the thumb is off. Has to stay the same function */
  onMove: (x: number, y: number, full: boolean) => void;
  className?: string;
}

/**
 * The left thumb's stick. It moves without rendering anything. The fingers are read over the picture itself
 * (touchLook.ts), so a tap in its zone still reaches the world behind it.
 */
export const Joystick: React.FC<Props> = React.memo(({ onMove, className = '' }) => {
  const ring = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLElement>(null);
  useEffect(() => mountStick((at: StickAt | null) => {
    const el = ring.current;
    if (el && knob.current) {
      el.classList.toggle('held', at !== null);
      el.classList.toggle('full', at?.full ?? false);
      el.style.left = at ? `${at.left - STICK_RADIUS}px` : '';
      el.style.top = at ? `${at.top - STICK_RADIUS}px` : '';
      knob.current.style.transform = at ? `translate(${at.x * STICK_RADIUS}px, ${-at.y * STICK_RADIUS}px)` : '';
    }
    onMove(at?.x ?? 0, at?.y ?? 0, at?.full ?? false);
  }), [onMove]);
  return (
    <div ref={ring} className={`joystick ${className}`} style={{ '--joystick-size': `${STICK_RADIUS * 2}px` } as React.CSSProperties} aria-hidden="true">
      <i ref={knob} />
    </div>
  );
});

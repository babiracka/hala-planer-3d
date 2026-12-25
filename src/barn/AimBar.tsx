import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import './barn.css';

/** The spanner's pointer: this long from one end to the other (s), and the share of the bar that counts */
const SWEEP_S = 1.15;
const GREEN = 0.2;

export interface AimBarHandle {
  /** The button was pressed: is the pointer on the green? If so, the green moves on */
  hit: () => boolean;
}

/** Bolts: press when the pointer is on the green */
export const AimBar = forwardRef<AimBarHandle>((_props, ref) => {
  const pointer = useRef<HTMLElement>(null);
  const since = useRef(performance.now());
  const [green, setGreen] = useState(0.4);
  const [missed, setMissed] = useState(false);
  const where = (): number => {
    const t = ((performance.now() - since.current) / 1000 / SWEEP_S) % 2;
    return t < 1 ? t : 2 - t;
  };
  useImperativeHandle(ref, () => ({
    hit: () => {
      const off = Math.abs(where() - green) > GREEN / 2;
      setMissed(off);
      if (!off) setGreen(0.15 + Math.random() * 0.7);
      return !off;
    },
  }));
  useEffect(() => {
    let frame = 0;
    const move = () => {
      if (pointer.current) pointer.current.style.left = `${where() * 100}%`;
      frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className={`barn-bar ${missed ? 'missed' : ''}`}>
      <span style={{ left: `${(green - GREEN / 2) * 100}%`, width: `${GREEN * 100}%` }} />
      <i ref={pointer} />
    </div>
  );
});
AimBar.displayName = 'AimBar';

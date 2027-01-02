import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUp, ChevronsDown, Hand } from 'lucide-react';
import { usePadHints } from '../../utils/gamepad';
import { closeWheel, getWheel, openWheel, pointWheel, subscribeWheel } from '../../utils/gestureWheel';
import { askJump, WHEEL_GESTURES, localMoves } from '../../utils/playerMoves';
import { mobileWalkInput, useWakeLock } from '../../utils/mobileControls';
import { pastDead } from '../../utils/touchLook';
import { Joystick } from './Joystick';
import './OnFootControls.css';

const R_OUT = 178;
const R_IN = 66;
const R_ICON = 124;
const STEP = (Math.PI * 2) / WHEEL_GESTURES.length;
/** Finger travel (px) that turns a tap on the button into "hold and slide" */
const SLIDE = 14;

const at = (r: number, a: number): string => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;

const SEGMENTS = WHEEL_GESTURES.map((_, i) => {
  const a0 = (i - 0.5) * STEP + 0.015;
  const a1 = (i + 0.5) * STEP - 0.015;
  return `M${at(R_IN, a0)} L${at(R_OUT, a0)} A${R_OUT} ${R_OUT} 0 0 1 ${at(R_OUT, a1)} L${at(R_IN, a1)} A${R_IN} ${R_IN} 0 0 0 ${at(R_IN, a0)}Z`;
});

const GestureWheel: React.FC = () => {
  const { open, touch, selected } = useSyncExternalStore(subscribeWheel, getWheel);
  const padHints = usePadHints();
  if (!open) return null;
  const chosen = selected >= 0 ? WHEEL_GESTURES[selected] : null;
  return (
    <div
      className={`gesture-wheel ${touch ? 'touch' : ''}`}
      role="menu"
      aria-label="Gesty"
      onPointerDown={(e) => pointWheel(e.clientX, e.clientY)}
      onPointerMove={(e) => touch && pointWheel(e.clientX, e.clientY)}
      onPointerUp={() => touch && closeWheel(true)}
      onPointerCancel={() => closeWheel(false)}
    >
      <svg viewBox="-190 -190 380 380">
        <circle className="hub" r={R_IN - 5} />
        {WHEEL_GESTURES.map((g, i) => {
          const a = i * STEP;
          return (
            <g key={g.id} className={i === selected ? 'segment selected' : 'segment'}>
              <path d={SEGMENTS[i]} />
              <text x={Math.sin(a) * R_ICON} y={-Math.cos(a) * R_ICON} textAnchor="middle" dominantBaseline="central">
                {g.icon}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="gesture-wheel-name">
        {chosen ? (
          <strong>{chosen.label}</strong>
        ) : (
          <span>{touch ? 'Wybierz gest' : padHints ? 'Wychyl prawą gałkę' : 'Przesuń mysz'}</span>
        )}
      </div>
    </div>
  );
};

const walk = (x: number, y: number, full: boolean): void => {
  const push = Math.hypot(x, y);
  const gain = push > 0 ? pastDead(push) / push : 0;
  mobileWalkInput.moveX = x * gain;
  mobileWalkInput.moveY = y * gain;
  mobileWalkInput.run = full;
};

/** Gesture wheel, plus the walking stick and gesture / jump / crouch buttons on touch screens. Mounted only while on foot */
export const OnFootControls: React.FC<{ isMobile: boolean }> = React.memo(({ isMobile }) => {
  useWakeLock(isMobile);
  const [crouched, setCrouched] = useState(false);
  const start = useRef<{ x: number; y: number; slid: boolean } | null>(null);

  useEffect(() => {
    localMoves.touchCrouch = isMobile && crouched;
  }, [isMobile, crouched]);
  useEffect(
    () => () => {
      localMoves.touchCrouch = false;
      closeWheel(false);
    },
    []
  );

  return (
    <>
      <GestureWheel />
      {isMobile && <Joystick onMove={walk} className="walking" />}
      {isMobile && (
        <div className="onfoot-buttons" onContextMenu={(e) => e.preventDefault()}>
          <button
            type="button"
            aria-label="Gesty"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              start.current = { x: e.clientX, y: e.clientY, slid: false };
              openWheel(true);
            }}
            onPointerMove={(e) => {
              const s = start.current;
              if (!s) return;
              s.slid ||= Math.hypot(e.clientX - s.x, e.clientY - s.y) > SLIDE;
              if (s.slid) pointWheel(e.clientX, e.clientY);
            }}
            onPointerUp={() => {
              // A tap leaves the wheel open for a second tap
              if (start.current?.slid) closeWheel(true);
              start.current = null;
            }}
            onPointerCancel={() => {
              start.current = null;
              closeWheel(false);
            }}
          >
            <Hand size={20} />
            <span>Gest</span>
          </button>
          <button type="button" aria-label="Skok" onPointerDown={askJump}>
            <ArrowUp size={20} />
            <span>Skok</span>
          </button>
          <button
            type="button"
            aria-label="Kucanie"
            aria-pressed={crouched}
            className={crouched ? 'active' : ''}
            onClick={() => setCrouched((v) => !v)}
          >
            <ChevronsDown size={20} />
            <span>{crouched ? 'Wstań' : 'Kucnij'}</span>
          </button>
        </div>
      )}
    </>
  );
});

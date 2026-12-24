import React from 'react';
import type { Note } from './notes';

/** How far the arrow turns for a hairpin and grades 1-6 (degrees) */
const TURN = [178, 125, 98, 76, 56, 38, 20];
const COLORS = ['#f43f5e', '#f43f5e', '#fb923c', '#fbbf24', '#fbbf24', '#4ade80', '#4ade80'];

/** An arrow bent as much as the road, with the grade next to it */
export const NoteIcon: React.FC<{ note: Note; size: number }> = ({ note, size }) => {
  const { dir, grade, crest } = note;
  const color = dir ? COLORS[grade] : '#7dd3fc';
  if (!dir) {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" aria-hidden="true">
        <path d="M5 36 Q24 6 43 36" /><path d="M24 40V28m-5 5 5-6 5 6" strokeWidth="3.5" />
      </svg>
    );
  }
  const a = (TURN[grade] * Math.PI) / 180;
  // Up, round an arc to the right, and on; a left-hander is mirrored
  const r = grade <= 1 ? 7 : 10;
  const [x0, y0] = [15, 24];
  const [x, y] = [x0 + r * (1 - Math.cos(a)), y0 - r * Math.sin(a)];
  const [ux, uy] = [Math.sin(a), -Math.cos(a)];
  const [ex, ey] = [x + ux * 9, y + uy * 9];
  const wing = (s: 1 | -1) => `${ex - ux * 7 - s * uy * 6} ${ey - uy * 7 + s * ux * 6}`;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g transform={dir < 0 ? 'translate(48 0) scale(-1 1)' : undefined}>
        <path d={`M${x0} 44V${y0}A${r} ${r} 0 0 1 ${x} ${y}L${ex} ${ey}`} />
        <path d={`M${wing(1)}L${ex + ux} ${ey + uy}L${wing(-1)}`} strokeWidth="4" />
      </g>
      {crest && <path d="M27 45q8-11 16 0" stroke="#7dd3fc" strokeWidth="3.5" />}
    </svg>
  );
};

import React, { useRef, useState } from 'react';
import { beep } from '../gambling/sound';
import { after, BOARD_R, botDart, hitAt, ORDER, RINGS, START, sway, type Hit } from './darts';
import { type MatchProps, useAimKeys, useCanvas } from './match';
import { gauss, type Side } from './pool';

const SIZE = BOARD_R * 2;
/** Between the opponent's darts, and before the darts come out of the board (s) */
const BOT_PACE = 0.9;
const LOOK = 1.3;
const FLIGHT = 0.18;
/** What the sight does not show (mm) */
const LUCK = 3;

function drawBoard(ctx: CanvasRenderingContext2D): void {
  const part = (a0: number, a1: number, r0: number, r1: number, fill: string) => {
    ctx.beginPath();
    ctx.arc(0, 0, r1, a0, a1);
    ctx.arc(0, 0, r0, a1, a0, true);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  part(0, Math.PI * 2, 0, BOARD_R, '#121416');
  const half = Math.PI / 20;
  ORDER.forEach((n, i) => {
    const a = i * 2 * half - Math.PI / 2;
    const dark = i % 2 === 0;
    part(a - half, a + half, RINGS.outer, RINGS.double0, dark ? '#1f2226' : '#efe2c0');
    part(a - half, a + half, RINGS.treble0, RINGS.treble1, dark ? '#c4213b' : '#16875c');
    part(a - half, a + half, RINGS.double0, RINGS.double1, dark ? '#c4213b' : '#16875c');
    ctx.fillStyle = '#f4f1e6';
    ctx.font = '700 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), Math.cos(a) * 196, Math.sin(a) * 196 + 2);
  });
  part(0, Math.PI * 2, 0, RINGS.outer, '#16875c');
  part(0, Math.PI * 2, 0, RINGS.bull, '#c4213b');
}

function drawDart(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, flight: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1 + flight * 2, 1 + flight * 2);
  ctx.strokeStyle = '#d7dce0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(13, 19);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(10, 14);
  ctx.lineTo(28, 24);
  ctx.lineTo(24, 30);
  ctx.lineTo(16, 36);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

interface View { left: [number, number]; turn: Side; darts: Hit[]; text: string }

export const DartsGame: React.FC<MatchProps> = ({ first, touch, onEnd }) => {
  const [view, setView] = useState<View>({ left: [START, START], turn: first, darts: [], text: first === 0 ? 'Ty zaczynasz' : 'Zaczyna rywal' });
  /** The same, for the frame loop: ahead of what React has drawn */
  const now = useRef(view);
  const g = useRef({ aim: { x: 0, y: -103 }, t: Math.random() * 100, wait: BOT_PACE, flown: 1, start: START, done: false, over: false });
  const show = (next: View) => { now.current = next; setView(next); };

  const land = (hit: Hit) => {
    const { left, turn, darts } = now.current;
    const s = g.current;
    const rest = after(left[turn], hit);
    const all = [...darts, hit];
    const scores: [number, number] = [...left];
    scores[turn] = rest ?? s.start;
    let text = turn === 0 ? `Trafiasz: ${hit.label}` : `Rywal trafia: ${hit.label}`;
    if (rest === null) text = turn === 0 ? 'Za dużo! Kolejka przepada' : 'Rywal rzucił za dużo';
    s.flown = 0;
    beep(rest === null || !hit.points ? 190 : 340, 0, 0.07, 0.16);
    s.over = rest === 0;
    s.done = s.over || rest === null || all.length === 3;
    s.wait = s.done ? LOOK : BOT_PACE;
    show({ left: scores, turn, darts: all, text });
  };
  const next = () => {
    const { left, turn, text } = now.current;
    const other: Side = turn === 0 ? 1 : 0;
    Object.assign(g.current, { done: false, start: left[other], wait: BOT_PACE });
    show({ left, turn: other, darts: [], text: other === 0 ? 'Twoja kolej' : text });
  };
  const eye = () => {
    const { aim, t } = g.current;
    const w = sway(t);
    return { x: aim.x + w.x, y: aim.y + w.y };
  };
  const canThrow = () => now.current.turn === 0 && !g.current.done && g.current.flown >= 1;
  const throwDart = () => {
    if (!canThrow()) return;
    const at = eye();
    land(hitAt(at.x + gauss() * LUCK, at.y + gauss() * LUCK));
  };

  const canvas = useCanvas(SIZE, SIZE, (ctx, dt) => {
    const s = g.current;
    s.t += dt;
    s.flown = Math.min(1, s.flown + dt / FLIGHT);
    if (s.done || now.current.turn === 1) {
      s.wait -= dt;
      if (s.wait <= 0) {
        if (s.over) {
          if (s.wait > -100) { s.wait = Infinity; onEnd(now.current.turn === 0); }
        } else if (s.done) next();
        else land(botDart(now.current.left[1]));
      }
    }
    ctx.translate(BOARD_R, BOARD_R);
    drawBoard(ctx);
    const { darts, turn } = now.current;
    darts.forEach((d, i) => drawDart(ctx, d.x, d.y, turn === 0 ? '#e8b923' : '#3b82f6', i === darts.length - 1 ? 1 - s.flown : 0));
    if (!canThrow()) return;
    const at = eye();
    for (const [width, color] of [[6, '#0b0d0c'], [3, '#ffffff']] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(at.x, at.y, 13, 0, Math.PI * 2);
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(at.x + x * 7, at.y + y * 7); ctx.lineTo(at.x + x * 22, at.y + y * 22); }
      ctx.stroke();
    }
  });

  const aimAt = (x: number, y: number) => {
    const k = Math.min(1, (BOARD_R - 15) / (Math.hypot(x, y) || 1));
    g.current.aim = { x: x * k, y: y * k };
  };
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    const box = e.currentTarget.getBoundingClientRect();
    const k = SIZE / box.width;
    // Above a finger, not under it
    aimAt((e.clientX - box.left) * k - BOARD_R, (e.clientY - box.top) * k - BOARD_R - (e.pointerType === 'touch' ? 60 : 0));
    if (e.type === 'pointerup') throwDart();
  };
  useAimKeys((dx, dy, pace) => aimAt(g.current.aim.x + dx * 4 * pace, g.current.aim.y + dy * 4 * pace), throwDart);

  return (
    <>
      <div className="bar-score darts">
        {([0, 1] as const).map((side) => (
          <div key={side} className={view.turn === side ? 'on' : ''}>
            <strong>{side === 0 ? 'Ty' : 'Rywal'}</strong>
            <b>{view.left[side]}</b>
            <span>{view.turn === side ? [0, 1, 2].map((i) => view.darts[i]?.label ?? '–').join('  ') : ' '}</span>
          </div>
        ))}
      </div>
      <canvas ref={canvas} className="bar-canvas darts" onPointerDown={point} onPointerMove={point} onPointerUp={point} aria-label="Tarcza do rzutek" />
      <p className="bar-text" role="status">{view.text}</p>
      <p className="bar-help">Zejdź z {START} dokładnie do zera, po trzy rzutki na kolejkę. {touch ? 'Przeciągnij palcem, puść, żeby rzucić.' : 'Celuj myszą lub strzałkami, rzut: klik albo Enter.'}</p>
    </>
  );
};

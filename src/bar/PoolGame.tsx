import React, { useEffect, useRef, useState } from 'react';
import { beep } from '../gambling/sound';
import {
  advance, BALL_R, botShot, groupFor, groupOf, isRolling, leftOf, newPool, POCKETS, settle, shoot, sight, TABLE_H, TABLE_W,
  type Pool, type Side, type Verdict,
} from './pool';
import { type MatchProps, useAimKeys, useCanvas } from './match';

const RAIL = 11;
const COLORS = ['#f7f3e6', '#e8b923', '#1f55b5', '#c62f2f', '#5b3a94', '#e07020', '#1c7a45', '#7c2430', '#16181b'];
const BOT_THINKS = 1100;
const [W, H] = [TABLE_W + RAIL * 2, TABLE_H + RAIL * 2];
/** On a phone held upright the table stands on its end: the balls are twice as large */
const UPRIGHT = window.matchMedia('(orientation: portrait) and (max-width: 600px)');

function useUpright(): boolean {
  const [on, setOn] = useState(UPRIGHT.matches);
  useEffect(() => {
    const update = () => setOn(UPRIGHT.matches);
    UPRIGHT.addEventListener('change', update);
    return () => UPRIGHT.removeEventListener('change', update);
  }, []);
  return on;
}

const WORDS: Record<Side, Record<Exclude<Verdict, 'over'>, string>> = {
  0: { on: 'Wbite, grasz dalej', miss: 'Pudło, gra rywal', foul: 'Faul: nie ta bila, gra rywal', scratch: 'Faul: wpadła biała, gra rywal' },
  1: { on: 'Rywal wbił i gra dalej', miss: 'Rywal spudłował, grasz ty', foul: 'Faul rywala, grasz ty', scratch: 'Rywal wbił białą, grasz ty' },
};

function drawBall(ctx: CanvasRenderingContext2D, n: number, x: number, y: number, r: number, upright: boolean): void {
  const color = COLORS[n > 8 ? n - 8 : n];
  const disc = (radius: number, fill: string) => { ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); };
  disc(r, n > 8 ? COLORS[0] : color);
  if (n > 8) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillRect(x - r, y - r * 0.6, r * 2, r * 1.2);
    ctx.restore();
  }
  if (!n) return;
  disc(r * 0.55, COLORS[0]);
  ctx.fillStyle = '#16181b';
  ctx.font = `800 ${r * 0.85}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.save();
  ctx.translate(x, y);
  if (upright) ctx.rotate(-Math.PI / 2);
  ctx.fillText(String(n), 0, r * 0.06);
  ctx.restore();
}

function drawTable(ctx: CanvasRenderingContext2D, p: Pool, aim: { angle: number; power: number } | null, upright: boolean): void {
  ctx.fillStyle = '#5a3218';
  ctx.beginPath();
  ctx.roundRect(-RAIL, -RAIL, TABLE_W + RAIL * 2, TABLE_H + RAIL * 2, 7);
  ctx.fill();
  ctx.fillStyle = '#0a4a37';
  ctx.fillRect(-4, -4, TABLE_W + 8, TABLE_H + 8);
  ctx.fillStyle = '#12805c';
  ctx.fillRect(0, 0, TABLE_W, TABLE_H);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.fillRect(TABLE_W / 4 - 0.2, 0, 0.4, TABLE_H);
  ctx.fillStyle = '#0b0d0c';
  for (const h of POCKETS) { ctx.beginPath(); ctx.arc(h.x, h.y, 6.6, 0, Math.PI * 2); ctx.fill(); }

  const cue = p.balls[0];
  if (aim) {
    const s = sight(p, aim.angle);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(cue.x, cue.y);
    ctx.lineTo(s.x, s.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s.x, s.y, BALL_R, 0, Math.PI * 2);
    ctx.stroke();
    if (s.ball) {
      const [dx, dy] = [(s.ball.x - s.x) / (BALL_R * 2), (s.ball.y - s.y) / (BALL_R * 2)];
      ctx.beginPath();
      ctx.moveTo(s.ball.x, s.ball.y);
      ctx.lineTo(s.ball.x + dx * 22, s.ball.y + dy * 22);
      ctx.stroke();
    }
  }
  for (const b of p.balls) {
    if (b.out) continue;
    ctx.beginPath();
    ctx.ellipse(b.x + 0.8, b.y + 1, BALL_R, BALL_R, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.fill();
    drawBall(ctx, b.n, b.x, b.y, BALL_R, upright);
  }
  if (aim) {
    ctx.save();
    ctx.translate(cue.x, cue.y);
    ctx.rotate(aim.angle);
    const back = BALL_R + 2 + aim.power * 18;
    ctx.fillStyle = '#d9a860';
    ctx.beginPath();
    ctx.moveTo(-back, -0.6);
    ctx.lineTo(-back - 95, -1.5);
    ctx.lineTo(-back - 95, 1.5);
    ctx.lineTo(-back, 0.6);
    ctx.fill();
    ctx.fillStyle = '#4a90d9';
    ctx.fillRect(-back, -0.6, 1.6, 1.2);
    ctx.restore();
  }
}

export const PoolGame: React.FC<MatchProps> = ({ first, touch, onEnd }) => {
  const [pool] = useState(() => newPool(first));
  const aim = useRef({ angle: 0, power: 0.6 });
  const [power, setPower] = useState(aim.current.power);
  const [text, setText] = useState(first === 0 ? 'Ty rozbijasz' : 'Rozbija rywal');
  const [rolling, setRolling] = useState(false);
  const moving = useRef(false);
  const wait = useRef(BOT_THINKS);
  const bot = useRef<{ angle: number; power: number } | null>(null);
  const myShot = !rolling && pool.turn === 0 && pool.winner === null;

  const hit = (angle: number, strength: number) => {
    shoot(pool, angle, strength);
    beep(520, 0, 0.05, 0.05 + 0.1 * strength);
    moving.current = true;
    setRolling(true);
  };
  const fire = () => { if (!moving.current && pool.turn === 0 && pool.winner === null) hit(aim.current.angle, aim.current.power); };
  const changePower = (to: number) => {
    aim.current.power = Math.max(0.05, Math.min(1, to));
    setPower(aim.current.power);
  };

  const upright = useUpright();
  const canvas = useCanvas(upright ? H : W, upright ? W : H, (ctx, dt) => {
    if (moving.current) {
      const down = pool.shot.potted.length;
      pool.shot.hit = 0;
      advance(pool, dt);
      if (pool.shot.hit > 25) beep(1700, 0, 0.03, Math.min(0.12, pool.shot.hit / 3000));
      if (pool.shot.potted.length > down) beep(150, 0, 0.16, 0.16);
      if (!isRolling(pool)) {
        const who = pool.turn;
        const verdict = settle(pool);
        moving.current = false;
        wait.current = BOT_THINKS;
        bot.current = null;
        setRolling(false);
        if (verdict === 'over') onEnd(pool.winner === 0);
        else setText(WORDS[who][verdict]);
      }
    } else if (pool.turn === 1 && pool.winner === null) {
      bot.current ??= botShot(pool);
      wait.current -= dt * 1000;
      if (wait.current <= 0) hit(bot.current.angle, bot.current.power);
    }
    if (upright) {
      ctx.translate(H, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.translate(RAIL, RAIL);
    drawTable(ctx, pool, moving.current || pool.winner !== null ? null : pool.turn === 0 ? aim.current : bot.current, upright);
  });

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.buttons) return;
    const box = e.currentTarget.getBoundingClientRect();
    const scale = (upright ? H : W) / box.width;
    const [px, py] = [(e.clientX - box.left) * scale, (e.clientY - box.top) * scale];
    const [x, y] = upright ? [py - RAIL, H - px - RAIL] : [px - RAIL, py - RAIL];
    const cue = pool.balls[0];
    if (Math.hypot(x - cue.x, y - cue.y) > BALL_R) aim.current.angle = Math.atan2(y - cue.y, x - cue.x);
  };
  useAimKeys((dx, dy, pace) => {
    if (dx) aim.current.angle += dx * 0.0025 * pace;
    if (dy) changePower(aim.current.power - dy * 0.05);
  }, fire);

  return (
    <>
      <div className="bar-score">
        {([0, 1] as const).map((side) => <PoolScore key={side} pool={pool} side={side} />)}
      </div>
      <canvas ref={canvas} className={`bar-canvas pool ${upright ? 'upright' : ''}`} onPointerDown={point} onPointerMove={point} aria-label="Stół bilardowy" />
      <p className="bar-text" role="status">{text}</p>
      <div className="bar-row">
        <label className="pool-power">
          <span>Siła {Math.round(power * 100)}%</span>
          <input type="range" min={5} max={100} value={Math.round(power * 100)} disabled={!myShot} onChange={(e) => changePower(Number(e.target.value) / 100)} />
        </label>
        <button type="button" className="gamble-main" disabled={!myShot} onClick={fire}>Uderz</button>
      </div>
      <p className="bar-help">{touch ? 'Przeciągnij palcem po stole, żeby wycelować.' : 'Celuj myszą z wciśniętym przyciskiem albo ← →. Siła: ↑ ↓, uderzenie: Enter.'}</p>
    </>
  );
};

const PoolScore: React.FC<{ pool: Pool; side: Side }> = ({ pool, side }) => {
  const group = groupFor(pool, side);
  const left = leftOf(pool, side);
  return (
    <div className={pool.turn === side && pool.winner === null ? 'on' : ''}>
      <strong>{side === 0 ? 'Ty' : 'Rywal'}</strong>
      <span>{!group ? 'Stół otwarty' : left ? `${group === 'solid' ? 'Pełne' : 'Połówki'}, zostało ${left}` : 'Zostaje czarna ósemka'}</span>
      {group && (
        <span className="pool-left" aria-hidden>
          {pool.balls.filter((b) => !b.out && (left ? groupOf(b.n) === group : b.n === 8)).map((b) => (
            <i key={b.n} className={b.n > 8 ? 'half' : ''} style={{ '--ball': COLORS[b.n > 8 ? b.n - 8 : b.n] } as React.CSSProperties} />
          ))}
        </span>
      )}
    </div>
  );
};

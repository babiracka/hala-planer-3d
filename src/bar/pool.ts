/** Eight-ball by pub rules: the balls, the rules and the opponent. Lengths in cm. No React, no drawing */

export const TABLE_W = 254;
export const TABLE_H = 127;
export const BALL_R = 2.86;
export const MAX_SPEED = 650;
const HEAD_X = TABLE_W / 4;
const FOOT_X = TABLE_W * 0.72;
/** A ball whose centre comes this near a pocket's centre is gone. The middle ones lie behind the cushion: balls roll past */
export const POCKETS = [
  { x: 0, y: 0, r: 7.4 }, { x: TABLE_W / 2, y: -3.5, r: 6.3 }, { x: TABLE_W, y: 0, r: 7.4 },
  { x: 0, y: TABLE_H, r: 7.4 }, { x: TABLE_W / 2, y: TABLE_H + 3.5, r: 6.3 }, { x: TABLE_W, y: TABLE_H, r: 7.4 },
] as const;
const MOUTH = 6;
/** Rolling: a steady loss (cm/s²) and one that grows with speed (1/s) */
const ROLL = 35;
const DRAG = 0.25;
const CUSHION = 0.78;
const BOUNCE = 0.95;
/** Furthest a ball goes in one step: contacts are found this exactly */
const STEP = 0.2;

export interface Ball { n: number; x: number; y: number; vx: number; vy: number; out: boolean }
export type Group = 'solid' | 'stripe';
export type Side = 0 | 1;
export const groupOf = (n: number): Group | null => (n === 0 || n === 8 ? null : n < 8 ? 'solid' : 'stripe');

export interface Shot { first: number | null; potted: number[]; /** Loudest contact since it was last read (cm/s) */ hit: number }
export interface Pool {
  balls: Ball[];
  turn: Side;
  /** Balls of side 0, the other has the rest; null = nobody has potted yet */
  group: Group | null;
  opening: boolean;
  winner: Side | null;
  shot: Shot;
}

export function newPool(turn: Side): Pool {
  const cue: Ball = { n: 0, x: HEAD_X, y: TABLE_H / 2, vx: 0, vy: 0, out: false };
  const rack = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
  const balls = [cue];
  for (let row = 0, i = 0; row < 5; row++) {
    for (let k = 0; k <= row; k++, i++) {
      balls.push({
        n: rack[i], vx: 0, vy: 0, out: false,
        x: FOOT_X + row * (BALL_R * 1.76) + Math.random() * 0.02,
        y: TABLE_H / 2 + (k - row / 2) * (BALL_R * 2 + 0.06) + Math.random() * 0.02,
      });
    }
  }
  return { balls, turn, group: null, opening: true, winner: null, shot: { first: null, potted: [], hit: 0 } };
}

export function groupFor(p: Pool, side: Side): Group | null {
  if (!p.group) return null;
  return side === 0 ? p.group : p.group === 'solid' ? 'stripe' : 'solid';
}
export const leftOf = (p: Pool, side: Side): number => {
  const g = groupFor(p, side);
  return g ? p.balls.filter((b) => !b.out && groupOf(b.n) === g).length : 7;
};
/** May this side hit the ball first? */
function isTarget(p: Pool, side: Side, n: number): boolean {
  const g = groupFor(p, side);
  if (!g) return n !== 0 && n !== 8;
  return leftOf(p, side) ? groupOf(n) === g : n === 8;
}

export const isRolling = (p: Pool): boolean => p.balls.some((b) => !b.out && (b.vx !== 0 || b.vy !== 0));

export function shoot(p: Pool, angle: number, power: number): void {
  const cue = p.balls[0];
  const v = Math.max(0.04, Math.min(1, power)) * MAX_SPEED;
  cue.vx = Math.cos(angle) * v;
  cue.vy = Math.sin(angle) * v;
  p.shot = { first: null, potted: [], hit: v };
}

function rails(b: Ball): void {
  const [x0, x1, y0, y1] = [BALL_R, TABLE_W - BALL_R, BALL_R, TABLE_H - BALL_R];
  if (b.x < x0 && b.vx < 0) { b.x = x0; b.vx *= -CUSHION; }
  else if (b.x > x1 && b.vx > 0) { b.x = x1; b.vx *= -CUSHION; }
  if (Math.abs(b.x - TABLE_W / 2) < MOUTH) return;
  if (b.y < y0) { b.y = y0; b.vy = Math.abs(b.vy) * CUSHION; }
  else if (b.y > y1) { b.y = y1; b.vy = -Math.abs(b.vy) * CUSHION; }
}

function move(p: Pool, dt: number): void {
  const live = p.balls.filter((b) => !b.out);
  for (const b of live) {
    const v = Math.hypot(b.vx, b.vy);
    if (!v) continue;
    const k = Math.max(0, 1 - ((ROLL + DRAG * v) * dt) / v);
    b.vx *= k;
    b.vy *= k;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (POCKETS.some((h) => Math.hypot(h.x - b.x, h.y - b.y) < h.r)) {
      b.out = true;
      b.vx = b.vy = 0;
      p.shot.potted.push(b.n);
    } else rails(b);
  }
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const [a, b] = [live[i], live[j]];
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      if (Math.abs(dx) > BALL_R * 2 || Math.abs(dy) > BALL_R * 2 || a.out || b.out) continue;
      const d = Math.hypot(dx, dy) || 1e-6;
      if (d >= BALL_R * 2) continue;
      const [nx, ny] = [dx / d, dy / d];
      const push = (BALL_R * 2 - d) / 2;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closing <= 0) continue;
      const j2 = (closing * (1 + BOUNCE)) / 2;
      a.vx -= j2 * nx; a.vy -= j2 * ny;
      b.vx += j2 * nx; b.vy += j2 * ny;
      p.shot.hit = Math.max(p.shot.hit, closing);
      if (a.n === 0) p.shot.first ??= b.n;
    }
  }
}

export function advance(p: Pool, dt: number): void {
  for (let left = dt; left > 1e-6;) {
    const fastest = Math.max(...p.balls.map((b) => (b.out ? 0 : Math.hypot(b.vx, b.vy))));
    if (!fastest) return;
    const step = Math.min(left, STEP / fastest, 0.004);
    move(p, step);
    left -= step;
  }
}

/** Back on the table, as near the given spot as there is room */
function spot(p: Pool, b: Ball, x: number): void {
  const free = (px: number, py: number) => p.balls.every((o) => o === b || o.out || Math.hypot(o.x - px, o.y - py) > BALL_R * 2 + 0.1);
  Object.assign(b, { out: false, vx: 0, vy: 0, x, y: TABLE_H / 2 });
  for (let r = 0; r < 60; r += 1.5) {
    for (let a = 0; a < 12; a++) {
      const [px, py] = [x + Math.cos((a * Math.PI) / 6) * r, TABLE_H / 2 + Math.sin((a * Math.PI) / 6) * r];
      if (free(px, py)) { b.x = px; b.y = py; return; }
    }
  }
}

export type Verdict = 'on' | 'miss' | 'foul' | 'scratch' | 'over';
/** Once everything has stopped: who has what, whose turn it is, or who has won */
export function settle(p: Pool): Verdict {
  const { first, potted } = p.shot;
  const me = p.turn;
  const other: Side = me === 0 ? 1 : 0;
  const scratch = potted.includes(0);
  const mine = groupFor(p, me);
  const ownDown = potted.filter((n) => mine && groupOf(n) === mine).length;
  // What was left before this shot counts
  const onEight = mine !== null && leftOf(p, me) + ownDown === 0;
  const legal = !scratch && first !== null && (mine === null ? first !== 8 : onEight ? first === 8 : groupOf(first) === mine);
  const eight = p.balls.find((b) => b.n === 8)!;
  const opening = p.opening;
  p.opening = false;

  if (eight.out && !opening) {
    p.winner = legal && onEight ? me : other;
    return 'over';
  }
  if (eight.out) spot(p, eight, FOOT_X);
  if (scratch) spot(p, p.balls[0], HEAD_X);

  const coloured = potted.filter((n) => groupOf(n) !== null);
  let again = ownDown > 0;
  if (!mine && legal && coloured.length) {
    const g = groupOf(coloured[0])!;
    p.group = me === 0 ? g : g === 'solid' ? 'stripe' : 'solid';
    again = true;
  }
  if (legal && again) return 'on';
  p.turn = other;
  return scratch ? 'scratch' : legal ? 'miss' : 'foul';
}

export interface Sight { x: number; y: number; ball: Ball | null }
/** Where the cue ball stops being free on its way, and the ball it meets there */
export function sight(p: Pool, angle: number): Sight {
  const cue = p.balls[0];
  const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
  let t = Math.min(
    ux > 0 ? (TABLE_W - BALL_R - cue.x) / ux : ux < 0 ? (BALL_R - cue.x) / ux : Infinity,
    uy > 0 ? (TABLE_H - BALL_R - cue.y) / uy : uy < 0 ? (BALL_R - cue.y) / uy : Infinity);
  let ball: Ball | null = null;
  for (const b of p.balls) {
    if (b.out || b === cue) continue;
    const [dx, dy] = [b.x - cue.x, b.y - cue.y];
    const along = dx * ux + dy * uy;
    const off = dx * uy - dy * ux;
    if (along <= 0 || Math.abs(off) >= BALL_R * 2) continue;
    const at = along - Math.sqrt(4 * BALL_R ** 2 - off * off);
    if (at < t) { t = at; ball = b; }
  }
  return { x: cue.x + ux * t, y: cue.y + uy * t, ball };
}

function clear(p: Pool, ax: number, ay: number, bx: number, by: number, skip: readonly Ball[]): boolean {
  const len = Math.hypot(bx - ax, by - ay) || 1e-6;
  const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
  return p.balls.every((b) => {
    if (b.out || skip.includes(b)) return true;
    const along = Math.max(0, Math.min(len, (b.x - ax) * ux + (b.y - ay) * uy));
    return Math.hypot(b.x - ax - ux * along, b.y - ay - uy * along) > BALL_R * 2;
  });
}

export const gauss = (): number => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
/** How far off the opponent's cue is (rad): good enough for a pub */
const HAND = 0.006;

export function botShot(p: Pool): { angle: number; power: number } {
  const cue = p.balls[0];
  if (p.opening) return { angle: gauss() * 0.01, power: 0.95 };
  const targets = p.balls.filter((b) => !b.out && isTarget(p, p.turn, b.n));
  let best: { angle: number; power: number; score: number } | null = null;
  for (const b of targets) {
    for (const h of POCKETS) {
      const d2 = Math.hypot(h.x - b.x, h.y - b.y);
      const [ux, uy] = [(h.x - b.x) / d2, (h.y - b.y) / d2];
      // Hardly any way into a middle pocket along the cushion
      if (h.x === TABLE_W / 2 && Math.abs(uy) < 0.5) continue;
      const [gx, gy] = [b.x - ux * BALL_R * 2, b.y - uy * BALL_R * 2];
      const d1 = Math.hypot(gx - cue.x, gy - cue.y);
      const cut = ((gx - cue.x) * ux + (gy - cue.y) * uy) / (d1 || 1);
      if (cut < 0.3 || !clear(p, cue.x, cue.y, gx, gy, [cue, b]) || !clear(p, b.x, b.y, h.x, h.y, [cue, b])) continue;
      const score = cut / (40 + d1 + d2);
      if (best && best.score >= score) continue;
      const need = (d: number) => Math.sqrt(2 * ROLL * d) + DRAG * d;
      best = { score, angle: Math.atan2(gy - cue.y, gx - cue.x), power: (need(d1) + (need(d2) + 70) / cut) / MAX_SPEED };
    }
  }
  if (best) return { angle: best.angle + gauss() * HAND, power: best.power * (1 + gauss() * 0.06) };
  // Nothing to pot: at least touch a ball of its own, off a cushion if need be
  const seen = targets.find((b) => sight(p, Math.atan2(b.y - cue.y, b.x - cue.x)).ball === b);
  const b = seen ?? targets[0];
  const y = seen ? b.y : cue.y + b.y > TABLE_H ? 2 * (TABLE_H - BALL_R) - b.y : 2 * BALL_R - b.y;
  return { angle: Math.atan2(y - cue.y, b.x - cue.x) + gauss() * HAND, power: 0.4 };
}

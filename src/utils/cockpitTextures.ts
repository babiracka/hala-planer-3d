import * as THREE from 'three';
import { ATLAS, ATLAS_SIZE, AtlasRegion } from './cockpitKit';

/** Needle sweep shared by all dials: 270 degrees, from lower left clockwise to lower right */
const START = (135 * Math.PI) / 180;
const SWEEP = (270 * Math.PI) / 180;

export interface DialStyle {
  face: string;
  ink: string;
  /** Rim glow / inner ring colour */
  accent?: string;
  red?: string;
}

export interface CockpitArt {
  dial: DialStyle;
  /** Speedometer end of scale (km/h) — also drives the live needle */
  maxSpeed: number;
  speedStep: number;
  /** Tachometer end of scale (x1000 rpm) and red zone start; omitted when the car has none */
  maxRpm?: number;
  redFrom?: number;
  radio: { face: string; lcd: string; text: string; lines: [string, string] };
  climate: { face: string; ink: string };
  badge: 'mazda' | 'bmw' | 'subaru' | 'nissan' | 'trabant' | 'mini' | 'landrover' | 'lexus' | 'honda' | 'none';
  /** Large centre display (F11) */
  screen?: { bg: string; ink: string; text: string };
}

type Ctx = CanvasRenderingContext2D;

function drawDial(
  ctx: Ctx,
  region: AtlasRegion,
  style: DialStyle,
  max: number,
  step: number,
  opts: { label?: string; redFrom?: number; numbers?: boolean; ends?: [string, string] } = {}
): void {
  const [x, y, w] = ATLAS[region];
  const r = w / 2;
  const cx = x + r;
  const cy = y + r;
  ctx.fillStyle = style.face;
  ctx.fillRect(x, y, w, w);
  if (style.accent) {
    ctx.strokeStyle = style.accent;
    ctx.lineWidth = r * 0.05;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.93, 0, Math.PI * 2);
    ctx.stroke();
  }
  const majors = Math.round(max / step);
  const red = style.red ?? '#e5322d';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= majors * 2; i++) {
    const v = (i * step) / 2;
    const a = START + (v / max) * SWEEP;
    const major = i % 2 === 0;
    const isRed = opts.redFrom !== undefined && v >= opts.redFrom;
    ctx.strokeStyle = isRed ? red : style.ink;
    ctx.lineWidth = r * (major ? 0.035 : 0.016);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * (major ? 0.74 : 0.8), cy + Math.sin(a) * r * (major ? 0.74 : 0.8));
    ctx.lineTo(cx + Math.cos(a) * r * 0.88, cy + Math.sin(a) * r * 0.88);
    ctx.stroke();
    // Dense speedometers label every other tick so the numbers stay readable
    if (major && opts.numbers !== false && (majors <= 9 || i % 4 === 0)) {
      ctx.fillStyle = isRed ? red : style.ink;
      ctx.font = `600 ${Math.round(r * (max > 99 ? 0.19 : 0.22))}px sans-serif`;
      ctx.fillText(String(v), cx + Math.cos(a) * r * 0.57, cy + Math.sin(a) * r * 0.57);
    }
  }
  ctx.fillStyle = style.ink;
  if (opts.ends) {
    ctx.font = `600 ${Math.round(r * 0.24)}px sans-serif`;
    ctx.fillText(opts.ends[0], cx - r * 0.42, cy + r * 0.3);
    ctx.fillText(opts.ends[1], cx + r * 0.42, cy + r * 0.3);
  }
  if (opts.label) {
    ctx.font = `${Math.round(r * 0.13)}px sans-serif`;
    ctx.fillText(opts.label, cx, cy + r * 0.5);
  }
}

function drawBadge(ctx: Ctx, badge: CockpitArt['badge']): void {
  const [x, y, w] = ATLAS.badge;
  const r = w / 2;
  ctx.save();
  ctx.translate(x + r, y + r);
  const circle = (rad: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fill();
  };
  const word = (t: string, size: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.font = `bold ${size}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, 0, 4);
  };
  if (badge === 'bmw') {
    circle(r, '#d4d8dc');
    circle(r * 0.93, '#101114');
    for (let q = 0; q < 4; q++) {
      ctx.fillStyle = q % 2 ? '#f4f6f8' : '#2f86d6';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * 0.6, (q * Math.PI) / 2, ((q + 1) * Math.PI) / 2);
      ctx.fill();
    }
  } else if (badge === 'subaru') {
    circle(r, '#c9ced4');
    circle(r * 0.9, '#1d3f8f');
    for (const [sx, sy, sr] of [[-46, -14, 20], [2, -30, 9], [34, -20, 9], [-4, 18, 9], [30, 16, 9], [58, 4, 9]]) {
      ctx.fillStyle = '#eef1f5';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const k = i % 2 ? sr * 0.35 : sr * 1.5;
        ctx.lineTo(sx + Math.cos(a) * k, sy + Math.sin(a) * k);
      }
      ctx.fill();
    }
  } else if (badge === 'mazda') {
    circle(r, '#17181a');
    ctx.strokeStyle = '#d5d9de';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.82, r * 0.66, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.72, -r * 0.2);
    ctx.quadraticCurveTo(-r * 0.2, -r * 0.3, 0, r * 0.18);
    ctx.quadraticCurveTo(r * 0.2, -r * 0.3, r * 0.72, -r * 0.2);
    ctx.stroke();
  } else if (badge === 'nissan') {
    circle(r, '#1b1c1f');
    ctx.strokeStyle = '#d5d9de';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#d5d9de';
    ctx.fillRect(-r * 0.95, -r * 0.2, r * 1.9, r * 0.4);
    word('NISSAN', 42, '#16171a');
  } else if (badge === 'mini') {
    circle(r, '#1a1b1e');
    ctx.fillStyle = '#d5d9de';
    for (const k of [-0.32, 0, 0.32]) {
      ctx.fillRect(-r * 0.96, k * r - 6, r * 0.5, 12);
      ctx.fillRect(r * 0.46, k * r - 6, r * 0.5, 12);
    }
    circle(r * 0.56, '#d5d9de');
    circle(r * 0.48, '#111214');
    word('MINI', 44, '#f1f3f5');
  } else if (badge === 'lexus') {
    circle(r, '#1a1b1e');
    ctx.strokeStyle = '#dfe3e7';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.9, r * 0.66, 0, 0, Math.PI * 2);
    ctx.moveTo(r * 0.12, -r * 0.56);
    ctx.lineTo(-r * 0.36, r * 0.3);
    ctx.lineTo(r * 0.68, r * 0.3);
    ctx.stroke();
  } else if (badge === 'honda') {
    circle(r, '#1a1b1e');
    ctx.strokeStyle = '#dfe3e7';
    ctx.lineWidth = 9;
    ctx.strokeRect(-r * 0.62, -r * 0.55, r * 1.24, r * 1.1);
    ctx.lineWidth = 15;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      ctx.moveTo(s * r * 0.42, -r * 0.42);
      ctx.lineTo(s * r * 0.3, r * 0.42);
    }
    ctx.moveTo(-r * 0.36, 0);
    ctx.lineTo(r * 0.36, 0);
    ctx.stroke();
  } else if (badge === 'landrover') {
    circle(r, '#1a1b1e');
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.94, r * 0.56, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#0d5a3c';
    ctx.fill();
    ctx.strokeStyle = '#d5d9de';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.translate(0, -24);
    word('LAND', 50, '#eef1f0');
    ctx.translate(0, 46);
    word('ROVER', 50, '#eef1f0');
  } else {
    circle(r, '#16171a');
    ctx.strokeStyle = '#c3c7cc';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
    ctx.stroke();
    if (badge !== 'none') word('S', 150, '#c3c7cc');
  }
  ctx.restore();
}

/** Dials, radio, climate panel and badge of one car on a single texture (one draw call) */
export function createCockpitAtlas(art: CockpitArt): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    drawDial(ctx, 'speed', art.dial, art.maxSpeed, art.speedStep, { label: 'km/h' });
    if (art.maxRpm) drawDial(ctx, 'rpm', art.dial, art.maxRpm, 1, { label: 'x1000 r/min', redFrom: art.redFrom });
    drawDial(ctx, 'auxA', art.dial, 4, 1, { numbers: false, ends: ['E', 'F'] });
    drawDial(ctx, 'auxB', art.dial, 4, 1, { numbers: false, ends: ['C', 'H'], redFrom: 3.5 });

    const [rx, ry, rw, rh] = ATLAS.radio;
    ctx.fillStyle = art.radio.face;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.fillStyle = art.radio.lcd;
    ctx.fillRect(rx + 96, ry + 24, rw - 192, 84);
    ctx.fillStyle = art.radio.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 40px monospace';
    ctx.fillText(art.radio.lines[0], rx + rw / 2, ry + 52);
    ctx.font = '22px monospace';
    ctx.fillText(art.radio.lines[1], rx + rw / 2, ry + 88);
    ctx.fillStyle = 'rgba(210,215,222,0.75)';
    for (let i = 0; i < 6; i++) ctx.fillRect(rx + 100 + i * 54, ry + 134, 42, 24);
    for (const kx of [48, rw - 48]) {
      ctx.fillStyle = '#0b0c0e';
      ctx.beginPath();
      ctx.arc(rx + kx, ry + 70, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(210,215,222,0.8)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    const [cx, cy, cw, ch] = ATLAS.climate;
    ctx.fillStyle = art.climate.face;
    ctx.fillRect(cx, cy, cw, ch);
    // Tick arcs around the three rotary controls placed on top of this panel
    ctx.strokeStyle = art.climate.ink;
    ctx.lineWidth = 5;
    for (const k of [1 / 6, 0.5, 5 / 6]) {
      for (let i = 0; i <= 8; i++) {
        const a = START + (i / 8) * SWEEP;
        ctx.beginPath();
        ctx.moveTo(cx + cw * k + Math.cos(a) * 68, cy + ch / 2 + Math.sin(a) * 68);
        ctx.lineTo(cx + cw * k + Math.cos(a) * 80, cy + ch / 2 + Math.sin(a) * 80);
        ctx.stroke();
      }
    }

    drawBadge(ctx, art.badge);

    if (art.screen) {
      const [sx, sy, sw, sh] = ATLAS.screen;
      const grad = ctx.createLinearGradient(sx, sy, sx, sy + sh);
      grad.addColorStop(0, art.screen.bg);
      grad.addColorStop(1, '#05070b');
      ctx.fillStyle = grad;
      ctx.fillRect(sx, sy, sw, sh);
      // Simple map-like road lines
      ctx.strokeStyle = art.screen.ink;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(sx + 230, sy + sh);
      ctx.quadraticCurveTo(sx + 250, sy + 120, sx + 470, sy + 60);
      ctx.stroke();
      ctx.lineWidth = 3;
      for (const k of [60, 130, 200]) {
        ctx.beginPath();
        ctx.moveTo(sx, sy + k);
        ctx.lineTo(sx + sw, sy + k - 40);
        ctx.stroke();
      }
      ctx.fillStyle = '#f5f7fa';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(art.screen.text, sx + 22, sy + 34);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

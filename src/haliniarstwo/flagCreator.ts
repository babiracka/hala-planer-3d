import * as THREE from 'three';
import {
  DEFAULT_FLAG_DESIGN,
  FLAG_FONTS,
  FLAG_PATTERNS,
  FLAG_SWATCH_COLORS,
  sanitizeFlagDesign,
  type CustomFlagDesign,
  type FlagFont,
  type FlagPatternId,
} from './flagData';

export {
  DEFAULT_FLAG_DESIGN,
  FLAG_FONTS,
  FLAG_PATTERNS,
  FLAG_SWATCH_COLORS,
  sanitizeFlagDesign,
  type CustomFlagDesign,
  type FlagFont,
  type FlagPatternId,
};

function drawPattern(ctx: CanvasRenderingContext2D, w: number, h: number, design: CustomFlagDesign): void {
  const { bgColor, textColor, patternId } = design;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  switch (patternId) {
    case 'solid': {
      // Subtle vertical sheen + motorsport corner frame
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, 'rgba(255,255,255,0.12)');
      grad.addColorStop(0.5, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.28)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = textColor;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = Math.max(4, w * 0.02);
      ctx.strokeRect(w * 0.05, h * 0.03, w * 0.9, h * 0.94);
      break;
    }

    case 'flames': {
      // Hot rod / drift multi-layer flames rising from bottom
      const layers: Array<{ color: string; amp: number; base: number; shift: number }> = [
        { color: '#dc2626', amp: 0.42, base: 0.98, shift: 0.0 },
        { color: '#f97316', amp: 0.30, base: 1.0, shift: 0.45 },
        { color: '#facc15', amp: 0.18, base: 1.02, shift: 0.9 },
      ];
      for (const l of layers) {
        ctx.fillStyle = l.color;
        ctx.beginPath();
        ctx.moveTo(0, h);
        const tongues = 6;
        for (let i = 0; i <= tongues * 4; i++) {
          const t = i / (tongues * 4);
          const x = t * w;
          const wave =
            Math.abs(Math.sin((t * tongues + l.shift) * Math.PI)) * l.amp +
            Math.sin((t * tongues * 2.3 + l.shift * 2) * Math.PI) * (l.amp * 0.22);
          const y = h * (l.base - wave);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      }
      // Also subtle top ember glow
      const glow = ctx.createLinearGradient(0, h * 0.4, 0, h);
      glow.addColorStop(0, 'rgba(249,115,22,0)');
      glow.addColorStop(1, 'rgba(249,115,22,0.25)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, h * 0.4, w, h * 0.6);
      break;
    }

    case 'tribal': {
      // Symmetrical 2000s import tuner tribal blades on top, bottom & flanks
      ctx.fillStyle = textColor;
      ctx.globalAlpha = 0.28;
      const drawBlade = (flipX: number, flipY: number) => {
        ctx.save();
        ctx.translate(flipX < 0 ? w : 0, flipY < 0 ? h : 0);
        ctx.scale(flipX, flipY);
        ctx.beginPath();
        ctx.moveTo(0, h * 0.04);
        ctx.quadraticCurveTo(w * 0.42, h * 0.06, w * 0.48, h * 0.24);
        ctx.quadraticCurveTo(w * 0.26, h * 0.14, w * 0.14, h * 0.22);
        ctx.quadraticCurveTo(w * 0.34, h * 0.28, w * 0.42, h * 0.44);
        ctx.quadraticCurveTo(w * 0.18, h * 0.32, w * 0.05, h * 0.38);
        ctx.quadraticCurveTo(w * 0.16, h * 0.24, 0, h * 0.14);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawBlade(1, 1);
      drawBlade(-1, 1);
      drawBlade(1, -1);
      drawBlade(-1, -1);
      break;
    }

    case 'checkered': {
      // Skewed motorsport checkered flag
      const cols = 8;
      const cell = w / cols;
      const rows = Math.ceil(h / cell) + 4;
      ctx.fillStyle = textColor;
      ctx.globalAlpha = 0.24;
      for (let r = -2; r < rows; r++) {
        for (let c = -2; c < cols + 2; c++) {
          if ((r + c) % 2 === 0) {
            ctx.beginPath();
            const skew = cell * 0.28;
            const x = c * cell;
            const y = r * cell;
            ctx.moveTo(x, y);
            ctx.lineTo(x + cell, y - skew);
            ctx.lineTo(x + cell, y + cell - skew);
            ctx.lineTo(x, y + cell);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      break;
    }

    case 'oil_slick': {
      // HKS neo-chrome iridescent oil slick stripes
      const bands = ['#a855f7', '#ec4899', '#06b6d4', '#22c55e', '#facc15', '#3b82f6'];
      ctx.globalAlpha = 0.55;
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = bands[i % bands.length];
        ctx.beginPath();
        const y0 = (i / 12) * h * 1.15 - h * 0.08;
        ctx.moveTo(0, y0);
        ctx.bezierCurveTo(w * 0.33, y0 - h * 0.07, w * 0.66, y0 + h * 0.07, w, y0 - h * 0.03);
        ctx.lineTo(w, y0 + h * 0.08);
        ctx.bezierCurveTo(w * 0.66, y0 + h * 0.16, w * 0.33, y0 + h * 0.02, 0, y0 + h * 0.09);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'rising_sun': {
      // Classic JDM sunbeams radiating from center
      const cx = w * 0.5;
      const cy = h * 0.5;
      const radius = Math.hypot(w, h);
      const rays = 16;
      ctx.fillStyle = '#dc2626';
      ctx.globalAlpha = 0.42;
      for (let i = 0; i < rays; i++) {
        const a0 = (i / rays) * Math.PI * 2;
        const a1 = ((i + 0.5) / rays) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.24, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'speed_lines': {
      // Initial D manga radial speed lines + halftone corners
      const cx = w * 0.5;
      const cy = h * 0.5;
      ctx.strokeStyle = textColor;
      ctx.globalAlpha = 0.32;
      for (let i = 0; i < 44; i++) {
        const a = (i / 44) * Math.PI * 2;
        const inner = w * (0.28 + ((i * 7) % 5) * 0.04);
        const outer = Math.hypot(w, h);
        ctx.lineWidth = (i % 3) + 1.5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
        ctx.stroke();
      }
      break;
    }

    case 'carbon': {
      // Woven diagonal carbon fiber cells + twin accent stripes
      const step = Math.max(10, Math.round(w / 24));
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          const even = ((Math.floor(x / step) + Math.floor(y / step)) & 1) === 0;
          ctx.fillStyle = even ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.22)';
          ctx.fillRect(x, y, step - 1, step - 1);
        }
      }
      ctx.fillStyle = textColor;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(w * 0.06, 0, w * 0.035, h);
      ctx.fillRect(w * 0.905, 0, w * 0.035, h);
      break;
    }

    case 'camo': {
      // Urban polygonal drift camo
      const shapes = [
        { x: 0.1, y: 0.1, r: 0.24, c: 'rgba(255,255,255,0.14)' },
        { x: 0.78, y: 0.14, r: 0.28, c: 'rgba(0,0,0,0.26)' },
        { x: 0.35, y: 0.32, r: 0.26, c: 'rgba(0,0,0,0.22)' },
        { x: 0.82, y: 0.44, r: 0.25, c: 'rgba(255,255,255,0.15)' },
        { x: 0.16, y: 0.58, r: 0.30, c: 'rgba(0,0,0,0.24)' },
        { x: 0.65, y: 0.72, r: 0.29, c: 'rgba(255,255,255,0.12)' },
        { x: 0.28, y: 0.88, r: 0.27, c: 'rgba(0,0,0,0.26)' },
        { x: 0.85, y: 0.90, r: 0.22, c: 'rgba(255,255,255,0.14)' },
      ];
      for (let i = 0; i < shapes.length; i++) {
        const s = shapes[i];
        ctx.fillStyle = s.c;
        ctx.beginPath();
        const sides = 6;
        for (let k = 0; k < sides; k++) {
          const a = (k / sides) * Math.PI * 2 + i * 0.7;
          const rad = w * s.r * (0.75 + ((k * 3 + i) % 3) * 0.2);
          const px = w * s.x + Math.cos(a) * rad;
          const py = h * s.y + Math.sin(a) * rad * 0.8;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'lightning': {
      // Diagonal motorsport stripes + electric lightning bolts
      ctx.fillStyle = textColor;
      ctx.globalAlpha = 0.16;
      for (const off of [-0.15, 0.25, 0.65]) {
        ctx.beginPath();
        ctx.moveTo(0, h * off);
        ctx.lineTo(w, h * (off + 0.18));
        ctx.lineTo(w, h * (off + 0.25));
        ctx.lineTo(0, h * (off + 0.07));
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(4, w * 0.025);
      ctx.lineJoin = 'miter';
      for (const sx of [0.22, 0.76]) {
        ctx.beginPath();
        ctx.moveTo(w * sx, h * 0.05);
        ctx.lineTo(w * (sx + 0.08), h * 0.26);
        ctx.lineTo(w * (sx - 0.06), h * 0.30);
        ctx.lineTo(w * (sx + 0.05), h * 0.56);
        ctx.lineTo(w * (sx - 0.07), h * 0.62);
        ctx.lineTo(w * (sx + 0.04), h * 0.92);
        ctx.stroke();
      }
      break;
    }
  }
  ctx.restore();
}

/** Draw the full vertical garage flag onto any 2D canvas (for preview or 3D texture) */
export function drawGarageFlagToCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  design: CustomFlagDesign,
): void {
  drawPattern(ctx, w, h, design);

  // Subtle fabric weave lines
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 1);

  // Banner grommets at top
  ctx.fillStyle = '#cbd5e1';
  for (const gx of [w * 0.12, w * 0.5, w * 0.88]) {
    ctx.beginPath();
    ctx.arc(gx, h * 0.032, w * 0.024, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(gx, h * 0.032, w * 0.012, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
  }

  // Flag typography (wrapped cleanly into lines centered vertically)
  const font = FLAG_FONTS.find((f) => f.id === design.fontId) ?? FLAG_FONTS[0];
  const rawText = (design.text || 'HALA').trim().toUpperCase();
  const words = rawText.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  for (const word of words) {
    if (lines.length === 0) lines.push(word);
    else if ((lines[lines.length - 1] + ' ' + word).length <= 10) lines[lines.length - 1] += ' ' + word;
    else lines.push(word);
  }
  if (lines.length === 0) lines.push('HALA');

  const maxLineLen = Math.max(...lines.map((l) => l.length));
  const baseSize = Math.min(w * 0.26, (w * 0.84) / Math.max(3.2, maxLineLen * 0.62));
  const fontSize = Math.max(18, Math.round(baseSize));
  ctx.font = font.cssFont(fontSize);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lineGap = fontSize * 1.18;
  const totalH = lineGap * lines.length;
  const startY = h * 0.5 - totalH / 2 + lineGap / 2;

  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(4, fontSize * 0.16);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = Math.max(4, fontSize * 0.18);
  ctx.fillStyle = design.textColor;

  lines.forEach((line, idx) => {
    const ly = startY + idx * lineGap;
    ctx.strokeText(line, w * 0.5, ly, w * 0.88);
    ctx.fillText(line, w * 0.5, ly, w * 0.88);
  });

  ctx.restore();
}

const textureCache = new Map<string, THREE.CanvasTexture>();

export function customFlagCacheKey(d: CustomFlagDesign): string {
  return `${d.text}|${d.fontId}|${d.textColor}|${d.bgColor}|${d.patternId}`;
}

/** Cached Three.js CanvasTexture for rendering a custom garage flag in the 3D scene */
export function createCustomFlagTexture(design: CustomFlagDesign): THREE.CanvasTexture {
  const key = customFlagCacheKey(design);
  const hit = textureCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 900;
  const ctx = canvas.getContext('2d');
  if (ctx) drawGarageFlagToCanvas(ctx, canvas.width, canvas.height, design);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

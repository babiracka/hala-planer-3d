import * as THREE from 'three';
import {
  CPU_CANVAS,
  createNormalMapFromDepthCanvas,
  createRoughnessMapFromDepthCanvas,
} from './textures';

export type BannerId =
  | 'nightride'
  | 'ebisu'
  | 'japfest'
  | '326power'
  | 'option'
  | 'hks'
  | 'advan'
  | 'greddy'
  | 'bride'
  | 'nismo'
  | 'sti'
  | 'mazdaspeed'
  | 'work'
  | 'tomei'
  | 'recaro'
  | 'nardi'
  | 'driftworks'
  | 'bmw_m';

function drawFabricSheenAndGrommets(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const sheen = ctx.createLinearGradient(0, 0, W, H * 0.4);
  sheen.addColorStop(0, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(0.25, 'rgba(0,0,0,0.04)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.08)');
  sheen.addColorStop(0.75, 'rgba(0,0,0,0.05)');
  sheen.addColorStop(1, 'rgba(255,255,255,0.05)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  for (let i = 1; i < 9; i++) {
    const x = (W / 9) * i;
    const g = ctx.createLinearGradient(x - 18, 0, x + 18, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 18, 0, 36, H);
  }

  const grommetXs = [24, W * 0.25, W * 0.5, W * 0.75, W - 24];
  for (const gx of grommetXs) {
    for (const gy of [16, H - 16]) {
      ctx.beginPath();
      ctx.arc(gx, gy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#cbd5e1';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#475569';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(gx, gy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
    }
  }
}

function drawJdmWheel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  style: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#181a1f';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
  const lipGrad = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.2, r * 0.1, cx, cy, r * 0.85);
  lipGrad.addColorStop(0, '#f8fafc');
  lipGrad.addColorStop(0.65, '#94a3b8');
  lipGrad.addColorStop(1, '#334155');
  ctx.fillStyle = lipGrad;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.64, 0, Math.PI * 2);
  ctx.fillStyle = '#1e293b';
  ctx.fill();

  const spokes = style === 0 ? 4 : style === 1 ? 5 : style === 2 ? 6 : 8;
  ctx.strokeStyle = style === 3 ? '#cbd5e1' : '#e2e8f0';
  ctx.lineWidth = style === 0 ? r * 0.22 : r * 0.14;
  for (let i = 0; i < spokes; i++) {
    const a = (i * Math.PI * 2) / spokes;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * r * 0.68, cy + Math.sin(a) * r * 0.68);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.17, 0, Math.PI * 2);
  ctx.fillStyle = style === 0 ? '#dc2626' : '#f8fafc';
  ctx.fill();
  ctx.restore();
}

const IMPACT = 'Impact, "Arial Black", sans-serif';
const BLACK = '"Arial Black", Impact, sans-serif';
const SANS = 'Inter, Arial, sans-serif';

/** Set the canvas font, shrinking it until `text` fits into `maxW` */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  style: string,
  size: number,
  family: string,
  maxW: number
) {
  ctx.font = `${style} ${size}px ${family}`;
  const w = ctx.measureText(text).width;
  if (w > maxW) ctx.font = `${style} ${Math.floor((size * maxW) / w)}px ${family}`;
}

/** Large bottom line, readable from a few meters on the half-resolution canvas */
function drawSubtitle(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  maxW = 900,
  size = 54
) {
  fitFont(ctx, text, '900', size, SANS, maxW);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

const bannerTextureCache = new Map<BannerId, THREE.CanvasTexture>();

/** Generate crisp cached horizontal pitbox banner CanvasTexture (512x160 = 75% less VRAM) */
export function createPitboxBannerTexture(id: BannerId): THREE.CanvasTexture {
  const cached = bannerTextureCache.get(id);
  if (cached) return cached;

  const W = 1024;
  const H = 320;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(0.5, 0.5);

  if (id === 'nightride') {
    ctx.fillStyle = '#24408f';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 6;
    ctx.strokeRect(22, 18, W - 44, H - 36);

    ctx.fillStyle = '#d93829';
    ctx.fillRect(60, 34, W - 120, 126);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.strokeRect(60, 34, W - 120, 126);

    for (let i = 0; i < 4; i++) {
      drawJdmWheel(ctx, 185 + i * 218, 97, 54, i);
    }

    fitFont(ctx, 'NOCNA WPIERDOLKA', '900', 124, IMPACT, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#f8fafc';
    ctx.strokeText('NOCNA WPIERDOLKA', W / 2, 232);
    ctx.fillStyle = '#e03124';
    ctx.fillText('NOCNA WPIERDOLKA', W / 2, 232);
  } else if (id === 'ebisu') {
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, W, 14);
    ctx.fillRect(0, H - 14, W, 14);

    ctx.font = 'italic 900 176px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1e40af';
    ctx.fillText('JEBISU', W / 2, 128);

    ctx.fillStyle = '#f59e0b';
    for (const sy of [92, 114, 136]) {
      ctx.fillRect(150, sy, W - 300, 6);
    }

    const sq = 16;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#dc2626' : '#ffffff';
        ctx.fillRect(160 + c * sq, 232 + r * sq, sq, sq);
      }
    }
    drawSubtitle(ctx, 'TOR PRZEJEBANY', 610, 258, '#14532d', 720, 66);
  } else if (id === 'japfest') {
    ctx.fillStyle = '#13161c';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 2;
    for (let x = -H; x < W + H; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + H, H);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + H, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    ctx.font = `italic 900 164px ${IMPACT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const first = ctx.measureText('CHLAP ').width;
    const startX = (W - first - ctx.measureText('FEST').width) / 2;
    ctx.fillStyle = '#dc2626';
    ctx.fillText('CHLAP', startX, 128);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('FEST', startX + first, 128);
    drawSubtitle(ctx, 'LEJ, KURWA, NIE PIERDOL', W / 2, 262, '#facc15');
  } else if (id === '326power') {
    ctx.fillStyle = '#121318';
    ctx.fillRect(0, 0, W, H);
    const rayColors = ['#16a34a', '#eab308', '#f97316', '#dc2626', '#2563eb'];
    ctx.save();
    ctx.translate(W / 2, H + 60);
    for (let i = 0; i < 18; i++) {
      const a0 = -Math.PI + (i * Math.PI) / 18;
      const a1 = a0 + Math.PI / 36;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, W * 0.9, a0, a1);
      ctx.closePath();
      ctx.fillStyle = rayColors[i % rayColors.length];
      ctx.globalAlpha = 0.28;
      ctx.fill();
    }
    ctx.restore();

    const letters = [
      { ch: '3', col: '#38bdf8' },
      { ch: '2', col: '#facc15' },
      { ch: '6', col: '#f43f5e' },
      { ch: 'P', col: '#4ade80' },
      { ch: 'I', col: '#c084fc' },
      { ch: 'W', col: '#fb923c' },
      { ch: 'E', col: '#ef4444' },
      { ch: 'K', col: '#38bdf8' },
    ];
    ctx.font = 'italic 900 144px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    letters.forEach((item, idx) => {
      const lx = 115 + idx * 102;
      const ly = H / 2 - 24 + (idx % 2 === 0 ? -6 : 6);
      ctx.lineWidth = 14;
      ctx.strokeStyle = '#09090b';
      ctx.strokeText(item.ch, lx, ly);
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(item.ch, lx, ly);
      ctx.fillStyle = item.col;
      ctx.fillText(item.ch, lx, ly);
    });

    ctx.save();
    ctx.translate(932, H / 2 - 30);
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-42, 40);
    ctx.lineTo(-48, -28);
    ctx.lineTo(-18, 6);
    ctx.lineTo(0, -40);
    ctx.lineTo(18, 6);
    ctx.lineTo(48, -28);
    ctx.lineTo(42, 40);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    drawSubtitle(ctx, 'A NA TORZE ZERO MOCY', W / 2, 262, '#ffffff');
  } else if (id === 'option') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 56px ${BLACK}`;
    ctx.fillStyle = '#1e3a8a';
    ctx.fillText('OPCJA:', W / 2, 56);
    fitFont(ctx, 'WPIERDOL', '900', 160, BLACK, 920);
    const grad = ctx.createLinearGradient(0, 90, 0, 220);
    grad.addColorStop(0, '#1e3a8a');
    grad.addColorStop(0.6, '#3b82f6');
    grad.addColorStop(1, '#93c5fd');
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#ef4444';
    ctx.strokeText('WPIERDOL', W / 2, 160);
    ctx.fillStyle = grad;
    ctx.fillText('WPIERDOL', W / 2, 160);
    drawSubtitle(ctx, 'INNYCH OPCJI NIE MA', W / 2, 268, '#dc2626', 800, 46);
  } else if (id === 'hks') {
    ctx.fillStyle = '#0f1116';
    ctx.fillRect(0, 0, W, H);
    const stripes = [
      { x: 64, col: '#06b6d4' },
      { x: 118, col: '#d946ef' },
      { x: 172, col: '#ef4444' },
      { x: W - 210, col: '#06b6d4' },
      { x: W - 156, col: '#d946ef' },
      { x: W - 102, col: '#ef4444' },
    ];
    for (const s of stripes) {
      ctx.beginPath();
      ctx.moveTo(s.x, H);
      ctx.lineTo(s.x + 38, H);
      ctx.lineTo(s.x + 118, 0);
      ctx.lineTo(s.x + 80, 0);
      ctx.closePath();
      ctx.fillStyle = s.col;
      ctx.fill();
    }
    fitFont(ctx, 'CHUJ KS', 'italic 900', 184, IMPACT, 600);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('CHUJ KS', W / 2, 128);
    drawSubtitle(ctx, 'TURBO NIE DZIAŁA', W / 2, 262, '#e2e8f0', 900);
  } else if (id === 'advan') {
    ctx.fillStyle = '#111318';
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath();
    ctx.moveTo(W * 0.62, H);
    ctx.lineTo(W, H);
    ctx.lineTo(W, 0);
    ctx.lineTo(W * 0.78, 0);
    ctx.closePath();
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(140, 0);
    ctx.lineTo(40, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fillStyle = '#dc2626';
    ctx.fill();
    fitFont(ctx, 'AWANS', 'italic 900', 174, IMPACT, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#09090b';
    ctx.strokeText('AWANS', W / 2 - 20, 128);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('AWANS', W / 2 - 20, 128);
    drawSubtitle(ctx, 'CHUJA DOSTANIESZ', W / 2, 262, '#fecaca', 640);
  } else if (id === 'greddy') {
    ctx.fillStyle = '#0c1f4a';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, W, 22);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, H - 22, W, 22);
    fitFont(ctx, 'Z GREDEK', 'italic 900', 162, IMPACT, 920);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#090f24';
    ctx.strokeText('Z GREDEK', W / 2, 132);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('Z GREDEK', W / 2, 132);
    drawSubtitle(ctx, 'POŻYCZONE BEZ PYTANIA', W / 2, 252, '#fde047', 900);
  } else if (id === 'bride') {
    // Classic BRIDE racing seats gradation stripes
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#111318');
    grad.addColorStop(0.5, '#334155');
    grad.addColorStop(1, '#111318');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let y = 26; y < H; y += 34) {
      ctx.fillRect(0, y, W, 10);
    }
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, H - 20, W, 20);
    fitFont(ctx, 'BRUD', 'italic 900', 184, IMPACT, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#09090b';
    ctx.strokeText('BRUD', W / 2, 128);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('BRUD', W / 2, 128);
    drawSubtitle(ctx, 'NIEPRANE OD 1998', W / 2, 254, '#e2e8f0', 900);
  } else if (id === 'nismo') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, W, 24);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, H - 24, W, 24);
    ctx.font = `italic 900 178px ${IMPACT}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const first = ctx.measureText('NIC ').width;
    const startX = (W - first - ctx.measureText('MU').width) / 2;
    ctx.fillStyle = '#111827';
    ctx.fillText('NIC', startX, 130);
    ctx.fillStyle = '#dc2626';
    ctx.fillText('MU', startX + first, 130);
    drawSubtitle(ctx, 'NIE JEST, JEDŹ DALEJ', W / 2, 254, '#111827');
  } else if (id === 'sti') {
    // Subaru World Rally Blue + iconic Cherry Blossom Pink STI
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, H - 18, W, 18);
    fitFont(ctx, 'STD', 'italic 900', 186, IMPACT, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeText('STD', W / 2, 128);
    ctx.fillStyle = '#ec4899';
    ctx.fillText('STD', W / 2, 128);
    drawSubtitle(ctx, 'SZYBKO • TANIO • DZIADOWSKO', W / 2, 254, '#fde047', 900);
  } else if (id === 'mazdaspeed') {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, W, 18);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, H - 18, W, 18);
    fitFont(ctx, 'MAZDA ZGNIŁA', 'italic 900', 156, IMPACT, 940);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('MAZDA ZGNIŁA', W / 2, 134);
    drawSubtitle(ctx, 'RDZA GRATIS', W / 2, 254, '#f87171', 900);
  } else if (id === 'work') {
    ctx.fillStyle = '#0b132b';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 8;
    ctx.strokeRect(20, 20, W - 40, H - 40);
    fitFont(ctx, 'ZAPIERDALAJ', '900', 178, IMPACT, 900);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('ZAPIERDALAJ', W / 2, 134);
    drawSubtitle(ctx, 'BO SAMO SIĘ NIE ZROBI', W / 2, 250, '#facc15', 880);
  } else if (id === 'tomei') {
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, H - 72, W, 72);
    fitFont(ctx, 'TO NIE MOJE', 'italic 900', 170, IMPACT, 940);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('TO NIE MOJE', W / 2, 122);
    drawSubtitle(ctx, 'TEN SILNIK JUŻ TAKI BYŁ', W / 2, 284, '#fde047', 900);
  } else if (id === 'recaro') {
    ctx.fillStyle = '#14171f';
    ctx.fillRect(0, 0, W, H);
    // Classic Recaro yellow-orange-red side stripe
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, W, 16);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(0, 16, W, 14);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 30, W, 14);
    fitFont(ctx, 'DUPARO', '900', 168, BLACK, 920);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('DUPARO', W / 2, 150);
    drawSubtitle(ctx, 'TU SIĘ SIEDZI NA DUPIE', W / 2, 268, '#facc15');
  } else if (id === 'nardi') {
    // Classic heritage British/Italian dark racing green + gold NARDI TORINO
    ctx.fillStyle = '#14432a';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 8;
    ctx.strokeRect(24, 22, W - 48, H - 44);
    ctx.font = 'italic 900 156px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f3d473';
    ctx.fillText('NARTY', W / 2, H / 2 - 30);
    ctx.font = '900 58px Georgia, serif';
    ctx.fillStyle = '#fef3c7';
    ctx.fillText('KIEROWNICA W PIZDU', W / 2, H - 70);
  } else if (id === 'driftworks') {
    ctx.fillStyle = '#121318';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(0, 0, 44, H);
    ctx.fillRect(W - 44, 0, 44, H);
    fitFont(ctx, 'DRIFT NIE DZIAŁA', 'italic 900', 150, IMPACT, 880);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f97316';
    ctx.fillText('DRIFT NIE DZIAŁA', W / 2, 128);
    drawSubtitle(ctx, 'OPONY CHUJ STRZELIŁ', W / 2, 254, '#f8fafc', 860);
  } else {
    // Classic BMW ///M Power motorsport stripes
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    const mStripes = [
      { x: 120, col: '#38bdf8' },
      { x: 184, col: '#1e3a8a' },
      { x: 248, col: '#dc2626' },
    ];
    for (const s of mStripes) {
      ctx.beginPath();
      ctx.moveTo(s.x, H - 36);
      ctx.lineTo(s.x + 56, H - 36);
      ctx.lineTo(s.x + 148, 36);
      ctx.lineTo(s.x + 92, 36);
      ctx.closePath();
      ctx.fillStyle = s.col;
      ctx.fill();
    }
    fitFont(ctx, 'M POŻAR', 'italic 900', 176, IMPACT, 570);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111827';
    ctx.fillText('M POŻAR', 390, 132);
    drawSubtitle(ctx, 'KIERUNEK ZA DOPŁATĄ', 690, 252, '#dc2626', 580);
  }

  drawFabricSheenAndGrommets(ctx, W, H);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  bannerTextureCache.set(id, tex);
  return tex;
}

export interface BannerDepthMaps {
  depthMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

let cachedBannerDepthMaps: BannerDepthMaps | null = null;

/**
 * Generates shared cached physical depth/height, tangent-space normal & roughness maps
 * for all hanging vinyl/fabric pitbox banners (vertical draping waves, woven fabric
 * micro-grain, reinforced perimeter hem & raised metal grommet eyelets).
 */
export function createPitboxBannerDepthMaps(): BannerDepthMaps {
  if (cachedBannerDepthMaps) return cachedBannerDepthMaps;

  const W = 256;
  const H = 80;
  const depthCanvas = document.createElement('canvas');
  depthCanvas.width = W;
  depthCanvas.height = H;
  const dCtx = depthCanvas.getContext('2d', CPU_CANVAS)!;

  // Smooth horizontal sine waves representing hanging vinyl tension folds between grommets
  const img = dCtx.createImageData(W, H);
  const data = img.data;
  for (let y = 0; y < H; y++) {
    const ny = y / H;
    // Slight vertical belly sag in the middle of the banner, taut near top/bottom grommet rows
    const belly = Math.sin(ny * Math.PI);
    for (let x = 0; x < W; x++) {
      const nx = x / W;
      // 4 primary spans between the 5 grommet columns + subtle secondary folds
      const wave1 = Math.sin(nx * Math.PI * 8 + 0.35) * 0.5 + 0.5;
      const wave2 = Math.sin(nx * Math.PI * 18 + ny * 1.4) * 0.5 + 0.5;
      // Fine woven PVC canvas crosshatch grain
      const weave = ((x & 1) ^ (y & 1)) ? 4 : -4;
      const h = 110 + belly * (wave1 * 72 + wave2 * 24) + weave;
      const v = Math.max(0, Math.min(255, Math.round(h)));
      const idx = (y * W + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  dCtx.putImageData(img, 0, 0);

  // Welded perimeter hem border (scaled for 256x80 depth canvas)
  dCtx.strokeStyle = 'rgba(215, 215, 215, 0.55)';
  dCtx.lineWidth = 3;
  dCtx.strokeRect(2, 2, W - 4, H - 4);
  dCtx.strokeStyle = 'rgba(72, 72, 72, 0.45)';
  dCtx.lineWidth = 1;
  dCtx.strokeRect(4, 4, W - 8, H - 8);

  // Metal grommet eyelets (scaled 0.25x from 1024x320 diffuse coordinates)
  const grommetXs = [6, W * 0.25, W * 0.5, W * 0.75, W - 6];
  for (const gx of grommetXs) {
    for (const gy of [4, H - 4]) {
      const ringGrad = dCtx.createRadialGradient(gx, gy, 0.8, gx, gy, 2.4);
      ringGrad.addColorStop(0.0, '#101010');
      ringGrad.addColorStop(0.45, '#f8f8f8');
      ringGrad.addColorStop(0.85, '#dcdcdc');
      ringGrad.addColorStop(1.0, 'rgba(130, 130, 130, 0)');
      dCtx.fillStyle = ringGrad;
      dCtx.beginPath();
      dCtx.arc(gx, gy, 2.4, 0, Math.PI * 2);
      dCtx.fill();

      dCtx.fillStyle = '#0c0c0c';
      dCtx.beginPath();
      dCtx.arc(gx, gy, 0.9, 0, Math.PI * 2);
      dCtx.fill();
    }
  }

  const normalCanvas = createNormalMapFromDepthCanvas(depthCanvas, 2.2);
  const roughCanvas = createRoughnessMapFromDepthCanvas(depthCanvas, 0.58, 0.88);

  const configure = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };

  cachedBannerDepthMaps = {
    depthMap: configure(depthCanvas),
    normalMap: configure(normalCanvas),
    roughnessMap: configure(roughCanvas),
  };
  return cachedBannerDepthMaps;
}

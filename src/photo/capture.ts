import * as THREE from 'three';
import { cityState } from '../city/CityTiles';
import { TRACED_PICTURE } from '../utils/ssrPass';
import { FILTERS, type PhotoSettings } from './photoState';

export const CREDIT = '© OpenStreetMap contributors · GUGiK (geoportal.gov.pl)';
/** The largest canvas every phone browser still takes */
const MAX_PIXELS = 16_700_000;

function fileName(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `hala-foto-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
}

/**
 * Renders one frame at picture resolution and copies it out in the same task, so the canvas needs no
 * `preserveDrawingBuffer`. The screen's own render follows right after. Nothing leaves the device.
 */
export function capturePhoto(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, settings: PhotoSettings): void {
  const before = gl.getPixelRatio();
  const size = gl.getSize(new THREE.Vector2());
  const screen = window.devicePixelRatio || 1;
  const longest = Math.max(size.x, size.y);
  const ratio = Math.min(
    screen * (settings.hiRes ? 2 : 1),
    Math.sqrt(MAX_PIXELS / (size.x * size.y)),
    gl.capabilities.maxTextureSize / longest
  );
  gl.setPixelRatio(ratio);
  if (TRACED_PICTURE.draw) TRACED_PICTURE.draw(ratio);
  else gl.render(scene, camera);

  const out = document.createElement('canvas');
  out.width = gl.domElement.width;
  out.height = gl.domElement.height;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(gl.domElement, 0, 0);
  gl.setPixelRatio(before);
  TRACED_PICTURE.draw?.(before);

  const { tint } = FILTERS[settings.filter];
  if (tint) {
    ctx.globalCompositeOperation = tint.blend;
    ctx.globalAlpha = tint.alpha;
    ctx.fillStyle = tint.color;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
  if (cityState.awake) {
    const px = Math.max(10, Math.round(out.width / 110));
    ctx.font = `${px}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = px / 3;
    ctx.fillText(CREDIT, out.width - px, out.height - px * 0.6);
  }

  out.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  }, 'image/png');
}

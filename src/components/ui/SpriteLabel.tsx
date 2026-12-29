import React, { useCallback, useMemo } from 'react';
import * as THREE from 'three';

export type SpriteLabelVariant =
  | 'object'
  | 'object-selected'
  | 'champion'
  | 'zone'
  | 'zone-workshop'
  | 'zone-office'
  | 'zone-gate'
  | 'zone-yard';

interface CachedBadge {
  texture: THREE.CanvasTexture;
  aspect: number;
}

const badgeCache = new Map<string, CachedBadge>();

function getVariantColors(variant: SpriteLabelVariant): {
  bg: string;
  border: string;
  text: string;
  sub: string;
} {
  if (variant === 'object-selected') return { bg: '#ffc72e', border: '#ffc72e', text: '#1b1704', sub: '#4d4112' };
  if (variant === 'champion') return { bg: 'rgba(27, 30, 34, 0.9)', border: '#ffc72e', text: '#ffc72e', sub: '#b4bac0' };
  return { bg: 'rgba(27, 30, 34, 0.9)', border: 'rgba(27, 30, 34, 0.9)', text: '#f4f5f3', sub: '#b4bac0' };
}

export function getOrCreateBadgeTexture(
  text: string,
  subtext: string | undefined,
  variant: SpriteLabelVariant
): CachedBadge {
  const key = `${variant}::${text}::${subtext ?? ''}`;
  const existing = badgeCache.get(key);
  if (existing) return existing;

  const isZone = variant.startsWith('zone');
  const fontSize = isZone ? 22 : 24;
  const subFontSize = 18;
  const padX = 18;
  const height = isZone ? 46 : 48;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;
  mCtx.font = `700 ${fontSize}px Barlow, sans-serif`;
  const mainW = mCtx.measureText(text).width;
  let subW = 0;
  if (subtext) {
    mCtx.font = `500 ${subFontSize}px Barlow, sans-serif`;
    subW = mCtx.measureText(subtext).width + 10;
  }

  const width = Math.max(64, Math.ceil(mainW + subW + padX * 2));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const colors = getVariantColors(variant);
  const r = 10;

  // Rounded pill background
  ctx.beginPath();
  ctx.moveTo(r, 2);
  ctx.lineTo(width - r, 2);
  ctx.quadraticCurveTo(width - 2, 2, width - 2, r);
  ctx.lineTo(width - 2, height - r);
  ctx.quadraticCurveTo(width - 2, height - 2, width - r, height - 2);
  ctx.lineTo(r, height - 2);
  ctx.quadraticCurveTo(2, height - 2, 2, height - r);
  ctx.lineTo(2, r);
  ctx.quadraticCurveTo(2, 2, r, 2);
  ctx.closePath();

  ctx.fillStyle = colors.bg;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = colors.border;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `700 ${fontSize}px Barlow, sans-serif`;
  ctx.fillStyle = colors.text;
  ctx.fillText(text, padX, height / 2 + 1);

  if (subtext) {
    ctx.font = `500 ${subFontSize}px Barlow, sans-serif`;
    ctx.fillStyle = colors.sub;
    ctx.fillText(subtext, padX + mainW + 10, height / 2 + 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  const badge: CachedBadge = { texture, aspect: width / height };
  badgeCache.set(key, badge);
  return badge;
}

interface SpriteLabelProps {
  position: [number, number, number];
  text: string;
  subtext?: string;
  variant?: SpriteLabelVariant;
  /** World-space height in meters */
  height?: number;
}

/** Nearer than this (m) a badge grows no more on the screen: beside a low car it hangs right before the eyes */
const FULL_SIZE_FROM = 4;
const at = new THREE.Vector3();
const eye = new THREE.Vector3();

/**
 * Zero-DOM GPU billboard badge rendered as a Three.js Sprite.
 * Replaces 30 per-frame DOM-mutating <Html> portals with cached GPU textures (0ms DOM layout/paint!).
 */
export const SpriteLabel: React.FC<SpriteLabelProps> = React.memo(({
  position,
  text,
  subtext,
  variant = 'object',
  height = 0.42,
}) => {
  const { texture, aspect } = useMemo(
    () => getOrCreateBadgeTexture(text, subtext, variant),
    [text, subtext, variant]
  );

  const beforeRender = useCallback(function (this: THREE.Object3D, _gl: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera) {
    const distance = at.setFromMatrixPosition(this.matrixWorld).distanceTo(eye.setFromMatrixPosition(camera.matrixWorld));
    const size = height * Math.min(1, Math.max(0.05, distance / FULL_SIZE_FROM));
    if (Math.abs(this.scale.y - size) < 0.001) return;
    this.scale.set(size * aspect, size, 1);
    this.updateMatrixWorld();
  }, [height, aspect]);

  return (
    <sprite
      onBeforeRender={beforeRender}
      position={position}
      scale={[height * aspect, height, 1]}
      renderOrder={20}
    >
      <spriteMaterial
        map={texture}
        transparent
        depthTest={false}
        depthWrite={false}
        toneMapped={false}
      />
    </sprite>
  );
});

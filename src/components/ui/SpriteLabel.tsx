import React, { useMemo } from 'react';
import * as THREE from 'three';

export type SpriteLabelVariant =
  | 'object'
  | 'object-selected'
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
  switch (variant) {
    case 'object-selected':
      return {
        bg: 'rgba(37, 99, 235, 0.94)',
        border: 'rgba(147, 197, 253, 0.95)',
        text: '#ffffff',
        sub: '#dbeafe',
      };
    case 'object':
      return {
        bg: 'rgba(15, 23, 42, 0.86)',
        border: 'rgba(148, 163, 184, 0.42)',
        text: '#f8fafc',
        sub: '#94a3b8',
      };
    case 'zone-workshop':
      return {
        bg: 'rgba(120, 53, 15, 0.84)',
        border: 'rgba(251, 191, 36, 0.65)',
        text: '#fef3c7',
        sub: '#fde68a',
      };
    case 'zone-office':
      return {
        bg: 'rgba(30, 58, 138, 0.84)',
        border: 'rgba(96, 165, 250, 0.65)',
        text: '#dbeafe',
        sub: '#93c5fd',
      };
    case 'zone-gate':
      return {
        bg: 'rgba(6, 78, 59, 0.86)',
        border: 'rgba(52, 211, 153, 0.72)',
        text: '#d1fae5',
        sub: '#6ee7b7',
      };
    case 'zone-yard':
      return {
        bg: 'rgba(30, 41, 59, 0.82)',
        border: 'rgba(148, 163, 184, 0.5)',
        text: '#e2e8f0',
        sub: '#cbd5e1',
      };
    case 'zone':
    default:
      return {
        bg: 'rgba(15, 23, 42, 0.82)',
        border: 'rgba(148, 163, 184, 0.45)',
        text: '#f1f5f9',
        sub: '#94a3b8',
      };
  }
}

function getOrCreateBadgeTexture(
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
  mCtx.font = `700 ${fontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
  const mainW = mCtx.measureText(text).width;
  let subW = 0;
  if (subtext) {
    mCtx.font = `500 ${subFontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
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
  ctx.font = `700 ${fontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillStyle = colors.text;
  ctx.fillText(text, padX, height / 2 + 1);

  if (subtext) {
    ctx.font = `500 ${subFontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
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

  return (
    <sprite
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

import { HALL } from '../types';
import type { BannerId } from '../utils/bannerTextures';
import { propertyLocalToWorld, type GarageProperty } from './properties';

export interface MotorsportFlagInfo {
  id: BannerId;
  name: string;
  accent: string;
}

/** All 18 motorsport / JDM wall banners available to buy in "Kup" and steal from halls */
export const MOTORSPORT_FLAGS: readonly MotorsportFlagInfo[] = [
  { id: 'ebisu', name: 'Flaga Ebisu Circuit', accent: '#2563eb' },
  { id: 'option', name: 'Flaga Option', accent: '#ef4444' },
  { id: 'hks', name: 'Flaga HKS', accent: '#a855f7' },
  { id: 'greddy', name: 'Flaga GReddy', accent: '#1d4ed8' },
  { id: 'mazdaspeed', name: 'Flaga Mazdaspeed', accent: '#dc2626' },
  { id: 'bmw_m', name: 'Flaga M Power', accent: '#2563eb' },
  { id: 'nismo', name: 'Flaga NISMO', accent: '#ef4444' },
  { id: 'bride', name: 'Flaga BRIDE', accent: '#f97316' },
  { id: 'driftworks', name: 'Flaga Driftworks', accent: '#f59e0b' },
  { id: 'advan', name: 'Flaga ADVAN', accent: '#dc2626' },
  { id: 'sti', name: 'Flaga Subaru STI', accent: '#ec4899' },
  { id: '326power', name: 'Flaga 326POWER', accent: '#eab308' },
  { id: 'nardi', name: 'Flaga Nardi Torino', accent: '#15803d' },
  { id: 'work', name: 'Flaga WORK Wheels', accent: '#f59e0b' },
  { id: 'tomei', name: 'Flaga TOMEI', accent: '#ef4444' },
  { id: 'recaro', name: 'Flaga RECARO', accent: '#dc2626' },
  { id: 'nightride', name: 'Flaga Nightride', accent: '#8b5cf6' },
  { id: 'japfest', name: 'Flaga Japfest', accent: '#f59e0b' },
];

export const ALL_BANNER_IDS: readonly BannerId[] = MOTORSPORT_FLAGS.map((f) => f.id);

export function bannerDisplayName(id: BannerId): string {
  return MOTORSPORT_FLAGS.find((f) => f.id === id)?.name ?? `Flaga ${id.toUpperCase()}`;
}

export function isBannerId(v: unknown): v is BannerId {
  return typeof v === 'string' && ALL_BANNER_IDS.includes(v as BannerId);
}

export interface WallBannerSlot {
  slotId: string;
  bannerId: BannerId;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  ry: number;
}

const PARTITION_BANNER_ROWS: Array<{
  front: Array<{ id: BannerId; z: number; w: number }>;
  back: Array<{ id: BannerId; z: number; w: number }>;
}> = [
  {
    front: [
      { id: '326power', z: 1.44, w: 2.74 },
      { id: 'bride', z: 4.31, w: 2.74 },
      { id: 'nightride', z: 7.25, w: 2.86 },
      { id: 'driftworks', z: 10.62, w: 3.35 },
    ],
    back: [
      { id: 'work', z: 1.44, w: 2.74 },
      { id: 'bmw_m', z: 4.31, w: 2.74 },
      { id: 'option', z: 7.25, w: 2.86 },
      { id: 'mazdaspeed', z: 10.19, w: 2.74 },
      { id: 'nardi', z: 13.06, w: 2.74 },
    ],
  },
  {
    front: [
      { id: 'tomei', z: 1.44, w: 2.74 },
      { id: 'bmw_m', z: 4.31, w: 2.74 },
      { id: 'ebisu', z: 7.25, w: 2.86 },
      { id: 'mazdaspeed', z: 10.19, w: 2.74 },
      { id: 'recaro', z: 13.06, w: 2.74 },
    ],
    back: [
      { id: 'nismo', z: 1.44, w: 2.74 },
      { id: 'greddy', z: 4.31, w: 2.74 },
      { id: 'hks', z: 7.25, w: 2.86 },
      { id: '326power', z: 10.19, w: 2.74 },
      { id: 'work', z: 13.06, w: 2.74 },
    ],
  },
  {
    front: [
      { id: 'recaro', z: 1.44, w: 2.74 },
      { id: 'driftworks', z: 4.31, w: 2.74 },
      { id: 'japfest', z: 7.25, w: 2.86 },
      { id: 'option', z: 10.19, w: 2.74 },
      { id: 'nardi', z: 13.06, w: 2.74 },
    ],
    back: [
      { id: 'sti', z: 1.44, w: 2.74 },
      { id: 'mazdaspeed', z: 4.31, w: 2.74 },
      { id: 'advan', z: 7.25, w: 2.86 },
      { id: 'bmw_m', z: 10.19, w: 2.74 },
      { id: 'sti', z: 13.06, w: 2.74 },
    ],
  },
];

/** All 31 wall banners inside Smardzów Main Hall (shared between Hall.tsx rendering & flag theft detection) */
export const MAIN_HALL_BANNERS: readonly WallBannerSlot[] = (() => {
  const out: WallBannerSlot[] = [];
  const lintelY = (HALL.LINTEL_Y_MIN + HALL.LINTEL_Y_MAX) / 2;
  HALL.PARTITIONS.forEach((p, idx) => {
    const row = PARTITION_BANNER_ROWS[idx];
    row.front.forEach((b, j) =>
      out.push({
        slotId: `main-p${idx}-f${j}`,
        bannerId: b.id,
        x: p.xMin - 0.018,
        y: lintelY,
        z: b.z,
        w: b.w,
        h: 0.88,
        ry: -Math.PI / 2,
      }),
    );
    row.back.forEach((b, j) =>
      out.push({
        slotId: `main-p${idx}-b${j}`,
        bannerId: b.id,
        x: p.xMax + 0.018,
        y: lintelY,
        z: b.z,
        w: b.w,
        h: 0.88,
        ry: Math.PI / 2,
      }),
    );
  });
  out.push({
    slotId: 'main-far-end',
    bannerId: '326power',
    x: HALL.LENGTH - 0.02,
    y: 3.2,
    z: 7.25,
    w: 2.86,
    h: 0.88,
    ry: -Math.PI / 2,
  });
  out.push({
    slotId: 'main-gate-header',
    bannerId: 'greddy',
    x: 0.024,
    y: 3.35,
    z: (HALL.GATE_Z_MIN + HALL.GATE_Z_MAX) / 2,
    w: 2.86,
    h: 0.62,
    ry: Math.PI / 2,
  });
  return out;
})();

/** Deterministic motorsport banner hanging inside any non-main rentable garage/hall */
export function propertyDefaultBanner(prop: GarageProperty): {
  slotId: string;
  bannerId: BannerId;
  x: number;
  z: number;
} {
  let hash = 0;
  for (let i = 0; i < prop.id.length; i++) hash = (hash * 31 + prop.id.charCodeAt(i)) >>> 0;
  const bannerId = ALL_BANNER_IDS[hash % ALL_BANNER_IDS.length];
  const worldPos = propertyLocalToWorld(prop, prop.length / 2 - 0.35, 0);
  return {
    slotId: `prop-banner-${prop.id}`,
    bannerId,
    x: worldPos.x,
    z: worldPos.z,
  };
}

import React, { useMemo } from 'react';
import * as THREE from 'three';
import { CATALOG, isRackKind, isWidthConfigurableKind, ObjectKind, RACK_SPECS, WIDTH_SPECS } from '../../types';
import { BannerId, createPitboxBannerTexture } from '../../utils/bannerTextures';
import { DEFAULT_PALLET_RACK, encodePalletRack, type PalletRack } from '../../planner/palletRack';
import { MergedGeometryBuilder } from '../../utils/meshMerge';
import { buildPalletRack } from './palletRackModel';
import {
  getBrushedMetalTextures,
  getFabricTextures,
  getJdmPosterTexture,
  getPegboardTextures,
  getSharedOsbTextures,
  getSharedRubberMatTextures,
  getTvScreenTexture,
  getWoodGrainTextures,
} from '../../utils/textures';
import {
  createCustomFlagTexture,
  customFlagCacheKey,
  type CustomFlagDesign,
} from '../../haliniarstwo/flagCreator';

interface FurnitureModelProps {
  kind: ObjectKind;
  selected: boolean;
  color?: string;
  customWidth?: number;
  customHeight?: number;
  shelfLevels?: number;
  rack?: PalletRack;
  customFlag?: CustomFlagDesign;
  bannerId?: BannerId;
}

interface MergedPartSpec {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Whether this mesh gets blue emissive highlight when selected */
  highlightOnSelect?: boolean;
}

const NORMAL_SCALES = {
  rubber: new THREE.Vector2(1.25, 1.25),
  osb: new THREE.Vector2(1.15, 1.15),
  wood: new THREE.Vector2(0.75, 0.75),
  fabric: new THREE.Vector2(0.95, 0.95),
  pegboard: new THREE.Vector2(1.2, 1.2),
  metal: new THREE.Vector2(0.55, 0.55),
};

// Shared vertex-colored materials reused across ALL furniture instances in the entire hall
let sharedMats: {
  matteVC: THREE.MeshStandardMaterial;
  metalVC: THREE.MeshStandardMaterial;
  plexiglass: THREE.MeshPhysicalMaterial;
  rubberTrim: THREE.MeshStandardMaterial;
  rubberTrimSelected: THREE.MeshStandardMaterial;
} | null = null;

function getSharedFurnitureMaterials() {
  if (sharedMats) return sharedMats;
  sharedMats = {
    matteVC: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.24,
    }),
    metalVC: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.75,
    }),
    plexiglass: new THREE.MeshPhysicalMaterial({
      color: '#dceeff',
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.05,
    }),
    rubberTrim: new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.6 }),
    rubberTrimSelected: new THREE.MeshStandardMaterial({ color: '#60a5fa', roughness: 0.6 }),
  };
  return sharedMats;
}

const furnitureBundleCache = new Map<string, MergedPartSpec[]>();

/**
 * Builds & caches merged BufferGeometries + shared Materials ONCE per furniture ObjectKind
 * (or per kind+height+levels tuple for configurable storage racks).
 * Collapses ~750 furniture draw calls across the hall down to ~75 with 1:1 visual fidelity!
 */
function getFurnitureBundle(
  kind: ObjectKind,
  customWidth?: number,
  customHeight?: number,
  shelfLevels?: number,
  color?: string,
  palletRack: PalletRack = DEFAULT_PALLET_RACK,
  customFlag?: CustomFlagDesign,
  explicitBannerId?: BannerId
): MergedPartSpec[] {
  const isRack = isRackKind(kind);
  const hasCustomW = isWidthConfigurableKind(kind);
  const effW = hasCustomW
    ? Math.max(WIDTH_SPECS.MIN_WIDTH, Math.min(WIDTH_SPECS.MAX_WIDTH, customWidth ?? CATALOG[kind].width))
    : CATALOG[kind].width;
  const rackH = isRack
    ? Math.max(
        RACK_SPECS.MIN_HEIGHT,
        Math.min(RACK_SPECS.MAX_HEIGHT, customHeight ?? CATALOG[kind].height)
      )
    : CATALOG[kind].height;
  const rackLevels = isRack
    ? Math.max(
        RACK_SPECS.MIN_LEVELS,
        Math.min(RACK_SPECS.MAX_LEVELS, Math.round(shelfLevels ?? RACK_SPECS.DEFAULT_LEVELS))
      )
    : RACK_SPECS.DEFAULT_LEVELS;
  const accentHex = color ?? CATALOG[kind].defaultColor;
  const colorKeyed =
    kind === 'jdm_poster' ||
    kind === 'halina_banner' ||
    kind === 'sofa' ||
    kind === 'armchair' ||
    kind === 'compressor';
  const cacheKey = kind === 'halina_banner' && customFlag
    ? `${kind}:custom:${customFlagCacheKey(customFlag)}`
    : kind === 'halina_banner' && explicitBannerId
      ? `${kind}:banner:${explicitBannerId}`
      : isRack
        ? `${kind}:${effW.toFixed(2)}:${rackH.toFixed(2)}:${rackLevels}`
        : hasCustomW
          ? `${kind}:${effW.toFixed(2)}`
          : colorKeyed
            ? `${kind}:${accentHex}`
            : kind === 'pallet_rack'
              ? `${kind}:${encodePalletRack(palletRack).join(':')}`
              : kind;

  const existing = furnitureBundleCache.get(cacheKey);
  if (existing) return existing;

  const spec = CATALOG[kind];
  const mats = getSharedFurnitureMaterials();
  const parts: MergedPartSpec[] = [];

  if (kind === 'rubber_mat') {
    const W = spec.width;
    const D = spec.length;
    const H = spec.height;
    const rubberTex = getSharedRubberMatTextures();

    const deck = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(W, H, D, 0, H / 2, 0)
      .build();
    const trim = new MergedGeometryBuilder({ vertexColors: false, keepUv: false })
      .addBox(W, 0.003, 0.06, 0, H + 0.001, D / 2 - 0.03)
      .addBox(W, 0.003, 0.06, 0, H + 0.001, -D / 2 + 0.03)
      .build();

    parts.push(
      {
        geometry: deck,
        material: new THREE.MeshStandardMaterial({
          map: rubberTex.map,
          normalMap: rubberTex.normalMap,
          normalScale: NORMAL_SCALES.rubber,
          roughnessMap: rubberTex.roughnessMap,
          roughness: 0.92,
          metalness: 0.06,
        }),
        receiveShadow: true,
        highlightOnSelect: true,
      },
      {
        geometry: trim,
        material: mats.rubberTrim,
      }
    );
  } else if (kind === 'milling_machine') {
    const W = spec.width;
    const D = spec.length;
    const standH = 0.88;
    const boxH = 0.96;
    const boxBottomY = standH;
    const boxCenterY = boxBottomY + boxH / 2;
    const roofY = boxBottomY + boxH;
    const steelDark = '#2d333b';
    const frontWinW = (W - 0.56) / 2;
    const frontWinX = frontWinW / 2 + 0.09;
    const osbTex = getSharedOsbTextures();

    // 1. All OSB enclosure panels merged into 1 draw call
    const osb = new MergedGeometryBuilder({ vertexColors: false, keepUv: true });
    osb.addBox(W, 0.024, D, 0, roofY + 0.012, 0);
    osb.addBox(W - 0.04, boxH, 0.024, 0, boxCenterY, -D / 2 + 0.015);
    for (const side of [-1, 1] as const) {
      const sx = side * (W / 2 - 0.015);
      osb.addBox(0.024, 0.17, D - 0.08, sx, boxCenterY + boxH / 2 - 0.085, 0);
      osb.addBox(0.024, 0.17, D - 0.08, sx, boxCenterY - boxH / 2 + 0.085, 0);
      osb.addBox(0.024, boxH - 0.34, 0.16, sx, boxCenterY, D / 2 - 0.12);
      osb.addBox(0.024, boxH - 0.34, 0.16, sx, boxCenterY, -D / 2 + 0.12);
    }
    const fz = D / 2 - 0.015;
    osb.addBox(W - 0.08, 0.17, 0.024, 0, boxCenterY + boxH / 2 - 0.085, fz);
    osb.addBox(W - 0.08, 0.17, 0.024, 0, boxCenterY - boxH / 2 + 0.085, fz);
    [-W / 2 + 0.11, 0, W / 2 - 0.11].forEach((sx, i) => {
      osb.addBox(i === 1 ? 0.16 : 0.12, boxH - 0.34, 0.024, sx, boxCenterY, fz);
    });

    // 2. All plexiglass viewing windows merged into 1 draw call
    const glass = new MergedGeometryBuilder({ vertexColors: false, keepUv: false });
    for (const side of [-1, 1] as const) {
      glass.addBox(0.01, boxH - 0.34, D - 0.4, side * (W / 2 - 0.015), boxCenterY, 0);
    }
    for (const wx of [-frontWinX, frontWinX]) {
      glass.addBox(frontWinW, boxH - 0.34, 0.01, wx, boxCenterY, fz);
    }

    // 3. Matte steel frame, chip trough, internal CNC column, hose & controller -> 1 draw call
    const body = new MergedGeometryBuilder();
    const corners: Array<[number, number]> = [
      [-W / 2 + 0.03, -D / 2 + 0.03],
      [W / 2 - 0.03, -D / 2 + 0.03],
      [-W / 2 + 0.03, D / 2 - 0.03],
      [W / 2 - 0.03, D / 2 - 0.03],
    ];
    for (const [lx, lz] of corners) {
      body.addBox(0.06, standH, 0.06, lx, standH / 2, lz, steelDark);
      body.addBox(0.06, boxH, 0.06, lx, boxCenterY, lz, steelDark);
    }
    body.addBox(W, 0.06, D, 0, standH - 0.03, 0, steelDark);
    body.addCylinder(0.36, 0.36, W - 0.16, 12, 0, standH - 0.04, 0, '#3b2c28', 0, 0, -Math.PI / 2, false, 0, Math.PI);
    // Internal CNC gantry & column
    const cy0 = boxBottomY + 0.02;
    body.addBox(0.32, 0.72, 0.26, 0, cy0 + 0.42, -0.22, '#d8dde4');
    body.addBox(W - 0.42, 0.14, 0.18, 0, cy0 + 0.56, -0.02, '#c9d0d8');
    body.addBox(0.24, 0.32, 0.22, 0, cy0 + 0.52, 0.04, '#bfc8d2');
    // Blue coiled air hose
    body.addCylinder(0.035, 0.035, 0.42, 10, W / 2 + 0.03, standH + 0.05, 0.05, '#2563eb', Math.PI / 2, 0, 0);
    // Beige controller box + dark display
    body.addBox(0.48, 0.16, 0.34, 0.45, roofY + 0.09, -0.1, '#b7b1a1');
    body.addBox(0.36, 0.08, 0.01, 0.45, roofY + 0.1, 0.075, '#1f2937');

    // 4. Metallic aluminum T-slot bed, spindle, latch & brass hinges -> 1 draw call
    const metal = new MergedGeometryBuilder();
    metal.addBox(W - 0.38, 0.06, 0.62, 0, cy0 + 0.06, 0, '#cbd5e1');
    metal.addCylinder(0.046, 0.034, 0.26, 10, 0, cy0 + 0.26, 0.06, '#94a3b8');
    metal.addBox(0.11, 0.036, 0.02, 0, boxCenterY - 0.02, fz + 0.02, '#cbd5e1');
    for (const hx of [-W / 2 + 0.045, W / 2 - 0.045]) {
      for (const hy of [-0.36, 0.36]) {
        metal.addBox(0.075, 0.045, 0.01, hx, boxCenterY + hy, fz + 0.018, '#b59449');
      }
    }

    parts.push(
      {
        geometry: osb.build(),
        material: new THREE.MeshStandardMaterial({
          map: osbTex.map,
          normalMap: osbTex.normalMap,
          normalScale: NORMAL_SCALES.osb,
          roughnessMap: osbTex.roughnessMap,
          color: '#d9b57d',
          roughness: 0.9,
          metalness: 0.04,
        }),
        castShadow: true,
        receiveShadow: true,
        highlightOnSelect: true,
      },
      { geometry: body.build(), material: mats.matteVC, castShadow: true, receiveShadow: true },
      { geometry: metal.build(), material: mats.metalVC },
      { geometry: glass.build(), material: mats.plexiglass }
    );
  } else if (kind === 'bhp_lockers') {
    const W = spec.width;
    const D = spec.length;
    const H = spec.height;
    const cols = 4;
    const colW = (W - 0.04) / cols;
    const metalTex = getBrushedMetalTextures(2, 2);

    const doors = new MergedGeometryBuilder({ vertexColors: false, keepUv: true });
    const body = new MergedGeometryBuilder();
    const chrome = new MergedGeometryBuilder();

    body.addBox(W - 0.02, 0.1, D - 0.04, 0, 0.05, 0, '#334155');
    body.addBox(W, H - 0.1, D - 0.02, 0, 0.1 + (H - 0.1) / 2, -0.01, '#cbd5e1');

    const doorCenterY = 0.1 + (H - 0.1) / 2;
    const doorZ = D / 2 - 0.005;
    for (let idx = 0; idx < cols; idx++) {
      const dx = -W / 2 + 0.02 + colW * (idx + 0.5);
      doors.addBox(colW - 0.022, H - 0.15, 0.022, dx, doorCenterY, doorZ);
      for (const vy of [0.68, 0.63, 0.58, -0.64, -0.69]) {
        body.addBox(colW * 0.52, 0.014, 0.006, dx, doorCenterY + vy, doorZ + 0.013, '#1e3a8a');
      }
      body.addBox(0.1, 0.045, 0.006, dx, doorCenterY + 0.44, doorZ + 0.013, '#f8fafc');
      chrome.addBox(0.028, 0.11, 0.018, dx + colW * 0.3, doorCenterY + 0.06, doorZ + 0.016, '#e2e8f0');
    }

    parts.push(
      {
        geometry: doors.build(),
        material: new THREE.MeshStandardMaterial({
          map: metalTex.map,
          normalMap: metalTex.normalMap,
          normalScale: NORMAL_SCALES.metal,
          roughnessMap: metalTex.roughnessMap,
          color: '#2563eb',
          metalness: 0.34,
          roughness: 0.72,
        }),
        castShadow: true,
        highlightOnSelect: true,
      },
      { geometry: body.build(), material: mats.matteVC, castShadow: true, receiveShadow: true, highlightOnSelect: true },
      { geometry: chrome.build(), material: mats.metalVC }
    );
  } else if (kind === 'sofa') {
    const W = spec.width;
    const L = spec.length;
    const fabricTex = getFabricTextures(5, 5);
    const woodTex = getWoodGrainTextures(2, 1);
    const useCustomColor = Boolean(color && color !== CATALOG.sofa.defaultColor);
    const seatCol = useCustomColor ? accentHex : '#94a3b8';
    const backCol = useCustomColor ? accentHex : '#73839a';

    const fabric = new MergedGeometryBuilder({ vertexColors: true, keepUv: true });
    fabric.addBox(0.9, 0.44, L, -W / 2 + 0.45, 0.22, 0, seatCol);
    fabric.addBox(0.24, 0.44, L, -W / 2 + 0.12, 0.62, 0, backCol);
    fabric.addBox(W - 0.9, 0.44, 0.9, 0.45, 0.22, -L / 2 + 0.45, seatCol);
    fabric.addBox(W - 0.9, 0.44, 0.24, 0.45, 0.62, -L / 2 + 0.12, backCol);
    fabric.addBox(0.88, 0.24, 0.2, -W / 2 + 0.45, 0.48, L / 2 - 0.1, backCol);

    const wood = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(0.68, 0.05, 1.1, 0.42, 0.4, 0.42)
      .build();

    const extras = new MergedGeometryBuilder();
    extras.addBox(0.16, 0.34, 0.36, -W / 2 + 0.34, 0.54, -L / 2 + 0.42, '#b91c1c', 0.12, 0.45, -0.18);
    extras.addBox(0.15, 0.32, 0.36, -W / 2 + 0.34, 0.54, 0.48, '#d97706', 0.08, 0.12, -0.22);
    extras.addBox(0.36, 0.32, 0.15, 0.42, 0.54, -L / 2 + 0.34, '#1d4ed8', -0.22, 0.1, 0.08);
    for (const [lx, lz] of [[0.13, -0.06], [0.71, -0.06], [0.13, 0.9], [0.71, 0.9]]) {
      extras.addBox(0.04, 0.38, 0.04, lx, 0.2, lz, '#1e293b');
    }

    parts.push(
      {
        geometry: fabric.build(),
        material: new THREE.MeshStandardMaterial({
          map: fabricTex.map,
          normalMap: fabricTex.normalMap,
          normalScale: NORMAL_SCALES.fabric,
          roughnessMap: fabricTex.roughnessMap,
          color: '#ffffff',
          vertexColors: true,
          roughness: 0.96,
        }),
        castShadow: true,
        receiveShadow: true,
        highlightOnSelect: true,
      },
      {
        geometry: wood,
        material: new THREE.MeshStandardMaterial({
          map: woodTex.map,
          normalMap: woodTex.normalMap,
          normalScale: NORMAL_SCALES.wood,
          roughnessMap: woodTex.roughnessMap,
          color: '#d8b48a',
          roughness: 0.82,
        }),
        castShadow: true,
        receiveShadow: true,
      },
      { geometry: extras.build(), material: mats.matteVC, castShadow: true }
    );
  } else if (kind === 'office_desk') {
    const W = spec.width;
    const D = spec.length;
    const H = spec.height;
    const woodTex = getWoodGrainTextures(2, 1);

    const top = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(W, 0.04, D, 0, H - 0.02, 0)
      .build();

    const body = new MergedGeometryBuilder();
    body.addBox(0.045, H - 0.04, D - 0.08, -W / 2 + 0.05, (H - 0.04) / 2, 0, '#374151');
    body.addBox(0.045, H - 0.04, D - 0.08, W / 2 - 0.05, (H - 0.04) / 2, 0, '#374151');
    body.addBox(W - 0.14, 0.34, 0.025, 0, H * 0.56, -D / 2 + 0.05, '#b48a5b');
    body.addBox(0.38, 0.56, D - 0.14, W / 2 - 0.26, 0.3, 0.02, '#475569');
    // Monitor + keyboard
    body.addBox(0.18, 0.02, 0.14, -0.08, H + 0.01, -0.14, '#1f2937');
    body.addBox(0.04, 0.16, 0.03, -0.08, H + 0.1, -0.17, '#1f2937');
    body.addBox(0.58, 0.34, 0.028, -0.08, H + 0.25, -0.16, '#111827');
    body.addBox(0.38, 0.016, 0.13, -0.08, H + 0.01, 0.08, '#334155');
    // Swivel chair
    const cz = D / 2 + 0.24;
    body.addCylinder(0.26, 0.26, 0.04, 5, -0.08, 0.05, cz, '#1f2937');
    body.addCylinder(0.03, 0.03, 0.38, 8, -0.08, 0.24, cz, '#475569');
    body.addBox(0.46, 0.07, 0.44, -0.08, 0.46, cz, '#1e293b');
    body.addBox(0.44, 0.5, 0.06, -0.08, 0.74, cz + 0.2, '#1e293b');

    parts.push(
      {
        geometry: top,
        material: new THREE.MeshStandardMaterial({
          map: woodTex.map,
          normalMap: woodTex.normalMap,
          normalScale: NORMAL_SCALES.wood,
          roughnessMap: woodTex.roughnessMap,
          color: '#e2be94',
          roughness: 0.78,
        }),
        castShadow: true,
        receiveShadow: true,
        highlightOnSelect: true,
      },
      { geometry: body.build(), material: mats.matteVC, castShadow: true }
    );
  } else if (kind === 'workbench') {
    const W = effW;
    const D = spec.length;
    const tableH = 0.9;
    const pegZ = -D / 2 + 0.035;
    const woodTex = getWoodGrainTextures(2, 1);
    const pegboardTex = getPegboardTextures(4, 2);
    const metalTex = getBrushedMetalTextures(2, 2);
    const pedW = Math.min(0.68, W * 0.34);
    const pedX = W / 2 - pedW / 2 - 0.06;
    const shelfW = Math.max(0.24, W - pedW - 0.16);
    const shelfX = -W / 2 + shelfW / 2 + 0.06;

    const top = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(W, 0.06, D, 0, tableH - 0.03, 0)
      .build();
    const peg = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(W - 0.06, 0.88, 0.028, 0, 1.46, pegZ)
      .build();
    const pedestal = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(pedW, 0.72, D - 0.1, pedX, 0.46, 0)
      .build();

    const body = new MergedGeometryBuilder();
    for (const [lx, lz] of [
      [-W / 2 + 0.05, -D / 2 + 0.05],
      [W / 2 - 0.05, -D / 2 + 0.05],
      [-W / 2 + 0.05, D / 2 - 0.05],
      [W / 2 - 0.05, D / 2 - 0.05],
    ]) {
      body.addBox(0.06, tableH - 0.06, 0.06, lx, (tableH - 0.06) / 2, lz, '#374151');
    }
    body.addBox(shelfW, 0.03, D - 0.12, shelfX, 0.22, 0, '#4b5563');
    body.addBox(0.18, 0.14, 0.22, -W / 2 + 0.22, tableH + 0.07, D / 2 - 0.12, '#1d4ed8');
    body.addBox(0.045, 1.06, 0.045, -W / 2 + 0.04, 1.42, pegZ, '#334155');
    body.addBox(0.045, 1.06, 0.045, W / 2 - 0.04, 1.42, pegZ, '#334155');
    body.addBox(W - 0.08, 0.025, 0.16, 0, 1.88, pegZ + 0.08, '#475569');

    const binCount = Math.max(2, Math.floor((W - 0.24) / 0.28));
    for (let i = 0; i < binCount; i++) {
      const bx = -W / 2 + 0.2 + ((W - 0.4) * (i + 0.5)) / binCount;
      body.addBox(0.2, 0.13, 0.14, bx, 1.78, pegZ + 0.08, i % 2 === 0 ? '#dc2626' : '#2563eb');
    }
    const toolScale = Math.min(1, W / 1.6);
    for (let si = 0; si < 4; si++) {
      body.addCylinder(0.016, 0.016, 0.09, 6, (-0.12 + si * 0.08) * toolScale, 1.4, pegZ + 0.024, si % 2 === 0 ? '#ef4444' : '#eab308');
    }
    body.addBox(0.024, 0.28, 0.018, 0.32 * toolScale, 1.3, pegZ + 0.024, '#b07d4f');
    body.addBox(0.11, 0.04, 0.032, 0.32 * toolScale, 1.44, pegZ + 0.024, '#334155');

    const chrome = new MergedGeometryBuilder();
    for (const dy of [0.25, 0.46, 0.67]) {
      chrome.addBox(pedW * 0.62, 0.025, 0.03, pedX, dy, D / 2 - 0.04, '#e2e8f0');
    }
    const wrenchCount = Math.max(3, Math.min(8, Math.floor(W * 3)));
    for (let wi = 0; wi < wrenchCount; wi++) {
      chrome.addBox(0.022, 0.28 - (wi % 6) * 0.026, 0.012, -W / 2 + 0.18 + wi * 0.075, 1.32 + (wi % 6) * 0.014, pegZ + 0.024, '#cbd5e1');
    }
    for (let si = 0; si < 4; si++) {
      chrome.addCylinder(0.005, 0.005, 0.16, 6, (-0.12 + si * 0.08) * toolScale, 1.27, pegZ + 0.024, '#cbd5e1');
    }

    parts.push(
      {
        geometry: top,
        material: new THREE.MeshStandardMaterial({
          map: woodTex.map,
          normalMap: woodTex.normalMap,
          normalScale: NORMAL_SCALES.wood,
          roughnessMap: woodTex.roughnessMap,
          color: '#e4ba88',
          roughness: 0.8,
        }),
        castShadow: true,
        receiveShadow: true,
        highlightOnSelect: true,
      },
      {
        geometry: peg,
        material: new THREE.MeshStandardMaterial({
          map: pegboardTex.map,
          normalMap: pegboardTex.normalMap,
          normalScale: NORMAL_SCALES.pegboard,
          roughnessMap: pegboardTex.roughnessMap,
          color: '#cfd8e3',
          metalness: 0.48,
          roughness: 0.76,
        }),
        castShadow: true,
        receiveShadow: true,
        highlightOnSelect: true,
      },
      {
        geometry: pedestal,
        material: new THREE.MeshStandardMaterial({
          map: metalTex.map,
          normalMap: metalTex.normalMap,
          normalScale: NORMAL_SCALES.metal,
          roughnessMap: metalTex.roughnessMap,
          color: '#b91c1c',
          metalness: 0.32,
          roughness: 0.74,
        }),
        castShadow: true,
      },
      { geometry: body.build(), material: mats.matteVC, castShadow: true, receiveShadow: true },
      { geometry: chrome.build(), material: mats.metalVC }
    );
  } else if (kind === 'tool_cabinet') {
    const W = spec.width;
    const D = spec.length;
    const H = spec.height;
    const metalTex = getBrushedMetalTextures(2, 2);

    const carcass = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(W, H - 0.09, D, 0, 0.09 + (H - 0.09) / 2, 0)
      .build();

    const matte = new MergedGeometryBuilder();
    matte.addBox(W - 0.02, 0.016, D - 0.02, 0, H + 0.008, 0, '#1f2937');
    for (const [wx, wz] of [
      [-W / 2 + 0.08, -D / 2 + 0.08],
      [W / 2 - 0.08, -D / 2 + 0.08],
      [-W / 2 + 0.08, D / 2 - 0.08],
      [W / 2 - 0.08, D / 2 - 0.08],
    ]) {
      matte.addCylinder(0.045, 0.045, 0.035, 10, wx, 0.045, wz, '#111827', 0, 0, Math.PI / 2);
    }

    const pulls = new MergedGeometryBuilder();
    for (const y of [0.22, 0.36, 0.5, 0.64, 0.78, 0.87]) {
      pulls.addBox(W * 0.82, 0.024, 0.025, 0, y, D / 2 + 0.01, '#e2e8f0');
    }

    parts.push(
      {
        geometry: carcass,
        material: new THREE.MeshStandardMaterial({
          map: metalTex.map,
          normalMap: metalTex.normalMap,
          normalScale: NORMAL_SCALES.metal,
          roughnessMap: metalTex.roughnessMap,
          color: '#c92a2a',
          metalness: 0.36,
          roughness: 0.68,
        }),
        castShadow: true,
        receiveShadow: true,
        highlightOnSelect: true,
      },
      { geometry: matte.build(), material: mats.matteVC },
      { geometry: pulls.build(), material: mats.metalVC }
    );
  } else if (kind === 'pallet_rack') {
    parts.push({ geometry: buildPalletRack(palletRack), material: mats.matteVC, castShadow: true, receiveShadow: true, highlightOnSelect: true });
  } else if (kind === 'tire_rack' || kind === 'tire_rack_tv' || kind === 'parts_rack_bay') {
    const W = effW;
    const D = spec.length;
    const H = rackH;
    const levels = rackLevels;
    const isPartsBay = kind === 'parts_rack_bay';
    const hasTvWall = kind === 'tire_rack_tv';
    const yBottom = 0.16;
    const yTop = Math.max(yBottom + 0.35, H - 0.16);
    const shelfYs = Array.from({ length: levels }, (_, i) =>
      levels <= 1 ? yBottom : yBottom + ((yTop - yBottom) * i) / (levels - 1)
    );
    const gap = levels > 1 ? (yTop - yBottom) / (levels - 1) : H;
    const tireCount = Math.max(2, Math.floor((W - 0.2) / 0.27));
    const tireOffsets = Array.from(
      { length: tireCount },
      (_, i) => -((tireCount - 1) * 0.265) / 2 + i * 0.265
    );
    const binCount = Math.max(1, Math.floor((W - 0.18) / 0.52));
    const binW = Math.min(0.48, (W - 0.22 - (binCount - 1) * 0.08) / binCount);
    const binOffsets = Array.from(
      { length: binCount },
      (_, i) => -W / 2 + 0.11 + binW / 2 + i * (binW + 0.08)
    );
    const binH = Math.max(0.18, Math.min(0.34, gap - 0.1));

    // Collapse ALL uprights, shelves, tires, bins & TV housing into ONE single merged mesh!
    const rack = new MergedGeometryBuilder();
    for (const [ux, uz] of [
      [-W / 2 + 0.03, -D / 2 + 0.03],
      [W / 2 - 0.03, -D / 2 + 0.03],
      [-W / 2 + 0.03, D / 2 - 0.03],
      [W / 2 - 0.03, D / 2 - 0.03],
    ]) {
      rack.addBox(0.055, H, 0.055, ux, H / 2, uz, '#2b4c7e');
    }
    shelfYs.forEach((sy, idx) => {
      const isMiddle = idx > 0 && idx < levels - 1;
      rack.addBox(W - 0.02, 0.045, D - 0.02, 0, sy, 0, isMiddle ? '#ea580c' : '#64748b');
    });

    // Populate shelves 0 .. levels - 2 with bins & tires sized cleanly to available vertical clearance
    for (let idx = 0; idx < levels - 1; idx++) {
      const sy = shelfYs[idx];
      if (idx === 0) {
        for (const bx of binOffsets) {
          rack.addBox(binW, binH, 0.46, bx, sy + 0.024 + binH / 2, 0, '#475569');
        }
      } else if (gap >= 0.56 && (!isPartsBay || idx % 2 === 0)) {
        for (const tx of tireOffsets) {
          rack.addCylinder(0.26, 0.26, 0.2, 10, tx, sy + 0.28, 0, '#181a1f', 0, 0, Math.PI / 2);
        }
      } else {
        binOffsets.forEach((bx, bi) => {
          rack.addBox(
            binW,
            binH,
            0.46,
            bx,
            sy + 0.024 + binH / 2,
            0,
            bi === 1 ? '#1d4ed8' : '#334155'
          );
        });
      }
    }

    const tvW = Math.min(1.46, W - 0.18);
    const tvH = tvW * (0.84 / 1.46);
    const tvCenterY = Math.min(1.32, Math.max(0.85, H - 0.55));
    const tvShelfY = Math.max(0.45, tvCenterY - tvH / 2 - 0.14);

    if (hasTvWall) {
      const tz = D / 2 + 0.02;
      rack.addBox(W + 0.02, H, 0.036, 0, H / 2, tz, '#1f2937');
      rack.addBox(Math.min(0.6, tvW * 0.45), 0.3, 0.04, 0, tvCenterY, tz + 0.045, '#111827');
      rack.addBox(tvW, tvH, 0.042, 0, tvCenterY, tz + 0.085, '#0f172a');
      rack.addBox(Math.min(1.2, W - 0.24), 0.035, 0.22, 0, tvShelfY, tz + 0.14, '#334155');
      rack.addBox(Math.min(0.88, W - 0.36), 0.06, 0.09, 0, tvShelfY + 0.05, tz + 0.12, '#111827');
    }

    parts.push({
      geometry: rack.build(),
      material: mats.matteVC,
      castShadow: true,
      receiveShadow: true,
      highlightOnSelect: true,
    });

    if (hasTvWall) {
      const tz = D / 2 + 0.02;
      const woodTex = getWoodGrainTextures(2, 1);
      const tvTex = getTvScreenTexture();
      const slats = new MergedGeometryBuilder({ vertexColors: false, keepUv: true });
      const slatCount = Math.max(4, Math.floor((W - 0.12) / 0.12));
      for (let si = 0; si < slatCount; si++) {
        const sx = -W / 2 + 0.1 + ((W - 0.2) * si) / Math.max(1, slatCount - 1);
        slats.addBox(0.045, H - 0.04, 0.018, sx, H / 2, tz + 0.024);
      }
      const screen = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
        .addPlane(tvW - 0.06, tvH - 0.06, 0, tvCenterY, tz + 0.109)
        .build();
      const led = new MergedGeometryBuilder({ vertexColors: false, keepUv: false })
        .addSphere(0.009, 6, 6, tvW / 2 - 0.07, tvCenterY - tvH / 2 + 0.02, tz + 0.108)
        .build();

      parts.push(
        {
          geometry: slats.build(),
          material: new THREE.MeshStandardMaterial({
            map: woodTex.map,
            normalMap: woodTex.normalMap,
            normalScale: NORMAL_SCALES.wood,
            roughnessMap: woodTex.roughnessMap,
            color: '#b68a62',
            roughness: 0.82,
          }),
        },
        {
          geometry: screen,
          material: new THREE.MeshStandardMaterial({
            map: tvTex,
            emissiveMap: tvTex,
            emissive: '#ffffff',
            emissiveIntensity: 0.68,
            roughness: 0.14,
            metalness: 0.15,
          }),
        },
        {
          geometry: led,
          material: new THREE.MeshBasicMaterial({ color: '#22c55e' }),
        }
      );
    }
  } else if (kind === 'jdm_poster') {
    // Sleek wall-mounted framed JDM poster (eye level Y = 1.05..2.35 m)
    const posterW = 0.88;
    const posterH = 1.28;
    const cy = 1.7;
    const frame = new MergedGeometryBuilder();
    // Outer matte-black aluminum frame + backing
    frame.addBox(posterW + 0.06, posterH + 0.06, 0.036, 0, cy, 0, '#111827');
    // Subtle corner wall-mount standoffs
    for (const [sx, sy] of [
      [-posterW / 2, cy - posterH / 2],
      [posterW / 2, cy - posterH / 2],
      [-posterW / 2, cy + posterH / 2],
      [posterW / 2, cy + posterH / 2],
    ]) {
      frame.addCylinder(0.014, 0.014, 0.04, 8, sx, sy, -0.022, '#334155', Math.PI / 2, 0, 0);
    }
    const artwork = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addPlane(posterW - 0.02, posterH - 0.02, 0, cy, 0.02)
      .build();
    const posterTex = getJdmPosterTexture(accentHex);

    parts.push(
      { geometry: frame.build(), material: mats.matteVC, castShadow: true, highlightOnSelect: true },
      {
        geometry: artwork,
        material: new THREE.MeshStandardMaterial({
          map: posterTex,
          roughness: 0.35,
          metalness: 0.05,
        }),
      }
    );
  } else if (kind === 'potted_plant') {
    // Cozy Monstera / Ficus in modern terracotta planter
    const plant = new MergedGeometryBuilder();
    // Ceramic tapered planter pot + rim + dark soil
    plant.addCylinder(0.21, 0.15, 0.44, 16, 0, 0.22, 0, '#b56547');
    plant.addCylinder(0.225, 0.215, 0.045, 16, 0, 0.43, 0, '#c67353');
    plant.addCylinder(0.195, 0.195, 0.03, 14, 0, 0.42, 0, '#3b2c20');
    // Central wooden stems
    plant.addCylinder(0.018, 0.026, 0.56, 8, 0, 0.68, 0, '#4f6d42');
    plant.addCylinder(0.014, 0.02, 0.48, 8, 0.08, 0.66, 0.05, '#48653c', 0.18, 0, -0.25);
    plant.addCylinder(0.014, 0.02, 0.46, 8, -0.09, 0.64, -0.05, '#48653c', -0.15, 0, 0.26);
    // Lush layered broad tropical leaves
    const leafSpecs: Array<[number, number, number, number, number, number, string]> = [
      [0.0, 1.18, 0.0, 0.26, 0.35, 0.1, '#2d6a4f'],
      [0.2, 1.02, 0.14, 0.24, 0.55, -0.45, '#40916c'],
      [-0.22, 1.05, 0.1, 0.25, 0.45, 0.55, '#2d6a4f'],
      [0.14, 0.98, -0.2, 0.23, -0.5, -0.35, '#1b4332'],
      [-0.16, 0.94, -0.18, 0.24, -0.45, 0.42, '#40916c'],
      [0.24, 0.78, -0.02, 0.21, 0.15, -0.68, '#52b788'],
      [-0.24, 0.76, 0.02, 0.21, -0.1, 0.65, '#2d6a4f'],
      [0.02, 0.84, 0.24, 0.22, 0.72, 0.05, '#52b788'],
      [-0.04, 0.82, -0.24, 0.22, -0.7, -0.08, '#1b4332'],
      [0.08, 1.32, -0.06, 0.19, -0.2, -0.2, '#52b788'],
    ];
    for (const [lx, ly, lz, r, rx, rz, hex] of leafSpecs) {
      plant.addBox(r * 1.45, 0.022, r * 1.15, lx, ly, lz, hex, rx, 0, rz);
    }

    parts.push({
      geometry: plant.build(),
      material: mats.matteVC,
      castShadow: true,
      receiveShadow: true,
      highlightOnSelect: true,
    });
  } else if (kind === 'corner_led_lamp') {
    // Minimalist matte-black aluminum L-base + vertical channel (glowing RGB LED bar rendered dynamically in component)
    const lamp = new MergedGeometryBuilder();
    lamp.addBox(0.36, 0.024, 0.045, 0, 0.012, -0.155, '#111827');
    lamp.addBox(0.045, 0.024, 0.36, -0.155, 0.012, 0, '#111827');
    lamp.addBox(0.042, 1.52, 0.042, -0.155, 0.77, -0.155, '#18181b');
    lamp.addBox(0.052, 0.024, 0.052, -0.155, 1.54, -0.155, '#27272a');

    parts.push({
      geometry: lamp.build(),
      material: mats.matteVC,
      castShadow: true,
      highlightOnSelect: true,
    });
  } else if (kind === 'armchair') {
    const fabricTex = getFabricTextures(2, 2);
    const fabric = new MergedGeometryBuilder({ vertexColors: true, keepUv: true });
    fabric.addBox(0.76, 0.38, 0.76, 0, 0.23, 0.04, accentHex);
    fabric.addBox(0.76, 0.48, 0.2, 0, 0.6, -0.32, accentHex);
    fabric.addBox(0.14, 0.34, 0.78, -0.39, 0.44, 0.02, accentHex);
    fabric.addBox(0.14, 0.34, 0.78, 0.39, 0.44, 0.02, accentHex);

    const legs = new MergedGeometryBuilder();
    for (const [lx, lz] of [[-0.36, -0.34], [0.36, -0.34], [-0.36, 0.34], [0.36, 0.34]]) {
      legs.addBox(0.05, 0.08, 0.05, lx, 0.04, lz, '#1e293b');
    }
    parts.push(
      {
        geometry: fabric.build(),
        material: new THREE.MeshStandardMaterial({
          map: fabricTex.map,
          normalMap: fabricTex.normalMap,
          normalScale: NORMAL_SCALES.fabric,
          roughnessMap: fabricTex.roughnessMap,
          color: '#ffffff',
          vertexColors: true,
          roughness: 0.94,
        }),
        castShadow: true,
        receiveShadow: true,
        highlightOnSelect: true,
      },
      { geometry: legs.build(), material: mats.matteVC, castShadow: true }
    );
  } else if (kind === 'wheel_coffee_table') {
    // Stack of 2 wide alloy wheels/tires with smoked glass tabletop
    const wheelStack = new MergedGeometryBuilder();
    for (const wy of [0.12, 0.36]) {
      wheelStack.addCylinder(0.32, 0.32, 0.22, 20, 0, wy, 0, '#181a1f');
      wheelStack.addCylinder(0.22, 0.22, 0.23, 18, 0, wy, 0, '#d6dde6');
      wheelStack.addCylinder(0.16, 0.16, 0.235, 16, 0, wy, 0, '#334155');
      // 5 alloy spokes
      for (let s = 0; s < 5; s++) {
        const a = (s * Math.PI * 2) / 5;
        wheelStack.addBox(0.04, 0.238, 0.18, Math.sin(a) * 0.09, wy, Math.cos(a) * 0.09, '#e2e8f0', 0, a, 0);
      }
    }
    const glassTop = new MergedGeometryBuilder({ vertexColors: false, keepUv: false })
      .addCylinder(0.39, 0.39, 0.018, 24, 0, 0.5, 0)
      .build();
    parts.push(
      { geometry: wheelStack.build(), material: mats.metalVC, castShadow: true, receiveShadow: true, highlightOnSelect: true },
      {
        geometry: glassTop,
        material: new THREE.MeshPhysicalMaterial({
          color: '#c8e0ee',
          transparent: true,
          opacity: 0.42,
          roughness: 0.08,
          metalness: 0.12,
        }),
        receiveShadow: true,
      }
    );
  } else if (kind === 'engine_crane') {
    // Orange 2T hydraulic engine crane on casters
    const crane = new MergedGeometryBuilder();
    const orange = '#ea580c';
    const dark = '#1f2937';
    // Two long angled base legs + crossbeam
    crane.addBox(0.08, 0.08, 1.56, -0.34, 0.11, 0, orange, 0, -0.08, 0);
    crane.addBox(0.08, 0.08, 1.56, 0.34, 0.11, 0, orange, 0, 0.08, 0);
    crane.addBox(0.88, 0.09, 0.1, 0, 0.11, -0.72, orange);
    // 4 casters
    for (const [wx, wz] of [[-0.4, -0.72], [0.4, -0.72], [-0.28, 0.72], [0.28, 0.72]]) {
      crane.addCylinder(0.045, 0.045, 0.04, 10, wx, 0.045, wz, dark, 0, 0, Math.PI / 2);
    }
    // Upright mast + rear brace
    crane.addBox(0.09, 1.48, 0.09, 0, 0.85, -0.66, orange);
    crane.addBox(0.06, 0.9, 0.06, -0.22, 0.54, -0.66, orange, 0, 0, -0.42);
    crane.addBox(0.06, 0.9, 0.06, 0.22, 0.54, -0.66, orange, 0, 0, 0.42);
    // Main angled boom + extension
    crane.addBox(0.08, 0.09, 1.48, 0, 1.66, -0.02, orange, -0.18, 0, 0);
    // Hydraulic ram cylinder
    crane.addCylinder(0.042, 0.042, 0.68, 10, 0, 1.1, -0.44, '#c2410c', 0.42, 0, 0);
    crane.addCylinder(0.02, 0.02, 0.42, 8, 0, 1.42, -0.28, '#e2e8f0', 0.42, 0, 0);
    // Hanging chain + hook at boom tip
    crane.addCylinder(0.012, 0.012, 0.38, 6, 0, 1.56, 0.66, '#94a3b8');
    crane.addBox(0.06, 0.08, 0.03, 0, 1.35, 0.66, '#cbd5e1');

    parts.push({
      geometry: crane.build(),
      material: mats.matteVC,
      castShadow: true,
      receiveShadow: true,
      highlightOnSelect: true,
    });
  } else if (kind === 'engine_stand') {
    // Yellow engine stand with mounted inline-4 engine block
    const stand = new MergedGeometryBuilder();
    const yellow = '#eab308';
    const dark = '#1e293b';
    // T-frame base + casters
    stand.addBox(0.76, 0.06, 0.07, 0, 0.09, -0.34, yellow);
    stand.addBox(0.07, 0.06, 0.84, 0, 0.09, 0.04, yellow);
    stand.addBox(0.62, 0.06, 0.07, 0, 0.09, 0.42, yellow);
    for (const [wx, wz] of [[-0.34, -0.34], [0.34, -0.34], [-0.28, 0.42], [0.28, 0.42]]) {
      stand.addCylinder(0.04, 0.04, 0.035, 8, wx, 0.04, wz, dark, 0, 0, Math.PI / 2);
    }
    // Upright post + mounting head
    stand.addBox(0.07, 0.78, 0.07, 0, 0.48, -0.3, yellow, 0.08, 0, 0);
    stand.addCylinder(0.045, 0.045, 0.2, 10, 0, 0.84, -0.22, dark, Math.PI / 2, 0, 0);
    // Mounted engine block (grey iron block + aluminum head + red valve cover + black oil pan + intake)
    stand.addBox(0.32, 0.32, 0.52, 0, 0.82, 0.12, '#64748b');
    stand.addBox(0.3, 0.14, 0.5, 0, 1.04, 0.12, '#cbd5e1');
    stand.addBox(0.24, 0.08, 0.46, 0, 1.13, 0.12, '#b91c1c');
    stand.addBox(0.28, 0.14, 0.46, 0, 0.6, 0.12, '#181a1f');
    stand.addCylinder(0.055, 0.055, 0.42, 8, 0.22, 0.96, 0.12, '#94a3b8', Math.PI / 2, 0, 0);

    parts.push({
      geometry: stand.build(),
      material: mats.matteVC,
      castShadow: true,
      receiveShadow: true,
      highlightOnSelect: true,
    });
  } else if (kind === 'workshop_heater') {
    // Workshop heater stove + galvanized chimney pipe rising to ceiling
    const heater = new MergedGeometryBuilder();
    // Main steel combustion drum/box
    heater.addBox(0.62, 0.95, 0.68, 0, 0.55, 0, '#374151');
    heater.addBox(0.66, 0.06, 0.72, 0, 0.08, 0, '#1f2937');
    heater.addBox(0.66, 0.06, 0.72, 0, 1.04, 0, '#1f2937');
    // Front door & glowing louver vent
    heater.addBox(0.36, 0.32, 0.03, 0, 0.42, 0.35, '#1e293b');
    heater.addBox(0.42, 0.22, 0.03, 0, 0.78, 0.35, '#ea580c');
    // Galvanized flue chimney pipe rising up
    heater.addCylinder(0.085, 0.085, 2.05, 12, 0, 2.06, -0.14, '#9ca3af');
    heater.addCylinder(0.105, 0.105, 0.06, 12, 0, 1.15, -0.14, '#6b7280');
    heater.addCylinder(0.105, 0.105, 0.06, 12, 0, 2.2, -0.14, '#6b7280');

    parts.push({
      geometry: heater.build(),
      material: mats.metalVC,
      castShadow: true,
      receiveShadow: true,
      highlightOnSelect: true,
    });
  } else if (kind === 'halina_tv_station') {
    // Cabinet + microwave + wall-mounted TV + 2 red fire extinguishers
    const tvTex = getTvScreenTexture();
    const body = new MergedGeometryBuilder();
    // Base wooden/metal cabinet
    body.addBox(0.95, 0.74, 0.48, -0.16, 0.37, 0, '#334155');
    body.addBox(0.98, 0.04, 0.52, -0.16, 0.76, 0, '#94a3b8');
    // Microwave oven on cabinet
    body.addBox(0.48, 0.28, 0.34, -0.18, 0.92, 0.02, '#e2e8f0');
    body.addBox(0.3, 0.19, 0.02, -0.24, 0.92, 0.195, '#111827');
    body.addBox(0.08, 0.19, 0.02, -0.02, 0.92, 0.195, '#94a3b8');
    // Flat-screen TV frame mounted above on OSB wall
    body.addBox(1.12, 0.66, 0.05, -0.16, 1.68, -0.2, '#0f172a');
    // 2 Red fire extinguishers standing to the right
    for (const fx of [0.46, 0.62]) {
      body.addCylinder(0.065, 0.065, 0.46, 10, fx, 0.23, 0.04, '#dc2626');
      body.addSphere(0.065, 10, 6, fx, 0.46, 0.04, '#dc2626');
      body.addCylinder(0.018, 0.018, 0.07, 6, fx, 0.54, 0.04, '#111827');
    }

    const screen = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addPlane(1.04, 0.58, -0.16, 1.68, -0.172)
      .build();

    parts.push(
      { geometry: body.build(), material: mats.matteVC, castShadow: true, receiveShadow: true, highlightOnSelect: true },
      {
        geometry: screen,
        material: new THREE.MeshStandardMaterial({
          map: tvTex,
          emissiveMap: tvTex,
          emissive: '#ffffff',
          emissiveIntensity: 0.55,
          roughness: 0.25,
        }),
      }
    );
  } else if (kind === 'wall_tv') {
    const [w, h, cy] = [effW, (effW * 9) / 16, 1.6];
    const tvTex = getTvScreenTexture();
    const body = new MergedGeometryBuilder();
    // Bracket on the wall behind a thin frame
    body.addBox(Math.min(0.5, w * 0.45), Math.min(0.3, h * 0.6), 0.04, 0, cy, -0.02, '#334155');
    body.addBox(w, h, 0.035, 0, cy, 0.017, '#0f172a');
    const screen = new MergedGeometryBuilder({ vertexColors: false, keepUv: true }).addPlane(w - 0.02, h - 0.02, 0, cy, 0.036).build();
    parts.push(
      { geometry: body.build(), material: mats.matteVC, castShadow: true, highlightOnSelect: true },
      {
        geometry: screen,
        material: new THREE.MeshStandardMaterial({ map: tvTex, emissiveMap: tvTex, emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.25 }),
      }
    );
  } else if (kind === 'wheel_wall_display') {
    // Row of 5 silver alloy wheels mounted horizontally on OSB wall + wooden shelf above with trophies & steering wheel
    const display = new MergedGeometryBuilder();
    // 5 alloy wheels at Y = 1.48
    for (let i = 0; i < 5; i++) {
      const wx = -1.04 + i * 0.52;
      display.addCylinder(0.21, 0.21, 0.16, 16, wx, 1.48, 0.09, '#d8dee6', Math.PI / 2, 0, 0);
      display.addCylinder(0.15, 0.15, 0.168, 14, wx, 1.48, 0.09, '#475569', Math.PI / 2, 0, 0);
      for (let s = 0; s < 5; s++) {
        const a = (s * Math.PI * 2) / 5;
        display.addBox(0.032, 0.16, 0.172, wx + Math.cos(a) * 0.07, 1.48 + Math.sin(a) * 0.07, 0.09, '#f1f5f9', 0, 0, a);
      }
    }
    // Wooden shelf above wheels (Y = 1.94)
    display.addBox(2.5, 0.04, 0.28, 0, 1.94, 0.14, '#a17648');
    for (const bx of [-1.05, 0, 1.05]) {
      display.addBox(0.035, 0.18, 0.24, bx, 1.84, 0.13, '#334155');
    }
    // 3 golden trophies on shelf
    for (const [tx, th] of [[-0.82, 0.28], [-0.42, 0.34], [-0.04, 0.24]]) {
      display.addBox(0.09, 0.06, 0.09, tx, 1.99, 0.14, '#1e293b');
      display.addCylinder(0.065, 0.03, th, 10, tx, 2.02 + th / 2, 0.14, '#eab308');
    }
    // Racing steering wheel displayed on shelf
    display.addCylinder(0.16, 0.16, 0.035, 16, 0.72, 2.12, 0.14, '#181a1f', Math.PI / 2, 0, 0);
    display.addBox(0.28, 0.035, 0.04, 0.72, 2.12, 0.14, '#cbd5e1');
    display.addBox(0.035, 0.14, 0.04, 0.72, 2.05, 0.14, '#cbd5e1');

    parts.push({
      geometry: display.build(),
      material: mats.metalVC,
      castShadow: true,
      receiveShadow: true,
      highlightOnSelect: true,
    });
  } else if (kind === 'halina_banner') {
    // Vertical JDM automotive flag/banner (custom garage flag OR Option / Ebisu / Japfest / HKS)
    const bannerMap: Record<string, BannerId> = {
      '#ef4444': 'option',
      '#2563eb': 'ebisu',
      '#f59e0b': 'japfest',
      '#a855f7': 'hks',
    };
    const bannerId: BannerId = explicitBannerId ?? bannerMap[accentHex.toLowerCase()] ?? 'option';
    const bannerTex = customFlag ? createCustomFlagTexture(customFlag) : createPitboxBannerTexture(bannerId);

    const rod = new MergedGeometryBuilder();
    rod.addCylinder(0.015, 0.015, 0.92, 8, 0, 2.52, 0.015, '#334155', 0, 0, Math.PI / 2);

    const fabric = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addPlane(0.84, 1.48, 0, 1.76, 0.02)
      .build();

    parts.push(
      { geometry: rod.build(), material: mats.matteVC },
      {
        geometry: fabric,
        material: new THREE.MeshStandardMaterial({
          map: bannerTex,
          roughness: 0.88,
          metalness: 0.04,
          side: THREE.DoubleSide,
        }),
        highlightOnSelect: true,
      }
    );
  } else {
    // Compressor (respects custom color, e.g. green '#1e7e34' in Halina!)
    const tankColor = color || '#1d5fa7';
    const metalTex = getBrushedMetalTextures(2, 2);
    const tank = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addCylinder(0.21, 0.21, 0.94, 16, 0, 0.36, 0, undefined, 0, 0, Math.PI / 2)
      .build();

    const body = new MergedGeometryBuilder();
    body.addSphere(0.21, 12, 8, -0.47, 0.36, 0, tankColor);
    body.addSphere(0.21, 12, 8, 0.47, 0.36, 0, tankColor);
    body.addCylinder(0.13, 0.13, 0.32, 12, -0.18, 0.7, 0, '#1e293b', 0, 0, Math.PI / 2);
    body.addBox(0.24, 0.32, 0.24, 0.2, 0.74, 0, '#475569');
    body.addBox(0.52, 0.26, 0.05, 0.02, 0.72, 0.15, '#eab308');
    for (const wx of [-0.36, 0.36]) {
      for (const wz of [-0.22, 0.22]) {
        body.addCylinder(0.11, 0.11, 0.05, 10, wx, 0.11, wz, '#181a1f', Math.PI / 2, 0, 0);
      }
    }

    parts.push(
      {
        geometry: tank,
        material: new THREE.MeshStandardMaterial({
          map: metalTex.map,
          normalMap: metalTex.normalMap,
          normalScale: NORMAL_SCALES.metal,
          roughnessMap: metalTex.roughnessMap,
          color: tankColor,
          metalness: 0.44,
          roughness: 0.62,
        }),
        castShadow: true,
        receiveShadow: true,
        highlightOnSelect: true,
      },
      { geometry: body.build(), material: mats.matteVC, castShadow: true }
    );
  }

  furnitureBundleCache.set(cacheKey, parts);
  return parts;
}

export const FurnitureModel: React.FC<FurnitureModelProps> = React.memo(({
  kind,
  selected,
  color,
  customWidth,
  customHeight,
  shelfLevels,
  rack,
  customFlag,
  bannerId,
}) => {
  const bundle = useMemo(
    () => getFurnitureBundle(kind, customWidth, customHeight, shelfLevels, color, rack, customFlag, bannerId),
    [kind, customWidth, customHeight, shelfLevels, color, rack, customFlag, bannerId]
  );
  const shared = useMemo(() => getSharedFurnitureMaterials(), []);
  const ledColor = color || CATALOG.corner_led_lamp.defaultColor;

  // Only allocate a temporary highlighted clone of materials for the single currently-selected object
  const selectedMaterials = useMemo(() => {
    if (!selected) return null;
    return bundle.map((part, i) => {
      if (kind === 'rubber_mat' && i === 1) {
        return shared.rubberTrimSelected;
      }
      if (!part.highlightOnSelect) return part.material;
      const cloned = (part.material as THREE.MeshStandardMaterial).clone();
      cloned.emissive.set('#1d4ed8');
      cloned.emissiveIntensity = kind === 'rubber_mat' ? 0.28 : 0.2;
      return cloned;
    });
  }, [bundle, selected, kind, shared]);

  React.useEffect(() => {
    return () => {
      if (!selectedMaterials) return;
      selectedMaterials.forEach((m, i) => {
        if (m !== bundle[i].material && m !== shared.rubberTrimSelected) {
          m.dispose();
        }
      });
    };
  }, [selectedMaterials, bundle, shared]);

  return (
    <group>
      {bundle.map((part, idx) => (
        <mesh
          key={idx}
          geometry={part.geometry}
          material={selectedMaterials ? selectedMaterials[idx] : part.material}
          castShadow={part.castShadow}
          receiveShadow={part.receiveShadow}
        />
      ))}
      {/* Glowing RGB diffuser bar + cozy point light for Corner LED Lamp */}
      {kind === 'corner_led_lamp' && (
        <group position={[-0.132, 0.78, -0.132]} rotation={[0, Math.PI / 4, 0]}>
          <mesh>
            <boxGeometry args={[0.028, 1.46, 0.018]} />
            <meshStandardMaterial
              color={ledColor}
              emissive={ledColor}
              emissiveIntensity={2.8}
              toneMapped={false}
            />
          </mesh>
          <pointLight
            position={[0, 0.15, 0.25]}
            color={ledColor}
            intensity={3.4}
            distance={6.5}
            decay={2}
          />
        </group>
      )}
    </group>
  );
});

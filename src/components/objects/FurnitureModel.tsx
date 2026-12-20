import React, { useMemo } from 'react';
import * as THREE from 'three';
import { CATALOG, ObjectKind } from '../../types';
import { MergedGeometryBuilder } from '../../utils/meshMerge';
import {
  getBrushedMetalTextures,
  getFabricTextures,
  getPegboardTextures,
  getSharedOsbTextures,
  getSharedRubberMatTextures,
  getTvScreenTexture,
  getWoodGrainTextures,
} from '../../utils/textures';

interface FurnitureModelProps {
  kind: ObjectKind;
  selected: boolean;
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

const furnitureBundleCache = new Map<ObjectKind, MergedPartSpec[]>();

/**
 * Builds & caches merged BufferGeometries + shared Materials ONCE per furniture ObjectKind.
 * Collapses ~750 furniture draw calls across the hall down to ~75 with 1:1 visual fidelity!
 */
function getFurnitureBundle(kind: ObjectKind): MergedPartSpec[] {
  const existing = furnitureBundleCache.get(kind);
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

    const fabric = new MergedGeometryBuilder({ vertexColors: true, keepUv: true });
    fabric.addBox(0.9, 0.44, L, -W / 2 + 0.45, 0.22, 0, '#94a3b8');
    fabric.addBox(0.24, 0.44, L, -W / 2 + 0.12, 0.62, 0, '#73839a');
    fabric.addBox(W - 0.9, 0.44, 0.9, 0.45, 0.22, -L / 2 + 0.45, '#94a3b8');
    fabric.addBox(W - 0.9, 0.44, 0.24, 0.45, 0.62, -L / 2 + 0.12, '#73839a');
    fabric.addBox(0.88, 0.24, 0.2, -W / 2 + 0.45, 0.48, L / 2 - 0.1, '#73839a');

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
    const W = spec.width;
    const D = spec.length;
    const tableH = 0.9;
    const pegZ = -D / 2 + 0.035;
    const woodTex = getWoodGrainTextures(2, 1);
    const pegboardTex = getPegboardTextures(4, 2);
    const metalTex = getBrushedMetalTextures(2, 2);

    const top = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(W, 0.06, D, 0, tableH - 0.03, 0)
      .build();
    const peg = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(W - 0.06, 0.88, 0.028, 0, 1.46, pegZ)
      .build();
    const pedestal = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addBox(W * 0.34, 0.72, D - 0.1, W * 0.31, 0.46, 0)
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
    body.addBox(W * 0.64, 0.03, D - 0.12, -W * 0.16, 0.22, 0, '#4b5563');
    body.addBox(0.18, 0.14, 0.22, -W / 2 + 0.22, tableH + 0.07, D / 2 - 0.12, '#1d4ed8');
    body.addBox(0.045, 1.06, 0.045, -W / 2 + 0.04, 1.42, pegZ, '#334155');
    body.addBox(0.045, 1.06, 0.045, W / 2 - 0.04, 1.42, pegZ, '#334155');
    body.addBox(W - 0.08, 0.025, 0.16, 0, 1.88, pegZ + 0.08, '#475569');
    [-0.72, -0.44, -0.16, 0.16, 0.44, 0.72].forEach((bx, i) => {
      body.addBox(0.2, 0.13, 0.14, bx, 1.78, pegZ + 0.08, i % 2 === 0 ? '#dc2626' : '#2563eb');
    });
    for (let si = 0; si < 4; si++) {
      body.addCylinder(0.016, 0.016, 0.09, 6, -0.12 + si * 0.08, 1.4, pegZ + 0.024, si % 2 === 0 ? '#ef4444' : '#eab308');
    }
    body.addBox(0.024, 0.28, 0.018, 0.48, 1.3, pegZ + 0.024, '#b07d4f');
    body.addBox(0.11, 0.04, 0.032, 0.48, 1.44, pegZ + 0.024, '#334155');
    body.addBox(0.045, 0.2, 0.016, 0.72, 1.32, pegZ + 0.024, '#f97316');

    const chrome = new MergedGeometryBuilder();
    for (const dy of [0.25, 0.46, 0.67]) {
      chrome.addBox(0.42, 0.025, 0.03, W * 0.31, dy, D / 2 - 0.04, '#e2e8f0');
    }
    for (let wi = 0; wi < 6; wi++) {
      chrome.addBox(0.022, 0.28 - wi * 0.026, 0.012, -0.78 + wi * 0.075, 1.32 + wi * 0.014, pegZ + 0.024, '#cbd5e1');
    }
    for (let si = 0; si < 4; si++) {
      chrome.addCylinder(0.005, 0.005, 0.16, 6, -0.12 + si * 0.08, 1.27, pegZ + 0.024, '#cbd5e1');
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
  } else if (kind === 'tire_rack' || kind === 'tire_rack_tv' || kind === 'parts_rack_bay') {
    const W = spec.width;
    const D = spec.length;
    const H = spec.height;
    const isPartsBay = kind === 'parts_rack_bay';
    const hasTvWall = kind === 'tire_rack_tv';
    const shelfYs = [0.16, 0.78, 1.42, 2.04];
    const tireOffsets = isPartsBay
      ? [-0.52, -0.26, 0, 0.26, 0.52]
      : [-0.72, -0.44, -0.16, 0.16, 0.44, 0.72];
    const binOffsets = isPartsBay ? [-0.46, 0, 0.46] : [-0.62, 0, 0.62];
    const binW = isPartsBay ? 0.38 : 0.5;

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
      rack.addBox(W - 0.02, 0.045, D - 0.02, 0, sy, 0, idx === 1 || idx === 2 ? '#ea580c' : '#64748b');
    });
    for (const sy of isPartsBay ? [1.42] : [0.78, 1.42]) {
      for (const tx of tireOffsets) {
        rack.addCylinder(0.26, 0.26, 0.2, 10, tx, sy + 0.28, 0, '#181a1f', 0, 0, Math.PI / 2);
      }
    }
    if (isPartsBay) {
      binOffsets.forEach((bx, i) => {
        rack.addBox(binW, 0.34, 0.46, bx, 0.99, 0, i === 1 ? '#1d4ed8' : '#334155');
      });
    }
    for (const bx of binOffsets) {
      rack.addBox(binW, 0.34, 0.46, bx, 0.37, 0, '#475569');
    }

    if (hasTvWall) {
      const tz = D / 2 + 0.02;
      rack.addBox(W + 0.02, H, 0.036, 0, H / 2, tz, '#1f2937');
      rack.addBox(0.6, 0.3, 0.04, 0, 1.32, tz + 0.045, '#111827');
      rack.addBox(1.46, 0.84, 0.042, 0, 1.32, tz + 0.085, '#0f172a');
      rack.addBox(1.2, 0.035, 0.22, 0, 0.76, tz + 0.14, '#334155');
      rack.addBox(0.88, 0.06, 0.09, 0, 0.81, tz + 0.12, '#111827');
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
      for (const sx of [-0.86, -0.74, -0.62, -0.5, -0.38, -0.26, -0.14, -0.02, 0.1, 0.22, 0.34, 0.46, 0.58, 0.7, 0.82]) {
        slats.addBox(0.045, H - 0.04, 0.018, sx, H / 2, tz + 0.024);
      }
      const screen = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
        .addPlane(1.4, 0.78, 0, 1.32, tz + 0.109)
        .build();
      const led = new MergedGeometryBuilder({ vertexColors: false, keepUv: false })
        .addSphere(0.009, 6, 6, 0.66, 0.915, tz + 0.108)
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
  } else {
    // Compressor
    const metalTex = getBrushedMetalTextures(2, 2);
    const tank = new MergedGeometryBuilder({ vertexColors: false, keepUv: true })
      .addCylinder(0.21, 0.21, 0.94, 16, 0, 0.36, 0, undefined, 0, 0, Math.PI / 2)
      .build();

    const body = new MergedGeometryBuilder();
    body.addSphere(0.21, 12, 8, -0.47, 0.36, 0, '#1d5fa7');
    body.addSphere(0.21, 12, 8, 0.47, 0.36, 0, '#1d5fa7');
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
          color: '#1d5fa7',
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

  furnitureBundleCache.set(kind, parts);
  return parts;
}

export const FurnitureModel: React.FC<FurnitureModelProps> = React.memo(({ kind, selected }) => {
  const bundle = useMemo(() => getFurnitureBundle(kind), [kind]);
  const shared = useMemo(() => getSharedFurnitureMaterials(), []);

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
    </group>
  );
});

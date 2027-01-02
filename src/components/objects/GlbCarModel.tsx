import { assetUrl } from '../../utils/assetUrl';
import { capTextures } from '../../utils/modelTextures';
import { packTable } from '../../data/packCar';
import { MOD_CARS } from '../../data/modCars';
import { STREET_CARS } from '../../data/streetCars';
import React, { Component, ReactNode, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { CATALOG, ObjectKind } from '../../types';
import { batchMaterials, isPlainPart, markBatch, mergePlainParts, PlainPart } from '../../utils/carBatch';
import { drawSimplerFromAfar } from '../../utils/meshLod';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import { ADDED_PIPE_RADIUS, exhaustTips } from '../../utils/exhaustTips';
import { IBL_HOLDER } from '../../utils/lighting';
import { SPRUNG_BODY_NAME } from '../../utils/sprungBody';
import { buildDamageSplit, DamageSplit, DamageSplitSource, isLidSkin, TailgateLimits } from '../../utils/carDamageParts';
import { LidShape } from '../../engineBay/lid';
import { enginePlace, isRearEngine } from '../../engineBay/places';
import { CarDamageRig } from './carDamageRig';
import { BodyScan } from '../../utils/bodyScan';
import { BodyKitRig, getBodyKitMaterial } from './bodyKitRig';
import { CALIPER_RE, CarStyleRig, carStyleMaterials } from './carStyleRig';
import { applyCarPaint } from './carPaint';
import type { CarTuning } from '../../utils/carTuning';
import type { PaintLook } from '../../utils/paintFinish';
import { applyTuningPose } from '../../utils/carTuningPose';
import { getRimMaterial } from '../../utils/rimDesignGeometry';
import { releaseRims } from '../../utils/rimRig';
import { releaseTireStretch } from '../../utils/tireStretch';
import { releaseTread } from '../../utils/tireTread';
import { ROOFS, SOFT_TOP_DONOR } from '../../roof/roof';
import { borrowRoof, takeRoof, type RoofPart } from '../../roof/roofParts';
import { RoofRig } from '../../roof/RoofRig';
import { addPopupGeometry, PopupConfig, PopupLights, PopupTemplate } from './popupLights';
import {
  FIXED_WHEEL_PART_RE,
  WheelPart,
  WheelZone,
  addMeshToWheelRig,
  createWheelRig,
  findWheelZones,
  isTireName,
  splitGeometryByWheel,
  WheelRig,
} from '../../utils/wheelRig';

export interface GlbCarConfig {
  url: string;
  /** Additional Y rotation (radians) so the car's front faces +Z */
  yawOffset: number;
  /** Substrings (lowercase) identifying the body-paint material to tint */
  paintKeywords: string[];
  /** Optional mesh-name substrings to recolor with a fresh paint material (for single-atlas GLBs like Trabant) */
  paintMeshKeywords?: string[];
  /** Mesh-name substrings of windows painted on an opaque atlas: made see-through like real glass */
  glassMeshKeywords?: string[];
  /** Keep proportional width when raw model includes side mirrors */
  keepMirrorWidth?: boolean;
  /** Scale all 3 axes uniformly by targetLength / rawLength (useful for cars with roof racks) */
  uniformScale?: boolean;
  /** Upright tailgate: the default cut would take the rear corners and a piece of the roof too */
  tailgate?: TailgateLimits;
  /** Pop-up headlights: raised with the lights or by the driver */
  popup?: PopupConfig;
  /** Upper edge of the front doors as a share of the car's height, when the default cuts below the window */
  doorTop?: number;
  /** Exact lowercase name of the tyre material, for models whose names don't say which one it is */
  tireMaterial?: string;
  /**
   * Measure the model by its vertices. Needed when a mesh is rotated: its transformed bounding box
   * comes out too big, so the car would be squashed and float above the floor.
   */
  preciseBounds?: boolean;
}

export const GLB_CAR_CONFIGS: Partial<Record<ObjectKind, GlbCarConfig>> = {
  mazda_mx5_nb: {
    url: '/models/1998_mazda_mx_5_nb.glb',
    yawOffset: Math.PI,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
  },
  // Alina's car. The kind has no owner in its name because old saves and links point to it
  mazda_mx5_na: {
    url: '/models/miata_na_DW7LL88_lights_closed.glb',
    yawOffset: 0,
    paintKeywords: ['paint_glossblack'],
    // Authored in metres. Fitting the height would squash the car: its aerial reaches 1.55 m
    uniformScale: true,
    popup: { mesh: 'popup_', hinge: 'popup_l', angle: 0.838, closed: true },
    tireMaterial: 'tyre_rubber',
    preciseBounds: true,
  },
  // Made by scripts/assetto from the "Mazda Miata NA" v1.1 mod (corrections in scripts/assetto/cars)
  mazda_mx5_na_stock: {
    url: '/models/mazda_mx5_na_stock.glb',
    yawOffset: 0,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
    popup: { mesh: 'popup_', hinge: { y: 0.697, z: 1.486 }, angle: 0.96, closed: true },
  },
  bmw_e46_compact: {
    url: '/models/bmw_318ti_e46_compact.glb',
    yawOffset: -Math.PI / 2,
    paintKeywords: ['body_color'],
    keepMirrorWidth: true,
  },
  bmw_e46_coupe: {
    url: '/models/bmw_318ti_e46_compact.glb',
    yawOffset: -Math.PI / 2,
    paintKeywords: ['body_color'],
    keepMirrorWidth: true,
  },
  subaru_forester_mk2: {
    url: '/models/subaru_forester_ii.glb',
    yawOffset: 0,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
  },
  nissan_cube: {
    url: '/models/2010_nissan_cube.glb',
    yawOffset: 0,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
  },
  bmw_f11_laweta: {
    url: '/models/bmw_f11_bogdan.glb',
    yawOffset: 0,
    paintKeywords: ['bmw_carpaint'],
    keepMirrorWidth: true,
  },
  trabant: {
    url: '/models/trans_trabant.glb',
    yawOffset: 0,
    paintKeywords: [],
    paintMeshKeywords: ['karoserie', 'strecha'],
    glassMeshKeywords: ['okna'],
    uniformScale: true,
  },
  mini_cooper_2000: {
    url: '/models/mini_cooper_2005.glb',
    yawOffset: Math.PI / 2,
    paintKeywords: [
      'interstate_blue',
      'carrosserie1',
      'remap_mini',
      'matte__ffdd1',
      'bright_white',
    ],
    uniformScale: true,
  },
  // Own model, generated by scripts/build-range-rover-p38.mjs
  range_rover_p38: {
    url: '/models/range_rover_p38.glb',
    yawOffset: 0,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
    tailgate: { u: 0.675, w: -0.76 },
  },
  // Own models, generated by scripts/build-karts.mjs. Not preloaded: fetched when one is put in the scene
  gokart_rental: { url: '/models/gokart_rental.glb', yawOffset: 0, paintKeywords: ['carpaint'] },
  gokart_racing: { url: '/models/gokart_racing.glb', yawOffset: 0, paintKeywords: ['carpaint'] },
  // Own model, generated by scripts/build-rx7-fc.mjs
  mazda_rx7_fc: {
    url: '/models/mazda_rx7_fc.glb',
    yawOffset: 0,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
    popup: { mesh: 'popup_', hinge: { y: 0.69, z: 1.78 }, angle: 0.8 },
    doorTop: 0.7,
  },
  // Own model, generated by scripts/build-300zx.mjs
  nissan_300zx: {
    url: '/models/nissan_300zx.glb',
    yawOffset: 0,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
    doorTop: 0.7,
  },
  // Own model, generated by scripts/build-929-hb.mjs
  mazda_929_hb: {
    url: '/models/mazda_929_hb.glb',
    yawOffset: 0,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
    popup: { mesh: 'popup_', hinge: { y: 0.782, z: 1.955 }, angle: 0.8 },
    doorTop: 0.7,
  },
  // Made by scripts/assetto from the "Lexus IS 200 TTE" mod (corrections in scripts/assetto/cars, authors in README)
  lexus_is200: {
    url: '/models/lexus_is200.glb',
    yawOffset: 0,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
    doorTop: 0.7,
  },
  // Made by scripts/assetto from a mod by Siim Annuk, Modek and Arch (see README)
  honda_nsx: {
    url: '/models/honda_nsx.glb',
    yawOffset: 0,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
    popup: { mesh: 'popup_', hinge: { y: 0.687, z: 1.594 }, angle: 0.364, closed: true },
    doorTop: 0.7,
  },
  // Made by scripts/assetto/pack-cars.mjs, mod-cars.mjs and scripts/build-civic-67.mjs. Fetched when put in the scene, but for the Civic in the hall
  ...packTable(({ popup }, kind): GlbCarConfig => ({ popup, url: `/models/${kind in STREET_CARS ? 'street' : kind in MOD_CARS ? 'mods' : 'pack'}/${kind}.glb`, yawOffset: 0, paintKeywords: ['carpaint'], keepMirrorWidth: true, doorTop: 0.7 })),
};

const DRACO_DECODER_PATH = '/draco/';

/** GLB from public/, by its path from the site root. All of them go through here: the decoder's path is shared */
export const useModel = (url: string) => useGLTF(assetUrl(url.slice(1)), DRACO_DECODER_PATH, undefined, capTextures);
export const preloadModel = (url: string): void => useGLTF.preload(assetUrl(url.slice(1)), DRACO_DECODER_PATH, undefined, capTextures);

// Only the cars of the starting hall (data/initialLayout.ts). The others are fetched when they are put in the scene
([
  'mazda_mx5_nb', 'mazda_mx5_na', 'bmw_e46_compact', 'subaru_forester_mk2', 'nissan_cube', 'trabant',
  'honda_civic_67', 'bmw_f11_laweta', 'range_rover_p38', 'lexus_is200',
] as const).forEach((kind) => preloadModel(GLB_CAR_CONFIGS[kind]!.url));

/** Placement of a template part: body (wheelIndex -1) or one of the 4 wheels (see utils/wheelRig) */
interface WheelPlacement {
  /** Unsprung (wheel / tyre / brake) geometry that stays on the road */
  wheel: boolean;
  /** -1 = body, 0..3 = wheel; wheel geometry is centred on its hub */
  wheelIndex: number;
  wheelPart: WheelPart;
}

interface PaintPartTemplate extends WheelPlacement {
  geometry: THREE.BufferGeometry;
  normalMap: THREE.Texture | null;
  bumpMap: THREE.Texture | null;
  aoMap: THREE.Texture | null;
}

interface StaticPartTemplate extends WheelPlacement {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

/** Name of the materials of a tailpipe made here, for cars whose model has none */
const ADDED_PIPE = 'added_tailpipe';

function buildAddedPipes(kind: ObjectKind): StaticPartTemplate[] {
  const r = ADDED_PIPE_RADIUS[kind];
  if (!r) return [];
  // Radius, distance from the end: steel skin with a rolled rim, then the dark inside
  const skin = [[r * 0.94, 0.28], [r, 0.27], [r, 0.004], [r * 0.95, 0], [r * 0.86, 0.004], [r * 0.86, 0.03]];
  const bore = [[r * 0.86, 0.03], [r * 0.84, 0.1], [0, 0.1]];
  const part = (profile: number[][], material: THREE.MeshStandardMaterial): StaticPartTemplate => {
    material.name = ADDED_PIPE;
    const geoms = exhaustTips(kind).map(([x, y, z, yaw = 0]) =>
      new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), 20)
        .rotateX(Math.PI / 2)
        .rotateY(-yaw)
        .translate(x, y, z)
    );
    return { geometry: safeMergeGeometries(geoms)[0], material, wheel: false, wheelIndex: -1, wheelPart: 'rim' };
  };
  return [
    part(skin, new THREE.MeshStandardMaterial({ color: '#b4b8bd', metalness: 0.45, roughness: 0.35, side: THREE.DoubleSide, envMapIntensity: 0.6 })),
    part(bore, new THREE.MeshStandardMaterial({ color: '#0a0a0b', roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0 })),
  ];
}

interface CarModelTemplate {
  paintParts: PaintPartTemplate[];
  staticParts: StaticPartTemplate[];
  /** The plain ones among the body's `staticParts`, merged for drawing */
  bodyBatch: { whole: PlainPart[]; parts: Set<StaticPartTemplate> };
  shadowProxyGeometry: THREE.BufferGeometry;
  /** 4 road wheels, or [] when the model's wheels can't be split (then nothing rolls) */
  wheelZones: WheelZone[];
  tailgate?: TailgateLimits;
  popup?: PopupTemplate;
  doorTop?: number;
  /** Pieces of the folding roof, taken out of the parts above */
  roof: RoofPart[];
}

// Shared invisible depth-only material for 24-triangle car shadow proxies (3,875x fewer shadow triangles!)
const SHARED_SHADOW_PROXY_MAT = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthWrite: false,
});

const templateCache = new Map<string, CarModelTemplate>();

/** Build a lightweight 24-triangle 2-box car silhouette geometry for ultra-fast shadow map rendering */
function buildCarShadowProxy(width: number, length: number, height: number): THREE.BufferGeometry {
  const lowerH = height * 0.44;
  const lower = new THREE.BoxGeometry(width * 0.92, lowerH, length * 0.94);
  lower.translate(0, 0.14 + lowerH * 0.5, 0);

  const cabinH = height * 0.44;
  const cabin = new THREE.BoxGeometry(width * 0.78, cabinH, length * 0.54);
  cabin.translate(0, 0.14 + lowerH + cabinH * 0.46, -length * 0.05);

  const merged = mergeGeometries([lower, cabin], false);
  lower.dispose();
  cabin.dispose();
  if (merged) {
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return merged;
  }
  const fallback = new THREE.BoxGeometry(width * 0.9, height * 0.8, length * 0.92);
  fallback.translate(0, height * 0.45, 0);
  return fallback;
}

/**
 * Safely merge a list of geometries that share the same material.
 * Harmonizes vertex attributes (position, normal, uv) and index presence so mergeGeometries never fails.
 */
function safeMergeGeometries(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  if (geoms.length === 0) return [];
  if (geoms.length === 1) {
    geoms[0].computeBoundingBox();
    geoms[0].computeBoundingSphere();
    return geoms;
  }

  // Determine common minimal attributes present across all geometries in this bucket
  const allHaveUv = geoms.every((g) => Boolean(g.getAttribute('uv')));
  const allHaveNormal = geoms.every((g) => Boolean(g.getAttribute('normal')));
  const allIndexed = geoms.every((g) => g.index !== null);
  const noneIndexed = geoms.every((g) => g.index === null);
  const mustConvertNonIndexed = !allIndexed && !noneIndexed;

  const prepared: THREE.BufferGeometry[] = [];
  for (const raw of geoms) {
    const g = mustConvertNonIndexed && raw.index !== null ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal') && allHaveNormal) {
      g.computeVertexNormals();
    }
    // Keep only position + (normal if all have it) + (uv if all have it) to guarantee attribute match
    for (const attrName of Object.keys(g.attributes)) {
      if (attrName === 'position') continue;
      if (attrName === 'normal' && allHaveNormal) continue;
      if (attrName === 'uv' && allHaveUv) continue;
      g.deleteAttribute(attrName);
    }
    // Clear groups and morphAttributes so mergeGeometries treats each cleanly
    g.clearGroups();
    g.morphAttributes = {};
    prepared.push(g);
  }

  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  if (merged) {
    for (const g of geoms) g.dispose();
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    return [merged];
  }

  // Fallback: return unmerged originals
  for (const g of geoms) {
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  return geoms;
}

/** Build a stable deduplication key for static (non-paint) materials so identical sub-materials merge */
function getStaticMaterialKey(mat: THREE.MeshStandardMaterial, isGlass: boolean): string {
  const c = mat.color ? mat.color.getHexString() : 'ffffff';
  const e = mat.emissive ? mat.emissive.getHexString() : '000000';
  const ei = (mat.emissiveIntensity ?? 1).toFixed(2);
  const r = (mat.roughness ?? 0.5).toFixed(2);
  const m = (mat.metalness ?? 0).toFixed(2);
  const op = isGlass ? mat.opacity.toFixed(2) : '1.00';
  const mapId = mat.map?.uuid ?? '';
  const nId = mat.normalMap?.uuid ?? '';
  const mrId = mat.roughnessMap?.uuid ?? '';
  const mmId = mat.metalnessMap?.uuid ?? '';
  const emId = mat.emissiveMap?.uuid ?? '';
  const aoId = mat.aoMap?.uuid ?? '';
  const side = mat.side;
  return `${isGlass ? 'G' : 'S'}|${c}|${e}|${ei}|${r}|${m}|${op}|${side}|${mapId}|${nId}|${mrId}|${mmId}|${emId}|${aoId}`;
}

/**
 * Builds & caches a single normalized, material-deduplicated, geometry-merged template per car kind.
 * All instances of the same car model share 100% of geometries and static materials!
 */
function getOrBuildCarTemplate(
  kind: ObjectKind,
  config: GlbCarConfig,
  scene: THREE.Object3D
): CarModelTemplate {
  const cacheKey = `${kind}::${config.url}`;
  const cached = templateCache.get(cacheKey);
  if (cached) return cached;

  const spec = CATALOG[kind];

  // Clone raw scene purely for transform normalization (we dispose temporary transforms after baking)
  const tempClone = scene.clone(true);
  const yawGroup = new THREE.Group();
  yawGroup.rotation.y = config.yawOffset;
  yawGroup.add(tempClone);
  yawGroup.updateMatrixWorld(true);

  let box = new THREE.Box3().setFromObject(yawGroup, config.preciseBounds);
  const size = new THREE.Vector3();
  box.getSize(size);

  if (size.x > size.z * 1.15) {
    yawGroup.rotation.y += Math.PI / 2;
    yawGroup.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(yawGroup, config.preciseBounds);
    box.getSize(size);
  }

  const scaleZ = size.z > 0.001 ? spec.length / size.z : 1;
  if (config.uniformScale) {
    yawGroup.scale.set(scaleZ, scaleZ, scaleZ);
  } else {
    const scaleY = size.y > 0.001 ? spec.height / size.y : scaleZ;
    const scaledWidthIfUniform = size.x * scaleZ;
    const scaleX =
      config.keepMirrorWidth &&
      scaledWidthIfUniform >= spec.width * 0.92 &&
      scaledWidthIfUniform <= spec.width * 1.24
        ? scaleZ
        : size.x > 0.001
          ? spec.width / size.x
          : scaleZ;
    yawGroup.scale.set(scaleX, scaleY, scaleZ);
  }
  yawGroup.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(yawGroup, config.preciseBounds);
  const finalCenter = new THREE.Vector3();
  finalBox.getCenter(finalCenter);

  const root = new THREE.Group();
  yawGroup.position.set(-finalCenter.x, -finalBox.min.y, -finalCenter.z);
  root.add(yawGroup);
  root.updateMatrixWorld(true);

  const wheelZones = findWheelZones(root, config.tireMaterial);

  // Pop-up headlights: hinge line in normalized car-template space
  let popup: PopupTemplate | undefined;
  const popupConfig = config.popup;
  if (popupConfig) {
    const { hinge, angle } = popupConfig;
    if (typeof hinge !== 'string') popup = { ...hinge, angle, parts: [] };
    else {
      root.traverse((child) => {
        if (popup || (child.name || '').toLowerCase() !== hinge) return;
        const { y, z } = child.getWorldPosition(new THREE.Vector3());
        popup = { y, z, angle, parts: [] };
      });
    }
  }

  // Buckets for merging geometries by shared material (body and wheels kept apart)
  const paintBuckets = new Map<
    string,
    WheelPlacement & {
      geoms: THREE.BufferGeometry[];
      normalMap: THREE.Texture | null;
      bumpMap: THREE.Texture | null;
      aoMap: THREE.Texture | null;
    }
  >();
  const staticBuckets = new Map<
    string,
    WheelPlacement & {
      geoms: THREE.BufferGeometry[];
      material: THREE.Material;
    }
  >();

  const addBakedGeometry = (
    geom: THREE.BufferGeometry,
    matrixWorld: THREE.Matrix4,
    mat: THREE.Material,
    meshName: string
  ) => {
    const baked = geom.clone();
    baked.applyMatrix4(matrixWorld);
    // Ensure normals survive negative determinant mirror transforms if any
    if (matrixWorld.determinant() < 0) {
      baked.computeVertexNormals();
    }

    // Separate hinged pop-up headlights from static body so they can move
    if (popup && popupConfig && meshName.startsWith(popupConfig.mesh)) {
      const matName = (mat.name || '').toLowerCase();
      const isMatPaint = config.paintKeywords.some((kw) => matName.includes(kw));
      if (isMatPaint) {
        addPopupGeometry(popup, popupConfig, baked, null);
      } else {
        const origStd = mat as THREE.MeshStandardMaterial;
        const isLens = matName.includes('lens');
        const isBulb = matName.includes('bulb');
        const pMat = new THREE.MeshStandardMaterial({
          color: origStd.color ? origStd.color.clone() : new THREE.Color('#ffffff'),
          emissive: isBulb ? new THREE.Color('#fff5d6') : origStd.emissive ? origStd.emissive.clone() : new THREE.Color('#000000'),
          emissiveIntensity: isBulb ? 1.4 : (origStd.emissiveIntensity ?? 0),
          roughness: isLens ? 0.1 : Math.max(0.25, origStd.roughness ?? 0.5),
          metalness: isLens ? 0.2 : Math.min(0.85, origStd.metalness ?? 0.2),
          map: origStd.map ?? null,
          transparent: isLens,
          opacity: isLens ? 0.32 : 1,
          depthWrite: !isLens,
          side: origStd.side,
        });
        pMat.name = mat.name;
        addPopupGeometry(popup, popupConfig, baked, pMat);
      }
      return;
    }

    if (wheelZones.length === 0) {
      routeBakedGeometry(baked, mat, meshName, -1, 'rim');
      return;
    }
    const matName = (mat.name || '').toLowerCase();
    // Recognized tyre geometry goes to its wheel whatever its shape (spares stay with the body)
    const isTire = isTireName(meshName, matName, config.tireMaterial);
    const wheelPart: WheelPart = isTire
      ? 'tire'
      : FIXED_WHEEL_PART_RE.test(meshName) || FIXED_WHEEL_PART_RE.test(matName)
        ? 'fixed'
        : 'rim';
    for (const part of splitGeometryByWheel(baked, wheelZones, wheelPart)) {
      routeBakedGeometry(part.geometry, mat, meshName, part.wheelIndex, wheelPart);
    }
  };

  const routeBakedGeometry = (
    baked: THREE.BufferGeometry,
    mat: THREE.Material,
    meshName: string,
    wheelIndex: number,
    wheelPart: WheelPart
  ) => {
    const placement: WheelPlacement = {
      wheel: wheelIndex >= 0,
      wheelIndex,
      wheelPart: wheelIndex >= 0 ? wheelPart : 'rim',
    };
    const wKey = `${wheelIndex}${placement.wheelPart[0]}`;
    const isMeshPaint =
      Boolean(config.paintMeshKeywords?.length) &&
      config.paintMeshKeywords!.some((kw) => meshName.includes(kw));

    const matName = (mat.name || '').toLowerCase();
    const isMatPaint = config.paintKeywords.some((kw) => matName.includes(kw));
    const origStd = mat as THREE.MeshStandardMaterial;

    if (isMeshPaint || isMatPaint) {
      const normalMap = isMeshPaint ? null : (origStd.normalMap ?? null);
      const bumpMap = isMeshPaint ? null : (origStd.bumpMap ?? null);
      const aoMap = isMeshPaint ? null : (origStd.aoMap ?? null);
      const pKey = `${wKey}|${normalMap?.uuid ?? ''}|${bumpMap?.uuid ?? ''}|${aoMap?.uuid ?? ''}`;
      let bucket = paintBuckets.get(pKey);
      if (!bucket) {
        bucket = { geoms: [], ...placement, normalMap, bumpMap, aoMap };
        paintBuckets.set(pKey, bucket);
      }
      bucket.geoms.push(baked);
      return;
    }

    const isGlass =
      matName.includes('glass') ||
      matName.includes('window') ||
      matName.includes('windshield') ||
      matName.includes('vitre') ||
      Boolean(config.glassMeshKeywords?.some((kw) => meshName.includes(kw)));

    // Convert heavy MeshPhysicalMaterial (e.g. KHR_materials_transmission/specular) to fast MeshStandardMaterial
    // on non-paint parts so fragment shaders stay lightweight across 200k-tri models
    const opacity = isGlass
      ? origStd.opacity > 0.72 || origStd.opacity < 0.18
        ? 0.42
        : // The Forester's panes: dark enough to hide whoever sits behind them
          matName.includes('windowglass') && origStd.opacity > 0.65
          ? 0.45
          : origStd.opacity
      : 1;

    const tempStd = new THREE.MeshStandardMaterial({
      color: origStd.color ? origStd.color.clone() : new THREE.Color('#ffffff'),
      // The E46's lamp glass glows by itself in the file; lamps are lit by carLightRig
      emissive: origStd.emissive && matName !== 'light' ? origStd.emissive.clone() : new THREE.Color('#000000'),
      emissiveIntensity: origStd.emissiveIntensity ?? 1,
      roughness: isGlass ? 0.12 : Math.max(0.35, origStd.roughness ?? 0.55),
      metalness: isGlass ? 0.14 : Math.min(0.45, origStd.metalness ?? 0.15),
      map: origStd.map ?? null,
      normalMap: origStd.normalMap ?? null,
      roughnessMap: origStd.roughnessMap ?? null,
      metalnessMap: origStd.metalnessMap ?? null,
      emissiveMap: origStd.emissiveMap ?? null,
      aoMap: origStd.aoMap ?? null,
      transparent: isGlass,
      opacity,
      // Stickers are cut out, not blended: everything transparent counts as window glass (damage, cockpit)
      alphaTest: matName.startsWith('decal') ? 0.4 : 0,
      depthWrite: !isGlass,
      side: origStd.side,
      envMapIntensity: isGlass ? 0.85 : 0.45,
    });
    // Keep the source name: the damage split reads material hints (glass, mirror, tyre)
    tempStd.name = mat.name;

    // Optimize texture anisotropy for crispness without 16x sampling overhead
    if (tempStd.map) tempStd.map.anisotropy = Math.min(4, Math.max(tempStd.map.anisotropy, 4));

    const sKey = `${wKey}|${getStaticMaterialKey(tempStd, isGlass)}`;
    let bucket = staticBuckets.get(sKey);
    if (!bucket) {
      bucket = { geoms: [], ...placement, material: tempStd };
      staticBuckets.set(sKey, bucket);
    } else {
      tempStd.dispose();
    }
    bucket.geoms.push(baked);
  };

  root.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    if (!mesh.geometry) return;
    const meshName = (mesh.name || '').toLowerCase();

    if (Array.isArray(mesh.material)) {
      const groups = mesh.geometry.groups;
      if (groups.length > 0 && mesh.geometry.index) {
        // Split multi-material mesh into per-group geometries before merging
        for (const grp of groups) {
          const mat = mesh.material[grp.materialIndex ?? 0];
          if (!mat) continue;
          const sub = mesh.geometry.clone();
          const idxArr = mesh.geometry.index.array.slice(grp.start, grp.start + grp.count);
          sub.setIndex(new THREE.BufferAttribute(idxArr, 1));
          sub.clearGroups();
          addBakedGeometry(sub, mesh.matrixWorld, mat, meshName);
          sub.dispose();
        }
      } else if (mesh.material[0]) {
        addBakedGeometry(mesh.geometry, mesh.matrixWorld, mesh.material[0], meshName);
      }
    } else if (mesh.material) {
      addBakedGeometry(mesh.geometry, mesh.matrixWorld, mesh.material, meshName);
    }
  });

  const roof: RoofPart[] = [];
  const paintParts: PaintPartTemplate[] = [];
  for (const bucket of paintBuckets.values()) {
    const mergedList = safeMergeGeometries(bucket.geoms);
    for (const g of mergedList) {
      if (!bucket.wheel) takeRoof(kind, g, null, roof);
      paintParts.push({
        geometry: g,
        wheel: bucket.wheel,
        wheelIndex: bucket.wheelIndex,
        wheelPart: bucket.wheelPart,
        normalMap: bucket.normalMap,
        bumpMap: bucket.bumpMap,
        aoMap: bucket.aoMap,
      });
    }
  }

  const staticParts: StaticPartTemplate[] = [];
  for (const bucket of staticBuckets.values()) {
    const mergedList = safeMergeGeometries(bucket.geoms);
    for (const g of mergedList) {
      const { wheel, wheelIndex, wheelPart, material } = bucket;
      if (!wheel) takeRoof(kind, g, material, roof);
      const lamps = !wheel && isWindow(material) ? splitHeadlights(g, spec.length, spec.height) : null;
      staticParts.push({ geometry: g, wheel, wheelIndex, wheelPart, material });
      if (!lamps) continue;
      const lampGlass = material.clone();
      lampGlass.name = 'headlight_glass';
      staticParts.push({ geometry: lamps, wheel, wheelIndex, wheelPart, material: lampGlass });
    }
  }

  staticParts.push(...buildAddedPipes(kind));

  const template: CarModelTemplate = {
    paintParts,
    staticParts: mergeWheelParts(staticParts),
    bodyBatch: batchBody(staticParts),
    shadowProxyGeometry: buildCarShadowProxy(spec.width, spec.length, spec.height),
    wheelZones,
    tailgate: config.tailgate,
    popup,
    doorTop: config.doorTop,
    roof,
  };

  templateCache.set(cacheKey, template);
  return template;
}

type PlainTemplate = StaticPartTemplate & PlainPart;

function groupPlain(parts: StaticPartTemplate[], keyOf: (p: StaticPartTemplate) => string): PlainTemplate[][] {
  const groups = new Map<string, PlainTemplate[]>();
  for (const p of parts) {
    if (!isPlainPart(p)) continue;
    const key = keyOf(p);
    const list = groups.get(key);
    if (list) list.push(p);
    else groups.set(key, [p]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

/** Nothing looks for single parts of a wheel, apart from the calipers: they are merged for good */
function mergeWheelParts(parts: StaticPartTemplate[]): StaticPartTemplate[] {
  const wheels = parts.filter((p) => p.wheel && !CALIPER_RE.test(p.material.name));
  const groups = groupPlain(wheels, (p) => `${p.wheelIndex}${p.wheelPart}${p.material.side}`);
  const gone = new Set<StaticPartTemplate>(groups.flat());
  return [
    ...parts.filter((p) => !gone.has(p)),
    ...groups.map((g) => ({ ...g[0], ...mergePlainParts(g) })),
  ];
}

function batchBody(parts: StaticPartTemplate[]): CarModelTemplate['bodyBatch'] {
  const groups = groupPlain(parts.filter((p) => !p.wheel), (p) => `${p.material.side}`);
  return { whole: groups.map(mergePlainParts), parts: new Set(groups.flat()) };
}

/**
 * Some models (Mini) use one glass for windows and headlights. Takes the headlights out of the geometry, so
 * tinting the windows leaves them clear; null when there are none.
 */
function splitHeadlights(g: THREE.BufferGeometry, length: number, height: number): THREE.BufferGeometry | null {
  const pos = g.getAttribute('position');
  const count = g.index ? g.index.count : pos.count;
  const at = (i: number) => (g.index ? g.index.getX(i) : i);
  const windows: number[] = [];
  const lamps: number[] = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [at(i), at(i + 1), at(i + 2)];
    const y = (pos.getY(tri[0]) + pos.getY(tri[1]) + pos.getY(tri[2])) / 3;
    const z = (pos.getZ(tri[0]) + pos.getZ(tri[1]) + pos.getZ(tri[2])) / 3;
    (z > length * 0.33 && y < height * 0.62 ? lamps : windows).push(...tri);
  }
  if (lamps.length === 0 || windows.length === 0) return null;
  const out = g.clone();
  out.setIndex(lamps);
  g.setIndex(windows);
  return out;
}

const WINDOW_GLASS_RE = /window|vitres|translucent_glass/;
const isWindow = (m: THREE.Material) => m.transparent && WINDOW_GLASS_RE.test(m.name.toLowerCase());
const scanCache = new WeakMap<CarModelTemplate, BodyScan>();

/** Lazily slice a template's body (first fitted part that is laid on the skin of any car of this kind) */
function getOrBuildScan(template: CarModelTemplate, height: number): BodyScan {
  let scan = scanCache.get(template);
  if (!scan) {
    const sources = [
      ...template.paintParts.filter((p) => !p.wheel).map((p) => ({ geometry: p.geometry, window: false })),
      ...template.staticParts
        .filter((p) => !p.wheel && p.material.name !== ADDED_PIPE)
        .map((p) => ({ geometry: p.geometry, window: isWindow(p.material) })),
    ];
    scan = new BodyScan(sources, template.wheelZones, height + 0.1);
    scanCache.set(template, scan);
  }
  return scan;
}

const damageSplitCache = new WeakMap<CarModelTemplate, DamageSplit>();

/** Lazily split a template into detachable parts (first damage of any car of this kind) */
function getOrBuildDamageSplit(template: CarModelTemplate, kind: ObjectKind): DamageSplit {
  let split = damageSplitCache.get(template);
  if (!split) {
    // Wheels stay on the unsprung root and never come off; paintIndex keeps the original
    // index into paintParts (= the instance's paint material list)
    const sources: DamageSplitSource[] = [];
    template.paintParts.forEach((p, i) => {
      if (!p.wheel) sources.push({ geometry: p.geometry, paintIndex: i, material: null });
    });
    for (const p of template.staticParts) {
      if (!p.wheel) sources.push({ geometry: p.geometry, paintIndex: -1, material: p.material });
    }
    const place = enginePlace(kind);
    let lid: LidShape | undefined;
    if (place) {
      const wheels = template.wheelZones.filter((w) => w.cz < 0 === isRearEngine(place));
      const inner = Math.min(0.62, ...wheels.map((w) => Math.min(Math.abs(w.xMin), Math.abs(w.xMax)) - 0.05));
      lid = new LidShape(place, inner, sources.filter((s) => isLidSkin(s.material, isRearEngine(place))).map((s) => s.geometry));
    }
    split = buildDamageSplit(sources, template.tailgate, template.doorTop, lid);
    damageSplitCache.set(template, split);
  }
  return split;
}

interface GlbCarMeshProps {
  kind: ObjectKind;
  config: GlbCarConfig;
  bodyColor: string;
  selected: boolean;
  ceilingWarning: boolean;
  /** Workshop modifications, posed through the wheel rig (see carTuningPose) */
  tuning?: CarTuning;
  /** Height of the car above the floor on a lift: light from under the car stays on the floor */
  liftElevation?: number;
  paintFinish: PaintLook;
  /** The folding roof is open, for cars that have one */
  roofOpen?: boolean;
}

export const GlbCarMesh: React.FC<GlbCarMeshProps> = React.memo(({
  kind,
  config,
  bodyColor,
  selected,
  ceilingWarning,
  tuning,
  liftElevation = 0,
  paintFinish,
  roofOpen = false,
}) => {
  const { scene } = useModel(config.url);

  // Build or retrieve the globally cached merged car template (100% shared across instances!)
  const template = useMemo(
    () => getOrBuildCarTemplate(kind, config, scene),
    [kind, config, scene]
  );
  // A car made without a roof wears the one of another model
  const borrowed = ROOFS[kind]?.borrowed;
  const donorConfig = borrowed ? GLB_CAR_CONFIGS[SOFT_TOP_DONOR]! : config;
  const { scene: donorScene } = useModel(donorConfig.url);
  const roofParts = useMemo(
    () => (borrowed ? borrowRoof(getOrBuildCarTemplate(SOFT_TOP_DONOR, donorConfig, donorScene).roof, borrowed) : template.roof),
    [borrowed, donorConfig, donorScene, template]
  );

  // Build ONLY per-instance smooth satin-gloss paint material(s) — zero clearcoat distortion & 2x faster shader!
  const { wrapper, paintMaterials, damageRig, bodyKit, carStyle, popups, roof } = useMemo(() => {
    const root = new THREE.Group();
    // Sprung body (everything but wheels) — Scene moves it with the suspension; wheels stay in `root`
    const sprung = new THREE.Group();
    sprung.name = SPRUNG_BODY_NAME;
    root.add(sprung);
    // Detachable parts are split out of the sprung body's meshes on damage
    const bodyParent: THREE.Object3D = sprung;
    const intactMeshes: THREE.Mesh[] = [];
    // 4 × pivot → static → spin wheels (null when the model's wheels can't be split)
    const wheelRig = createWheelRig(root, template.wheelZones);
    const place = (mesh: THREE.Mesh, part: WheelPlacement) => {
      if (!addMeshToWheelRig(wheelRig, mesh, part.wheelIndex, part.wheelPart)) {
        (part.wheel ? root : sprung).add(mesh);
      }
    };
    const paintMats: THREE.MeshStandardMaterial[] = [];

    for (const part of template.paintParts) {
      const mat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.38,
        metalness: 0.2,
        envMapIntensity: 0.45,
        // Omit noisy compressed normal/bump maps on body paint so silver/light panels look smooth, never dented
        aoMap: part.aoMap,
        transparent: false,
        opacity: 1,
        depthWrite: true,
      });
      paintMats.push(mat);

      const mesh = new THREE.Mesh(part.geometry, mat);
      mesh.castShadow = false; // Shadow handled by 24-tri shadow proxy below
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      drawSimplerFromAfar(mesh);
      place(mesh, part);
      if (!part.wheel) intactMeshes.push(mesh);
    }

    const batched: THREE.Mesh[] = [];
    const addStatic = (part: Pick<StaticPartTemplate, 'geometry' | 'material'> & Partial<WheelPlacement>, inBatch: boolean): THREE.Mesh => {
      const mesh = new THREE.Mesh(part.geometry, part.material);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      if (!inBatch) drawSimplerFromAfar(mesh);
      place(mesh, { wheel: false, wheelIndex: -1, wheelPart: 'rim', ...part });
      if (!part.wheel) intactMeshes.push(mesh);
      return mesh;
    };
    for (const part of template.staticParts) {
      const inBatch = template.bodyBatch.parts.has(part);
      const mesh = addStatic(part, inBatch);
      if (inBatch) batched.push(mesh);
    }
    markBatch(template.bodyBatch.whole.map((part) => addStatic(part, false)), batched);

    // Ultra-lightweight 24-triangle shadow proxy (invisible in color pass, casts crisp silhouette shadow)
    const shadowProxy = new THREE.Mesh(template.shadowProxyGeometry, SHARED_SHADOW_PROXY_MAT);
    shadowProxy.castShadow = true;
    shadowProxy.receiveShadow = false;
    shadowProxy.frustumCulled = true;
    shadowProxy.matrixAutoUpdate = false;
    shadowProxy.updateMatrix();
    sprung.add(shadowProxy);

    const engineAt = enginePlace(kind);
    const popups = template.popup && paintMats[0] ? new PopupLights(sprung, template.popup, paintMats[0], Boolean(engineAt && !isRearEngine(engineAt))) : null;

    const rig = new CarDamageRig(bodyParent, intactMeshes, () => getOrBuildDamageSplit(template, kind), paintMats);
    const roof = roofParts.length && paintMats[0] ? new RoofRig(sprung, kind, roofParts, paintMats[0]) : null;
    if (roof) rig.panes.push(...roof.panes);
    // Parts have no UVs for the model's own maps, so they get a plain copy of the paint
    const kitPaint = new THREE.MeshStandardMaterial();
    paintMats.push(kitPaint);
    const kit = new BodyKitRig(sprung, kitPaint, () => getOrBuildScan(template, CATALOG[kind].height));
    const glass = [...new Set([...template.staticParts.filter((p) => !p.wheel), ...roofParts].flatMap((p) => (p.material && isWindow(p.material) ? [p.material as THREE.MeshStandardMaterial] : [])))];
    const style = new CarStyleRig({
      root,
      sprung,
      wheels: wheelRig,
      damage: rig,
      glass,
      scan: () => getOrBuildScan(template, CATALOG[kind].height),
    });
    rig.attachments.push(kit, style);
    if (popups) rig.attachments.push(popups);

    return { wrapper: root, paintMaterials: paintMats, damageRig: rig, bodyKit: kit, carStyle: style, popups, roof };
  }, [template, roofParts, kind]);
  useEffect(() => () => roof?.dispose(), [roof]);

  // Dispose only per-instance paint materials on unmount (shared template geometries/materials persist in cache)
  useEffect(() => {
    requestShadowMapUpdate(2);
    return () => {
      // Debris of this car shares its paint materials: take it out of the scene first
      damageRig.dispose();
      for (const mat of paintMaterials) {
        mat.dispose();
      }
    };
  }, [paintMaterials, damageRig]);

  // Update body paint color & selection/ceiling emissive in-place (zero rebuilds!)
  useEffect(() => {
    const paintCol = new THREE.Color(bodyColor);
    const emissiveHex = ceilingWarning ? '#dc2626' : selected ? '#2563eb' : '#000000';
    const intensity = ceilingWarning ? 0.45 : selected ? 0.16 : 0;

    for (const mat of paintMaterials) {
      applyCarPaint(mat, paintCol, paintFinish);
      mat.emissive.set(emissiveHex);
      mat.emissiveIntensity = intensity;
    }
  }, [paintMaterials, bodyColor, paintFinish, selected, ceilingWarning]);

  // Pin the baked IBL cube map (see SceneEnvironment) onto the car's own materials, so paint,
  // glass and trim reflect in every mode without making the whole scene sample the env map.
  // An explicit envMap also keeps each material's own envMapIntensity (scene.environment would
  // override it with scene.environmentIntensity).
  const boundEnvRef = useRef<THREE.Texture | null>(null);
  const boundMatsRef = useRef<THREE.MeshStandardMaterial[] | null>(null);
  useFrame((_, delta) => {
    popups?.update(delta, wrapper);
    roof?.update(delta, roofOpen);

    const env = IBL_HOLDER.environment;
    // Re-bind when the env OR the material set changes (e.g. a layout import swaps the car kind
    // under the same object id, which rebuilds the template and paint materials)
    if (env === boundEnvRef.current && paintMaterials === boundMatsRef.current) return;
    boundEnvRef.current = env;
    boundMatsRef.current = paintMaterials;
    const apply = (mat: THREE.Material) => {
      const std = mat as THREE.MeshStandardMaterial;
      if (!std.isMeshStandardMaterial || std.envMap === env) return;
      // Toggling envMap on/off changes shader defines; swapping one env texture for another does not
      const togglesDefine = (std.envMap === null) !== (env === null);
      std.envMap = env;
      if (togglesDefine) std.needsUpdate = true;
    };
    for (const mat of paintMaterials) apply(mat);
    for (const part of template.staticParts) apply(part.material);
    for (const part of roofParts) if (part.material) apply(part.material);
    for (const mat of batchMaterials()) apply(mat);
    for (const part of template.popup?.parts ?? []) if (part.material) apply(part.material);
    apply(getBodyKitMaterial());
    for (const mat of carStyleMaterials()) apply(mat);
    apply(getRimMaterial());
  });

  // Universal body kit (workshop): one extra mesh, none when nothing is fitted
  useEffect(() => {
    if (bodyKit.update(kind, tuning)) requestShadowMapUpdate(2);
  }, [bodyKit, kind, tuning]);
  useEffect(() => () => bodyKit.dispose(), [bodyKit]);

  // Stickers, tint, calipers, underglow
  useEffect(() => {
    if (carStyle.update(kind, tuning)) requestShadowMapUpdate(2);
  }, [carStyle, kind, tuning]);
  useEffect(() => () => carStyle.dispose(), [carStyle]);

  // Free this car's reshaped tyres and rims on unmount (declared before the pose effect, which rebuilds them)
  useEffect(() => {
    const rig = wrapper.userData.wheelRig as WheelRig | undefined;
    return () => {
      if (!rig) return;
      releaseTread(rig);
      releaseTireStretch(rig);
      releaseRims(rig);
    };
  }, [wrapper]);

  // Tuning: ride height, camber / toe / spacers, tyres and rims (geometry is rebuilt only when their shape changes)
  useEffect(() => {
    applyTuningPose(wrapper, (wrapper.userData.wheelRig as WheelRig | undefined) ?? null, kind, tuning);
    requestShadowMapUpdate(2);
  }, [wrapper, kind, tuning]);

  // After the pose: the floor is below the car by its ride height and the lift
  useEffect(() => carStyle.place(liftElevation), [carStyle, liftElevation, tuning]);

  return <primitive object={wrapper} />;
});

/** Safe ErrorBoundary so any GLB loading error falls back cleanly to procedural geometry */
export class GlbErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: ReactNode; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

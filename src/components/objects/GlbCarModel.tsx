import React, { Component, ReactNode, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { CATALOG, ObjectKind } from '../../types';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import { IBL_HOLDER } from '../../utils/lighting';
import { SPRUNG_BODY_NAME } from '../../utils/sprungBody';
import { buildDamageSplit, DamageSplit, DamageSplitSource } from '../../utils/carDamageParts';
import { CarDamageRig } from './carDamageRig';

export interface GlbCarConfig {
  url: string;
  /** Additional Y rotation (radians) so the car's front faces +Z */
  yawOffset: number;
  /** Substrings (lowercase) identifying the body-paint material to tint */
  paintKeywords: string[];
  /** Optional mesh-name substrings to recolor with a fresh paint material (for single-atlas GLBs like Trabant) */
  paintMeshKeywords?: string[];
  /** Keep proportional width when raw model includes side mirrors */
  keepMirrorWidth?: boolean;
  /** Scale all 3 axes uniformly by targetLength / rawLength (useful for cars with roof racks) */
  uniformScale?: boolean;
}

export const GLB_CAR_CONFIGS: Partial<Record<ObjectKind, GlbCarConfig>> = {
  mazda_mx5_nb: {
    url: '/models/1998_mazda_mx_5_nb.glb',
    yawOffset: Math.PI,
    paintKeywords: ['carpaint'],
    keepMirrorWidth: true,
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
  trabant: {
    url: '/models/trans_trabant.glb',
    yawOffset: 0,
    paintKeywords: [],
    paintMeshKeywords: ['karoserie', 'strecha'],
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
};

const DRACO_DECODER_PATH = '/draco/';

// Preload all 6 shared GLB assets immediately with self-hosted Draco decoder
useGLTF.preload('/models/1998_mazda_mx_5_nb.glb', DRACO_DECODER_PATH);
useGLTF.preload('/models/bmw_318ti_e46_compact.glb', DRACO_DECODER_PATH);
useGLTF.preload('/models/subaru_forester_ii.glb', DRACO_DECODER_PATH);
useGLTF.preload('/models/2010_nissan_cube.glb', DRACO_DECODER_PATH);
useGLTF.preload('/models/trans_trabant.glb', DRACO_DECODER_PATH);
useGLTF.preload('/models/mini_cooper_2005.glb', DRACO_DECODER_PATH);

interface PaintPartTemplate {
  geometry: THREE.BufferGeometry;
  /** Unsprung (wheel / tyre / brake) geometry that stays on the road */
  wheel: boolean;
  normalMap: THREE.Texture | null;
  bumpMap: THREE.Texture | null;
  aoMap: THREE.Texture | null;
}

interface StaticPartTemplate {
  geometry: THREE.BufferGeometry;
  wheel: boolean;
  material: THREE.Material;
}

interface CarModelTemplate {
  paintParts: PaintPartTemplate[];
  staticParts: StaticPartTemplate[];
  shadowProxyGeometry: THREE.BufferGeometry;
}

// Shared invisible depth-only material for 24-triangle car shadow proxies (3,875x fewer shadow triangles!)
const SHARED_SHADOW_PROXY_MAT = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthWrite: false,
});

const templateCache = new Map<string, CarModelTemplate>();

/** Wheel cylinder in car-template space (axle along X); elliptical because the
 *  model normalization may scale Y and Z differently */
interface WheelZone {
  cy: number;
  cz: number;
  ry: number;
  rz: number;
  xMin: number;
  xMax: number;
}

const TIRE_NAME_RE = /tire|tyre|pneumat|reifen|pneu/;

/**
 * Locate the 4 wheels from tyre-material vertices (clustered by quadrant), so wheels can
 * be split off the merged body and stay on the ground while the sprung body moves.
 * Returns [] when the model has no recognizable tyres (then everything stays sprung).
 */
function findWheelZones(root: THREE.Object3D): WheelZone[] {
  const boxes = [0, 1, 2, 3].map(() => new THREE.Box3());
  const v = new THREE.Vector3();
  let found = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const meshName = (mesh.name || '').toLowerCase();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const matIsTire = mats.map((m) => Boolean(m) && TIRE_NAME_RE.test((m.name || '').toLowerCase()));
    const wholeTire = TIRE_NAME_RE.test(meshName);
    if (!wholeTire && !matIsTire.some(Boolean)) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const groups = mesh.geometry.groups;
    const index = mesh.geometry.index;
    const addVertex = (i: number) => {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const q = (v.x >= 0 ? 1 : 0) + (v.z >= 0 ? 2 : 0);
      boxes[q].expandByPoint(v);
      found++;
    };
    if (!wholeTire && Array.isArray(mesh.material) && groups.length > 0 && index) {
      for (const grp of groups) {
        if (!matIsTire[grp.materialIndex ?? 0]) continue;
        for (let k = grp.start; k < grp.start + grp.count; k++) addVertex(index.getX(k));
      }
    } else if (wholeTire || matIsTire[0]) {
      for (let i = 0; i < pos.count; i++) addVertex(i);
    }
  });
  if (found < 24) return [];
  const zones: WheelZone[] = [];
  for (const b of boxes) {
    if (b.isEmpty()) return [];
    const ry = (b.max.y - b.min.y) * 0.5;
    const rz = (b.max.z - b.min.z) * 0.5;
    // Reject spare wheels / odd clusters that are not a plausible road wheel
    if (ry < 0.15 || ry > 0.55 || rz < 0.15 || rz > 0.55 || b.min.y > 0.25) return [];
    zones.push({
      cy: (b.min.y + b.max.y) * 0.5,
      cz: (b.min.z + b.max.z) * 0.5,
      ry,
      rz,
      xMin: b.min.x - 0.03,
      xMax: b.max.x + 0.03,
    });
  }
  return zones;
}

function isInWheelZone(zones: WheelZone[], x: number, y: number, z: number, radiusScale: number): boolean {
  for (const w of zones) {
    if (x < w.xMin || x > w.xMax) continue;
    const dy = (y - w.cy) / (w.ry * radiusScale);
    const dz = (z - w.cz) / (w.rz * radiusScale);
    if (dy * dy + dz * dz <= 1) return true;
  }
  return false;
}

/**
 * Split a baked geometry into [sprung body, unsprung wheel] triangles.
 * Either side is null when empty. Load-time only.
 */
function splitWheelTriangles(
  geom: THREE.BufferGeometry,
  zones: WheelZone[]
): [THREE.BufferGeometry | null, THREE.BufferGeometry | null] {
  const src = geom.index ? geom.toNonIndexed() : geom;
  const pos = src.getAttribute('position');
  const triCount = Math.floor(pos.count / 3);
  const isWheelTri = new Uint8Array(triCount);
  let wheelTris = 0;
  for (let t = 0; t < triCount; t++) {
    const a = t * 3;
    const cx = (pos.getX(a) + pos.getX(a + 1) + pos.getX(a + 2)) / 3;
    const cy = (pos.getY(a) + pos.getY(a + 1) + pos.getY(a + 2)) / 3;
    const cz = (pos.getZ(a) + pos.getZ(a + 1) + pos.getZ(a + 2)) / 3;
    if (
      isInWheelZone(zones, cx, cy, cz, 1.04) &&
      isInWheelZone(zones, pos.getX(a), pos.getY(a), pos.getZ(a), 1.15) &&
      isInWheelZone(zones, pos.getX(a + 1), pos.getY(a + 1), pos.getZ(a + 1), 1.15) &&
      isInWheelZone(zones, pos.getX(a + 2), pos.getY(a + 2), pos.getZ(a + 2), 1.15)
    ) {
      isWheelTri[t] = 1;
      wheelTris++;
    }
  }
  if (wheelTris === 0) {
    if (src !== geom) src.dispose();
    return [geom, null];
  }
  if (wheelTris === triCount) {
    if (src !== geom) src.dispose();
    return [null, geom];
  }

  const build = (wanted: number, count: number): THREE.BufferGeometry => {
    const out = new THREE.BufferGeometry();
    for (const name of Object.keys(src.attributes)) {
      const attr = src.getAttribute(name);
      const size = attr.itemSize;
      const arr = new Float32Array(count * 3 * size);
      let o = 0;
      for (let t = 0; t < triCount; t++) {
        if (isWheelTri[t] !== wanted) continue;
        for (let k = 0; k < 3; k++) {
          const i = t * 3 + k;
          arr[o++] = attr.getX(i);
          if (size > 1) arr[o++] = attr.getY(i);
          if (size > 2) arr[o++] = attr.getZ(i);
          if (size > 3) arr[o++] = attr.getW(i);
        }
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    return out;
  };
  const body = build(0, triCount - wheelTris);
  const wheel = build(1, wheelTris);
  if (src !== geom) src.dispose();
  geom.dispose();
  return [body, wheel];
}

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

  let box = new THREE.Box3().setFromObject(yawGroup);
  const size = new THREE.Vector3();
  box.getSize(size);

  if (size.x > size.z * 1.15) {
    yawGroup.rotation.y += Math.PI / 2;
    yawGroup.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(yawGroup);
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

  const finalBox = new THREE.Box3().setFromObject(yawGroup);
  const finalCenter = new THREE.Vector3();
  finalBox.getCenter(finalCenter);

  const root = new THREE.Group();
  yawGroup.position.set(-finalCenter.x, -finalBox.min.y, -finalCenter.z);
  root.add(yawGroup);
  root.updateMatrixWorld(true);

  const wheelZones = findWheelZones(root);
  // Buckets for merging geometries by shared material (body and wheels kept apart)
  const paintBuckets = new Map<
    string,
    {
      geoms: THREE.BufferGeometry[];
      wheel: boolean;
      normalMap: THREE.Texture | null;
      bumpMap: THREE.Texture | null;
      aoMap: THREE.Texture | null;
    }
  >();
  const staticBuckets = new Map<
    string,
    {
      geoms: THREE.BufferGeometry[];
      wheel: boolean;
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

    if (wheelZones.length === 0) {
      routeBakedGeometry(baked, mat, meshName, false);
      return;
    }
    // Recognized tyre geometry is always unsprung, whatever its shape
    if (TIRE_NAME_RE.test(meshName) || TIRE_NAME_RE.test((mat.name || '').toLowerCase())) {
      routeBakedGeometry(baked, mat, meshName, true);
      return;
    }
    const [bodyPart, wheelPart] = splitWheelTriangles(baked, wheelZones);
    if (bodyPart) routeBakedGeometry(bodyPart, mat, meshName, false);
    if (wheelPart) routeBakedGeometry(wheelPart, mat, meshName, true);
  };

  const routeBakedGeometry = (
    baked: THREE.BufferGeometry,
    mat: THREE.Material,
    meshName: string,
    wheel: boolean
  ) => {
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
      const pKey = `${wheel ? 'w' : 'b'}|${normalMap?.uuid ?? ''}|${bumpMap?.uuid ?? ''}|${aoMap?.uuid ?? ''}`;
      let bucket = paintBuckets.get(pKey);
      if (!bucket) {
        bucket = { geoms: [], wheel, normalMap, bumpMap, aoMap };
        paintBuckets.set(pKey, bucket);
      }
      bucket.geoms.push(baked);
      return;
    }

    const isGlass =
      matName.includes('glass') ||
      matName.includes('window') ||
      matName.includes('windshield') ||
      matName.includes('vitre');

    // Convert heavy MeshPhysicalMaterial (e.g. KHR_materials_transmission/specular) to fast MeshStandardMaterial
    // on non-paint parts so fragment shaders stay lightweight across 200k-tri models
    const opacity = isGlass
      ? origStd.opacity > 0.72 || origStd.opacity < 0.18
        ? 0.42
        : origStd.opacity
      : 1;

    const tempStd = new THREE.MeshStandardMaterial({
      color: origStd.color ? origStd.color.clone() : new THREE.Color('#ffffff'),
      emissive: origStd.emissive ? origStd.emissive.clone() : new THREE.Color('#000000'),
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
      depthWrite: !isGlass,
      side: origStd.side,
      envMapIntensity: isGlass ? 0.85 : 0.45,
    });
    // Keep the source name: the damage split reads material hints (glass, mirror, tyre)
    tempStd.name = mat.name;

    // Optimize texture anisotropy for crispness without 16x sampling overhead
    if (tempStd.map) tempStd.map.anisotropy = Math.min(4, Math.max(tempStd.map.anisotropy, 4));

    const sKey = `${wheel ? 'w' : 'b'}|${getStaticMaterialKey(tempStd, isGlass)}`;
    let bucket = staticBuckets.get(sKey);
    if (!bucket) {
      bucket = { geoms: [], wheel, material: tempStd };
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

  const paintParts: PaintPartTemplate[] = [];
  for (const bucket of paintBuckets.values()) {
    const mergedList = safeMergeGeometries(bucket.geoms);
    for (const g of mergedList) {
      paintParts.push({
        geometry: g,
        wheel: bucket.wheel,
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
      staticParts.push({
        geometry: g,
        wheel: bucket.wheel,
        material: bucket.material,
      });
    }
  }

  const template: CarModelTemplate = {
    paintParts,
    staticParts,
    shadowProxyGeometry: buildCarShadowProxy(spec.width, spec.length, spec.height),
  };

  templateCache.set(cacheKey, template);
  return template;
}

const damageSplitCache = new WeakMap<CarModelTemplate, DamageSplit>();

/** Lazily split a template into detachable parts (first damage of any car of this kind) */
function getOrBuildDamageSplit(template: CarModelTemplate): DamageSplit {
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
    split = buildDamageSplit(sources);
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
}

export const GlbCarMesh: React.FC<GlbCarMeshProps> = React.memo(({
  kind,
  config,
  bodyColor,
  selected,
  ceilingWarning,
}) => {
  const { scene } = useGLTF(config.url, DRACO_DECODER_PATH);

  // Build or retrieve the globally cached merged car template (100% shared across instances!)
  const template = useMemo(
    () => getOrBuildCarTemplate(kind, config, scene),
    [kind, config, scene]
  );

  // Build ONLY per-instance smooth satin-gloss paint material(s) — zero clearcoat distortion & 2x faster shader!
  const { wrapper, paintMaterials, damageRig } = useMemo(() => {
    const root = new THREE.Group();
    // Sprung body (everything but wheels) — Scene moves it with the suspension; wheels stay in `root`
    const sprung = new THREE.Group();
    sprung.name = SPRUNG_BODY_NAME;
    root.add(sprung);
    // Detachable parts are split out of the sprung body's meshes on damage
    const bodyParent: THREE.Object3D = sprung;
    const intactMeshes: THREE.Mesh[] = [];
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
      (part.wheel ? root : sprung).add(mesh);
      if (!part.wheel) intactMeshes.push(mesh);
    }

    for (const part of template.staticParts) {
      const mesh = new THREE.Mesh(part.geometry, part.material);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      (part.wheel ? root : sprung).add(mesh);
      if (!part.wheel) intactMeshes.push(mesh);
    }

    // Ultra-lightweight 24-triangle shadow proxy (invisible in color pass, casts crisp silhouette shadow)
    const shadowProxy = new THREE.Mesh(template.shadowProxyGeometry, SHARED_SHADOW_PROXY_MAT);
    shadowProxy.castShadow = true;
    shadowProxy.receiveShadow = false;
    shadowProxy.frustumCulled = true;
    shadowProxy.matrixAutoUpdate = false;
    shadowProxy.updateMatrix();
    sprung.add(shadowProxy);

    const rig = new CarDamageRig(bodyParent, intactMeshes, () => getOrBuildDamageSplit(template), paintMats);

    return { wrapper: root, paintMaterials: paintMats, damageRig: rig };
  }, [template]);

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
    const luminance = paintCol.r * 0.3 + paintCol.g * 0.59 + paintCol.b * 0.11;
    const isLightPaint = luminance > 0.55;
    const emissiveHex = ceilingWarning ? '#dc2626' : selected ? '#2563eb' : '#000000';
    const intensity = ceilingWarning ? 0.45 : selected ? 0.16 : 0;

    for (const mat of paintMaterials) {
      mat.color.copy(paintCol);
      mat.roughness = isLightPaint ? 0.44 : 0.34;
      mat.metalness = isLightPaint ? 0.14 : 0.26;
      mat.envMapIntensity = isLightPaint ? 0.55 : 0.7;
      mat.emissive.set(emissiveHex);
      mat.emissiveIntensity = intensity;
    }
  }, [paintMaterials, bodyColor, selected, ceilingWarning]);

  // Pin the baked IBL cube map (see SceneEnvironment) onto the car's own materials, so paint,
  // glass and trim reflect in every mode without making the whole scene sample the env map.
  // An explicit envMap also keeps each material's own envMapIntensity (scene.environment would
  // override it with scene.environmentIntensity).
  const boundEnvRef = useRef<THREE.Texture | null>(null);
  const boundMatsRef = useRef<THREE.MeshStandardMaterial[] | null>(null);
  useFrame(() => {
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
  });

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

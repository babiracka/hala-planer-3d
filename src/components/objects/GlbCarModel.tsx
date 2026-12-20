import React, { Component, ReactNode, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { CATALOG, ObjectKind } from '../../types';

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

interface GlbCarMeshProps {
  kind: ObjectKind;
  config: GlbCarConfig;
  bodyColor: string;
  selected: boolean;
  ceilingWarning: boolean;
}

export const GlbCarMesh: React.FC<GlbCarMeshProps> = ({
  kind,
  config,
  bodyColor,
  selected,
  ceilingWarning,
}) => {
  const { scene } = useGLTF(config.url, DRACO_DECODER_PATH);
  const spec = CATALOG[kind];

  const { wrapper, paintMaterials } = useMemo(() => {
    const clone = scene.clone(true);
    const paintMats: THREE.MeshStandardMaterial[] = [];

    const paintCol = new THREE.Color(bodyColor);
    const luminance = paintCol.r * 0.3 + paintCol.g * 0.59 + paintCol.b * 0.11;
    const isLightPaint = luminance > 0.55;

    // Shared dedicated glossy body-paint material when recoloring by mesh name (e.g. Trabant Karoserie & Strecha)
    const meshPaintMat =
      config.paintMeshKeywords && config.paintMeshKeywords.length > 0
        ? new THREE.MeshPhysicalMaterial({
            color: paintCol,
            roughness: 0.24,
            metalness: 0.16,
            clearcoat: 0.92,
            clearcoatRoughness: 0.12,
            envMapIntensity: 1.45,
          })
        : null;
    if (meshPaintMat) {
      paintMats.push(meshPaintMat);
    }

    const clonedMatCache = new Map<THREE.Material, THREE.Material>();

    clone.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.frustumCulled = true;
      // Skip shadow casting for tiny interior/trim sub-meshes (< 0.25 m) to accelerate shadow passes
      if (!mesh.geometry.boundingBox) {
        mesh.geometry.computeBoundingBox();
      }
      const bb = mesh.geometry.boundingBox;
      const bbSize = bb ? bb.max.distanceTo(bb.min) : 1;
      mesh.castShadow = bbSize > 0.25;
      mesh.receiveShadow = true;

      // Check if this specific mesh should receive the dedicated body paint material
      const meshName = (mesh.name || '').toLowerCase();
      if (
        meshPaintMat &&
        config.paintMeshKeywords?.some((kw) => meshName.includes(kw))
      ) {
        mesh.material = meshPaintMat;
        return;
      }

      const processMat = (origMat: THREE.Material): THREE.Material => {
        const cached = clonedMatCache.get(origMat);
        if (cached) return cached;

        const name = (origMat.name || '').toLowerCase();
        const isPaint = config.paintKeywords.some((kw) => name.includes(kw));
        const isGlass =
          name.includes('glass') ||
          name.includes('window') ||
          name.includes('windshield') ||
          name.includes('vitre');

        const origStd = origMat as THREE.MeshStandardMaterial;

        if (isPaint) {
          // Upgrade all car body paint to true PBR clearcoat MeshPhysicalMaterial for crisp HDR reflections
          const paintPhys = new THREE.MeshPhysicalMaterial({
            color: paintCol.clone(),
            roughness: isLightPaint ? 0.2 : 0.18,
            metalness: isLightPaint ? 0.28 : 0.44,
            clearcoat: 1.0,
            clearcoatRoughness: 0.08,
            envMapIntensity: 1.6,
            normalMap: origStd.normalMap ?? null,
            bumpMap: origStd.bumpMap ?? null,
            aoMap: origStd.aoMap ?? null,
            transparent: false,
            opacity: 1,
            depthWrite: true,
          });
          paintMats.push(paintPhys);
          clonedMatCache.set(origMat, paintPhys);
          return paintPhys;
        }

        const mat = origMat.clone();
        const std = mat as THREE.MeshStandardMaterial;
        const phys = mat as THREE.MeshPhysicalMaterial;

        if (!isGlass) {
          std.transparent = false;
          std.opacity = 1;
          std.depthWrite = true;
          if ('transmission' in phys) phys.transmission = 0;
          if ('envMapIntensity' in std) std.envMapIntensity = 1.15;
        } else {
          std.transparent = true;
          if (std.opacity > 0.72 || std.opacity < 0.18) {
            std.opacity = 0.42;
          }
          if ('transmission' in phys) phys.transmission = 0;
          std.roughness = 0.04;
          std.metalness = 0.18;
          if ('envMapIntensity' in std) std.envMapIntensity = 1.85;
        }

        clonedMatCache.set(origMat, mat);
        return mat;
      };

      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(processMat);
      } else if (mesh.material) {
        mesh.material = processMat(mesh.material);
      }
    });

    // Normalize orientation, exact 1:1 scale, horizontal centering, and Y = 0 grounding
    const yawGroup = new THREE.Group();
    yawGroup.rotation.y = config.yawOffset;
    yawGroup.add(clone);
    yawGroup.updateMatrixWorld(true);

    let box = new THREE.Box3().setFromObject(yawGroup);
    let size = new THREE.Vector3();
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

    // Freeze internal static sub-mesh matrices so Three.js doesn't recompute hundreds of nodes per car every frame
    yawGroup.traverse((node) => {
      node.updateMatrix();
      node.matrixAutoUpdate = false;
    });

    return { wrapper: root, paintMaterials: paintMats };
  }, [scene, config, spec.length, spec.width, spec.height, bodyColor]);

  // Update emissive highlight smoothly when selected or ceiling warning triggers
  useEffect(() => {
    const emissiveHex = ceilingWarning ? '#dc2626' : selected ? '#2563eb' : '#000000';
    const intensity = ceilingWarning ? 0.45 : selected ? 0.16 : 0;
    for (const mat of paintMaterials) {
      mat.emissive.set(emissiveHex);
      mat.emissiveIntensity = intensity;
    }
  }, [paintMaterials, selected, ceilingWarning]);

  return <primitive object={wrapper} />;
};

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

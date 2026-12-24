import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isOnSite } from '../city/bounds';
import { isCityOpen } from '../city/cityWorld';
import { ENV } from '../utils/envState';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { isInPoznan } from '../utils/poznanTrack';
import { ISLAND, SIGN, STATIONS, type Brand, type Station } from './stations';

/** Petrol stations around the player: one draw call for each kind of part, and a sign with the name for the nearest */
const RADIUS = 450;
const MAX = 8;
const CHECK_MS = 500;
const ROOF_Y = 4.6;
/** Islands and posts reach this deep: the ground may slope */
const DEEP = 0.6;

function painted(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  geometry.setAttribute('color', new THREE.BufferAttribute(
    Float32Array.from({ length: geometry.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return geometry;
}
const box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number) =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

/** One island: kerb, two pumps with hoses, the posts of the roof */
function islandGeometry(roof: boolean): THREE.BufferGeometry {
  const parts = [
    box('#b9bcc0', ISLAND.width, 0.16 + DEEP, ISLAND.length, 0, (0.16 - DEEP) / 2, 0),
    box('#f2b705', ISLAND.width + 0.02, 0.1, 0.3, 0, 0.12, ISLAND.length / 2 - 0.14),
    box('#f2b705', ISLAND.width + 0.02, 0.1, 0.3, 0, 0.12, 0.14 - ISLAND.length / 2),
  ];
  for (const z of [-1.1, 1.1]) {
    parts.push(box('#e9ecef', 0.5, 1.5, 0.95, 0, 0.9, z), box('#343a40', 0.54, 0.12, 1, 0, 1.7, z), box('#343a40', 0.52, 0.5, 0.97, 0, 0.42, z));
    for (const side of [-1, 1]) {
      // Nozzle in its holder and the hose hanging down from the top
      parts.push(
        box('#212529', 0.1, 0.3, 0.09, side * 0.29, 1.0, z + 0.33),
        painted(new THREE.TorusGeometry(0.3, 0.022, 5, 10, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(side * 0.31, 0.85, z + 0.03), '#212529')
      );
    }
  }
  if (roof) for (const z of [-2.3, 2.3]) parts.push(box('#dee2e6', 0.24, ROOF_Y + DEEP, 0.24, 0, (ROOF_Y - DEEP) / 2, z));
  return mergeGeometries(parts);
}

/** Displays of the pumps, and lamps under the roof */
function lampGeometry(roof: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const z of [-1.1, 1.1]) for (const side of [-1, 1]) parts.push(new THREE.BoxGeometry(0.02, 0.28, 0.6).translate(side * 0.26, 1.38, z));
  // The roofs of the map have no lamps: a light over the pumps instead
  if (!roof) parts.push(new THREE.BoxGeometry(0.34, 0.16, 3.6).translate(0, 1.9, 0));
  else for (const x of [-2.1, 2.1]) for (const z of [-1.9, 1.9]) parts.push(new THREE.BoxGeometry(1.2, 0.04, 1.2).translate(x, ROOF_Y - 0.01, z));
  return mergeGeometries(parts);
}

/** The post of the sign is a cash machine, with a slot machine at its side (within SIGN.width, which is solid) */
function poleGeometry(): THREE.BufferGeometry {
  const parts = [box('#495057', 0.3, 2.2 + DEEP, 0.2, 0, (2.2 - DEEP) / 2, 0), box('#1f7a4d', 0.9, 1.75 + DEEP, 0.34, 0, (1.75 - DEEP) / 2, 0)];
  for (const s of [-1, 1]) {
    parts.push(
      box('#9ff0c4', 0.5, 0.32, 0.02, 0, 1.38, s * 0.175), box('#212529', 0.5, 0.06, 0.1, 0, 1.08, s * 0.2),
      box('#dee2e6', 0.36, 0.04, 0.02, 0, 0.9, s * 0.175)
    );
  }
  parts.push(
    box('#9d174d', 0.38, 1.6 + DEEP, 0.34, 0.66, (1.6 - DEEP) / 2, 0), box('#fbbf24', 0.4, 0.14, 0.36, 0.66, 1.64, 0),
    box('#f8fafc', 0.3, 0.2, 0.36, 0.66, 1.3, 0), box('#212529', 0.34, 0.05, 0.42, 0.66, 1.05, 0), box('#ef4444', 0.05, 0.3, 0.05, 0.83, 1.35, 0.2)
  );
  for (const x of [-0.05, 0.05]) parts.push(box('#212529', 0.012, 0.2, 0.365, 0.66 + x, 1.3, 0));
  return mergeGeometries(parts);
}

function drawSign(canvas: HTMLCanvasElement, brand: Brand): void {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = brand.color;
  ctx.fillRect(0, 0, 256, 512);
  ctx.fillStyle = '#11151c';
  ctx.fillRect(14, 212, 228, 286);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  const words = brand.name.split(' ');
  words.forEach((w, i) => {
    ctx.font = `800 ${words.length > 1 && w.length < 4 ? 46 : 60}px system-ui, sans-serif`;
    ctx.fillText(w, 128, 106 + (i - (words.length - 1) / 2) * 66, 232);
  });
  for (const [i, [kind, price]] of [['PB95', brand.price], ['ON', brand.price.replace(/\d$/, '1')]].entries()) {
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 34px system-ui, sans-serif';
    ctx.fillText(kind, 128, 246 + i * 138);
    ctx.fillStyle = '#ffd43b';
    ctx.font = '800 78px ui-monospace, monospace';
    ctx.fillText(price, 128, 306 + i * 138, 216);
  }
}

function build() {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
  const lit = new THREE.MeshStandardMaterial({ color: '#dfe6ea', emissive: '#fff4d6', emissiveIntensity: 0, roughness: 0.5 });
  const many = (g: THREE.BufferGeometry, m: THREE.Material, count = MAX * 3) => {
    const mesh = new THREE.InstancedMesh(g, m, count);
    mesh.count = 0;
    // Spread around the player: always some in view
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    mesh.castShadow = m === paint;
    group.add(mesh);
    return mesh;
  };
  const band = new THREE.MeshStandardMaterial({ roughness: 0.5 });
  const parts = {
    roofed: many(islandGeometry(true), paint),
    bare: many(islandGeometry(false), paint),
    roofedLamps: many(lampGeometry(true), lit),
    bareLamps: many(lampGeometry(false), lit),
    roofs: many(new THREE.BoxGeometry(7.4, 0.5, 7.8).translate(0, ROOF_Y + 0.27, 0), band),
    poles: many(poleGeometry(), paint, MAX),
  };
  parts.roofs.castShadow = true;
  const face = mergeGeometries([
    new THREE.PlaneGeometry(SIGN.width, 3.4).translate(0, 3.7, SIGN.depth / 2),
    new THREE.PlaneGeometry(SIGN.width, 3.4).rotateY(Math.PI).translate(0, 3.7, -SIGN.depth / 2),
    // Edges: a corner of the picture, in the brand's colour
    ...[-1, 1].map((s) => {
      const g = new THREE.PlaneGeometry(SIGN.depth, 3.4).rotateY((s * Math.PI) / 2).translate((s * SIGN.width) / 2, 3.7, 0);
      (g.attributes.uv.array as Float32Array).fill(0.99);
      return g;
    }),
  ]);
  const signs = Array.from({ length: MAX }, () => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: 0.6 });
    const mesh = new THREE.Mesh(face, material);
    mesh.visible = false;
    mesh.raycast = () => {};
    group.add(mesh);
    return { canvas, map, mesh, material, brand: null as Brand | null };
  });
  const dispose = () => {
    group.traverse((o) => {
      const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      if (!m.isMesh) return;
      m.geometry.dispose();
      m.material.map?.dispose();
      m.material.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
  };
  return { group, lit, signs, parts, dispose };
}

const dummy = new THREE.Object3D();
const tint = new THREE.Color();

export function FuelStations() {
  const world = useMemo(build, []);

  useEffect(() => {
    let drawn = '';
    const update = () => {
      // Seen from above without a player: those by the hall
      const { x, z } = localPlayerPose.valid ? localPlayerPose : { x: 0, z: 0 };
      const near: Array<{ s: Station; d: number }> = [];
      for (const s of STATIONS) {
        const d = Math.hypot(s.x - x, s.z - z);
        // Its tile on the way: the height of the ground is not known yet
        if (d < RADIUS && (isOnSite(s.x, s.z) || isInPoznan(s.x, s.z) || isCityOpen(s.x, s.z))) near.push({ s, d });
      }
      near.sort((a, b) => a.d - b.d);
      near.length = Math.min(near.length, MAX);
      const spots = near.map(({ s }) => ({ s, y: getGroundY(s.x, s.z) }));
      const key = spots.map(({ s, y }) => `${s.id}:${y.toFixed(2)}`).sort().join(' ');
      if (key === drawn) return;
      drawn = key;

      const { parts, signs } = world;
      // Relative to the first one: far from the hall floats are too coarse
      const base = spots[0]?.s ?? { x: 0, z: 0 };
      const all = Object.values(parts);
      for (const m of all) { m.position.set(base.x, 0, base.z); m.count = 0; }
      const put = (m: THREE.InstancedMesh, color?: string) => {
        m.setMatrixAt(m.count, dummy.matrix);
        if (color) m.setColorAt(m.count, tint.set(color));
        m.count++;
      };
      signs.forEach((sign, i) => {
        const spot = spots[i];
        sign.mesh.visible = spot !== undefined;
        if (!spot) return;
        const { s, y } = spot;
        for (const lx of s.islands) {
          dummy.position.set(s.x - base.x, y, s.z - base.z);
          dummy.rotation.set(0, s.rotY, 0);
          dummy.translateX(lx);
          dummy.updateMatrix();
          put(s.roof ? parts.roofed : parts.bare);
          put(s.roof ? parts.roofedLamps : parts.bareLamps);
          if (s.roof) put(parts.roofs, s.brand.color);
        }
        dummy.position.set(s.x - base.x, y, s.z - base.z);
        dummy.translateX(s.sign[0]);
        dummy.translateZ(s.sign[1]);
        dummy.updateMatrix();
        put(parts.poles);
        sign.mesh.position.set(dummy.position.x + base.x, y, dummy.position.z + base.z);
        sign.mesh.rotation.y = s.rotY;
        if (sign.brand === s.brand) return;
        sign.brand = s.brand;
        drawSign(sign.canvas, s.brand);
        sign.map.needsUpdate = true;
      });
      for (const m of all) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [world]);
  useEffect(() => world.dispose, [world]);

  useFrame(() => {
    const night = ENV.palette.lamps;
    world.lit.emissiveIntensity = 0.15 + 2.2 * night;
    for (const s of world.signs) s.material.emissiveIntensity = 0.15 + 0.75 * night;
  });

  return <primitive object={world.group} />;
}

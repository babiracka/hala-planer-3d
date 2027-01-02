import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isLevel, isOnSite } from '../city/bounds';
import { isCityBuilding, isCityOpen, isCityWater } from '../city/cityWorld';
import { getGroundY } from '../utils/geometry';
import { hasRails, railDistance, railsNear } from '../traffic/transitSim';
import { localPlayerPose } from '../utils/playerPresence';
import { getSurfaceAt, Surface } from '../utils/surfaces';
import { isStopOpen, STOPS, stopColor, TRAIN, TRAM, type Post, type Stop } from './stops';

/** Posts and shelters of the stops around the player. Nothing to bump into: they stand clear of the road and of the trams */
const RADIUS = 260;
const MAX = 96;
/** This many of the nearest ones get their name written out */
const NAMED = 10;
const CHECK_MS = 400;
/** From the middle of a track: half a tram and some air */
const TRACK = 1.55;

interface Spot {
  stop: Stop;
  x: number;
  y: number;
  z: number;
  /** Local +Z looks at the road */
  rotY: number;
  /** Which way along the road the shelter stands, 0 = none */
  side: number;
}

const isRoad = (x: number, z: number): boolean => {
  const s = getSurfaceAt(x, z);
  return s === Surface.Asphalt || s === Surface.Setts;
};
const isClear = (x: number, z: number): boolean => !isRoad(x, z) && !isCityBuilding(x, z) && !isCityWater(x, z);
const isClearAround = (x: number, z: number): boolean =>
  isClear(x, z) && isClear(x + 0.7, z) && isClear(x - 0.7, z) && isClear(x, z + 0.7) && isClear(x, z - 0.7);

/** The data puts some posts on the edge of the road, so look around a little; null = no room */
function settle(stop: Stop, post: Post): Spot | null {
  let { x, z } = post;
  const rails = railsNear(x, z, 14);
  const offTrack = (px: number, pz: number) => rails.every((r) => railDistance(r, px, pz) > TRACK);
  // A station's post was placed with care, and checked (check-stations.mjs)
  if (stop.kind !== 0 && stop.kind !== TRAIN && !(isClearAround(x, z) && offTrack(x, z))) {
    let found = false;
    for (let r = 1; r <= 6 && !found; r++) {
      for (let i = 0; i < 12 && !found; i++) {
        const a = (i / 12) * Math.PI * 2;
        x = post.x + Math.sin(a) * r;
        z = post.z + Math.cos(a) * r;
        found = isClearAround(x, z) && offTrack(x, z);
      }
    }
    if (!found) return null;
  }
  let rotY = 0;
  search: for (let r = 1; r <= 14; r++) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      if (isRoad(x + Math.sin(a) * r, z + Math.cos(a) * r)) { rotY = a; break search; }
    }
  }
  const [s, c] = [Math.sin(rotY), Math.cos(rotY)];
  const y = getGroundY(x, z);
  const fits = (side: number) => [0.9, 2.4, 3.9].every((u) => [-1.5, -0.7, 0.1].every((v) => {
    const px = x + c * u * side + s * v;
    const pz = z - s * u * side + c * v;
    return isClear(px, pz) && offTrack(px, pz) && Math.abs(getGroundY(px, pz) - y) < 0.4;
  }));
  return { stop, x, y, z, rotY, side: post.shelter ? (fits(1) ? 1 : fits(-1) ? -1 : 0) : 0 };
}

function painted(geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = geometry.attributes.position.count;
  geometry.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return geometry.translate(x, y, z);
}

const box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number) => painted(new THREE.BoxGeometry(w, h, d), color, x, y, z);

/** Sign 0.9 x 0.62 m, seen by those who come along the road */
function boardGeometry(): THREE.BufferGeometry {
  const front = new THREE.PlaneGeometry(0.9, 0.62).rotateY(Math.PI / 2).translate(0.035, 0, 0);
  const back = new THREE.PlaneGeometry(0.9, 0.62).rotateY(-Math.PI / 2).translate(-0.035, 0, 0);
  return mergeGeometries([front, back]).translate(0, 2.55, -0.48);
}

function drawSign(canvas: HTMLCanvasElement, stop: Stop): void {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f5f5f2';
  ctx.fillRect(0, 0, 360, 248);
  ctx.fillStyle = stopColor(stop);
  ctx.fillRect(0, 0, 360, 92);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 50px system-ui, sans-serif';
  ctx.fillText(stop.kind === 0 ? 'PRZYSTANEK' : stop.kind === TRAIN ? 'POCIĄG' : stop.kind === 3 ? 'TRAM + BUS' : stop.kind & TRAM ? 'TRAMWAJ' : 'AUTOBUS', 180, 49, 336);
  ctx.fillStyle = '#12161f';
  // Two lines at most
  const words = stop.name.split(' ');
  let cut = words.length;
  ctx.font = '700 46px system-ui, sans-serif';
  if (ctx.measureText(stop.name).width > 336 && words.length > 1) {
    let best = Infinity;
    for (let i = 1; i < words.length; i++) {
      const w = Math.max(ctx.measureText(words.slice(0, i).join(' ')).width, ctx.measureText(words.slice(i).join(' ')).width);
      if (w < best) { best = w; cut = i; }
    }
  }
  const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')].filter(Boolean);
  lines.forEach((l, i) => ctx.fillText(l, 180, lines.length > 1 ? 138 + i * 60 : 170, 336));
}

function build() {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const post = mergeGeometries([
    painted(new THREE.CylinderGeometry(0.035, 0.035, 2.95, 8).toNonIndexed(), '#6b7280', 0, 1.475, 0),
    box('#f5f5f2', 0.05, 0.62, 0.9, 0, 2.55, -0.48).toNonIndexed(),
    box('#d9dde3', 0.04, 0.6, 0.42, 0, 1.45, -0.24).toNonIndexed(),
  ]);
  const shelter = mergeGeometries([
    box('#2c333d', 3.6, 0.1, 1.6, 0, 2.45, 0),
    box('#2c333d', 0.07, 2.4, 0.07, -1.7, 1.2, -0.7),
    box('#2c333d', 0.07, 2.4, 0.07, 1.7, 1.2, -0.7),
    box('#2c333d', 0.07, 2.4, 0.07, -1.7, 1.2, 0.6),
    box('#2c333d', 0.07, 2.4, 0.07, 1.7, 1.2, 0.6),
    box('#8a5a33', 2.4, 0.06, 0.4, -0.3, 0.48, -0.45),
    box('#2c333d', 0.06, 0.48, 0.36, -1.3, 0.24, -0.45),
    box('#2c333d', 0.06, 0.48, 0.36, 0.7, 0.24, -0.45),
  ]);
  const panes = mergeGeometries([
    new THREE.BoxGeometry(3.3, 1.9, 0.03).translate(0, 1.3, -0.7),
    new THREE.BoxGeometry(0.03, 1.9, 1.2).translate(-1.7, 1.3, -0.05),
  ]);
  const glass = new THREE.MeshStandardMaterial({ color: '#b9d3dc', transparent: true, opacity: 0.32, roughness: 0.15, depthWrite: false });
  const stripe = new THREE.BoxGeometry(0.06, 0.23, 0.9).translate(0, 2.745, -0.48);
  const many = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.InstancedMesh(g, m, MAX);
    mesh.count = 0;
    // Spread around the player: always some in view
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    group.add(mesh);
    return mesh;
  };
  const board = boardGeometry();
  const signs = Array.from({ length: NAMED }, () => {
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 248;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const mesh = new THREE.Mesh(board, new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.12, roughness: 0.6 }));
    mesh.visible = false;
    mesh.raycast = () => {};
    group.add(mesh);
    return { canvas, map, mesh, spot: null as Spot | null, stop: null as Stop | null };
  });
  const parts = { posts: many(post, paint), stripes: many(stripe, new THREE.MeshStandardMaterial({ roughness: 0.6 })), shelters: many(shelter, paint), glass: many(panes, glass) };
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
  return { group, signs, dispose, ...parts };
}

const dummy = new THREE.Object3D();
const tint = new THREE.Color();

export function StopPosts() {
  const world = useMemo(build, []);
  const spots = useRef(new Map<Post, Spot | null>());

  useEffect(() => {
    let drawn = '';
    let railed = hasRails();
    const update = () => {
      // The tracks have just come in
      if (railed !== hasRails()) { railed = true; drawn = ''; spots.current.clear(); }
      const { x, z, valid } = localPlayerPose;
      if (!valid) return;
      const near: Array<{ spot: Spot; d: number }> = [];
      for (const stop of STOPS) {
        // "Twój garaż" stands only at ours
        if (stop.propertyId && !isStopOpen(stop)) { for (const post of stop.posts) spots.current.delete(post); continue; }
        for (const post of stop.posts) {
          const d = Math.hypot(post.x - x, post.z - z);
          if (d > RADIUS) { spots.current.delete(post); continue; }
          // A tile on its way looks like open asphalt
          if (!isOnSite(post.x, post.z) && !isLevel(post.x, post.z) && !isCityOpen(post.x, post.z)) { spots.current.delete(post); continue; }
          let spot = spots.current.get(post);
          if (spot === undefined) spots.current.set(post, (spot = settle(stop, post)));
          if (spot) near.push({ spot, d });
        }
      }
      near.sort((a, b) => a.d - b.d);
      near.length = Math.min(near.length, MAX);

      const named = near.slice(0, NAMED).map((n) => n.spot);
      for (const s of world.signs) if (s.spot && !named.includes(s.spot)) { s.spot = null; s.mesh.visible = false; }
      for (const spot of named) {
        if (world.signs.some((s) => s.spot === spot)) continue;
        const s = world.signs.find((o) => !o.spot && o.stop === spot.stop) ?? world.signs.find((o) => !o.spot)!;
        s.spot = spot;
        if (s.stop !== spot.stop) {
          s.stop = spot.stop;
          drawSign(s.canvas, spot.stop);
          s.map.needsUpdate = true;
        }
        s.mesh.position.set(spot.x, spot.y, spot.z);
        s.mesh.rotation.y = spot.rotY;
        s.mesh.visible = true;
      }

      const key = near.map((n) => `${n.spot.x},${n.spot.z}`).sort().join(' ');
      if (key === drawn) return;
      drawn = key;
      let shelters = 0;
      // Relative to the first one: far from the hall floats are too coarse
      const base = near[0]?.spot ?? { x: 0, z: 0 };
      for (const m of [world.posts, world.stripes, world.shelters, world.glass]) m.position.set(base.x, 0, base.z);
      near.forEach(({ spot }, i) => {
        dummy.position.set(spot.x - base.x, spot.y, spot.z - base.z);
        dummy.rotation.set(0, spot.rotY, 0);
        dummy.updateMatrix();
        world.posts.setMatrixAt(i, dummy.matrix);
        world.stripes.setMatrixAt(i, dummy.matrix);
        world.stripes.setColorAt(i, tint.set(stopColor(spot.stop)));
        if (!spot.side) return;
        dummy.translateX(2.4 * spot.side);
        dummy.translateZ(-0.7);
        dummy.updateMatrix();
        world.shelters.setMatrixAt(shelters, dummy.matrix);
        world.glass.setMatrixAt(shelters++, dummy.matrix);
      });
      world.posts.count = world.stripes.count = near.length;
      world.shelters.count = world.glass.count = shelters;
      for (const m of [world.posts, world.stripes, world.shelters, world.glass]) m.instanceMatrix.needsUpdate = true;
      if (world.stripes.instanceColor) world.stripes.instanceColor.needsUpdate = true;
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [world]);
  useEffect(() => world.dispose, [world]);

  return <primitive object={world.group} />;
}

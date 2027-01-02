import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CameraMode } from '../types';
import { HALL_ELEVATION } from '../utils/geometry';
import { ENV } from '../utils/envState';
import { getGraphics, PHONE } from '../utils/graphicsSettings';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { areaDistance, HOME_AREA, isInMountains, isOnSite, WORLD_AREAS, type WorldArea } from './bounds';
import { type Bush, plantBushes } from './bushes';
import { registerCityMap } from './cityMap';
import { getCityMaterials } from './cityMaterials';
import { addCityGround, removeCityGround, setCityIndex, tileKey } from './cityWorld';
import { addParked, dropParked } from './parkedCars';
import { TREE, TREE_SIZE } from './plants/kinds';
import { addTrees, NearTrees } from './plants/nearTrees';
import { areaUrl, loadMountains, releaseMountains, type AreaIndex } from './mountains';
import { cropSiteMeadow } from './siteMeadow';
import { isOutsideWalls } from './siteGround';
import { TILE_SIZE } from './tileFormat';
import { MESH_STEP, type MeshArrays, type TileResult } from './tileMesh';
import type { TileReply, TileRequest } from './tileWorker';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';
import { getTeleport } from '../travel/teleport';
import { addWalks, dropWalks } from '../pedestrians/paths';

/**
 * Wrocław or the mountains around the player: loads the 500 m tiles the fog does not hide, drops the ones left behind.
 * Asleep (no worker, no downloads, nothing drawn) while everybody stays within the walls of the estate. Tiles are built in a worker and handed to the GPU one per frame.
 */
const LOAD_RADIUS = 520; // a little beyond the fog
const DROP_RADIUS = 850;
/** The same on a phone with the short view: half the tiles to keep, draw and build */
const [LOAD_RADIUS_SHORT, DROP_RADIUS_SHORT] = [320, 600];
/** Load that much ahead of a fast car (s) */
const LEAD = 2.5;
/** The two ends of Mikołaja Reja street, where one leaves the hall's map */
const EXITS = [[34, 250], [109, -450]] as const;
const WAKE_DISTANCE = 170;
const SLEEP_DISTANCE = 280;
const GROUND_Y = -HALL_ELEVATION - 0.01;
const BASE_Y = GROUND_Y - 0.05;

/** Is the city awake? The traffic sleeps along with it. There is none in the mountains */
export const cityState = { awake: false };

interface LiveTile { group: THREE.Group; dispose: () => void }

function geometryOf(m: MeshArrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 4));
  g.setAttribute('normal', new THREE.BufferAttribute(m.norm, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(m.color, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(m.sphere[0], m.sphere[1], m.sphere[2]), m.sphere[3]);
  return g;
}

function makeTile(t: TileResult, ix: number, iz: number): LiveTile {
  const mat = getCityMaterials();
  const group = new THREE.Group();
  group.position.set((ix + 0.5) * TILE_SIZE, t.lift, (iz + 0.5) * TILE_SIZE);
  const owned: Array<{ dispose: () => void }> = [];
  const add = (m: MeshArrays | null, material: THREE.Material, y: number, order: number, shadows: boolean) => {
    if (!m) return;
    const mesh = new THREE.Mesh(geometryOf(m), material);
    mesh.position.y = y;
    mesh.scale.setScalar(MESH_STEP);
    mesh.renderOrder = order;
    mesh.receiveShadow = true;
    mesh.castShadow = shadows;
    owned.push(mesh.geometry);
    group.add(mesh);
  };
  // Ground first, before anything that stands on it
  add(t.base, mat.base, BASE_Y, -20, false);
  add(t.overlay, mat.overlay, GROUND_Y, -19, false);
  add(t.buildings, mat.buildings, GROUND_Y, 0, true);
  const [cx, cz] = [group.position.x, group.position.z];
  const { cards, fell } = addTrees(cx, cz, t.lift, GROUND_Y, t.trees);
  cards.forEach((c) => group.add(c));
  const bushes: Bush[] = [];
  for (let i = 0; i < t.trees.length; i += TREE_SIZE) if (t.trees[i + 4] === TREE.bush) bushes.push({ x: t.trees[i], z: t.trees[i + 2], size: t.trees[i + 3] * 0.6 });
  owned.push({ dispose: fell }, { dispose: plantBushes(cx, cz, bushes) });
  group.updateMatrixWorld(true);
  group.traverse((o) => { o.matrixAutoUpdate = false; });
  return { group, dispose: () => owned.forEach((o) => o.dispose()) };
}

/** Distance from a point to a tile's square */
function tileDistance(x: number, z: number, ix: number, iz: number): number {
  const dx = Math.max(ix * TILE_SIZE - x, 0, x - (ix + 1) * TILE_SIZE);
  const dz = Math.max(iz * TILE_SIZE - z, 0, z - (iz + 1) * TILE_SIZE);
  return Math.hypot(dx, dz);
}

class CityLoader {
  readonly live = new Map<number, LiveTile>();
  /** For measurements */
  readonly stats = { tiles: 0, bytes: 0, workerMs: 0, pending: 0 };
  private worker: Worker | null = null;
  /** Tiles per region, once its index is here */
  private indexes = new Map<WorldArea, { keys: Set<number>; version: string }>();
  private requested = new Set<WorldArea>();
  private pending = new Map<number, [number, number]>();
  private ready: TileReply[] = [];
  private failed = new Map<number, number>();
  private on = false;
  private restartAt = 0;

  constructor(private readonly root: THREE.Group) {}

  private wake(): void {
    this.on = true;
    if (!this.worker && performance.now() >= this.restartAt) {
      this.worker = new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<TileReply>) => { this.ready.push(e.data); };
      // Its script did not load or it crashed: no reply would ever come, so start again in a while
      this.worker.onerror = () => { this.stopWorker(); this.restartAt = performance.now() + 4000; };
    }
  }

  /** The list of a region's tiles, and its road first: whoever stands on that does not need the tiles */
  private request(area: WorldArea): void {
    if (this.requested.has(area)) return;
    this.requested.add(area);
    fetch(areaUrl(area.dir, 'index.json'))
      .then((r) => r.json())
      .then(async (j: AreaIndex) => {
        if (area.road && this.requested.has(area)) await loadMountains(area, j.v);
        if (!this.requested.has(area)) return;
        const all = new Set<number>();
        for (const ix in j.rows) for (const iz of j.rows[ix]) all.add(tileKey(Number(ix), iz));
        setCityIndex(area.id, new Set(all));
        for (const ix in j.edge) for (const iz of j.edge[ix]) all.add(tileKey(Number(ix), iz));
        this.indexes.set(area, { keys: all, version: j.v });
      })
      .catch(() => window.setTimeout(() => { this.requested.delete(area); }, 4000));
  }

  /** The tiles go by themselves (DROP_RADIUS), this is the rest */
  private release(area: WorldArea): void {
    if (!this.requested.delete(area)) return;
    this.indexes.delete(area);
    setCityIndex(area.id, null);
    releaseMountains(area);
  }

  /** Once per frame: (x, z) = camera, (ax, az) = where it will be in a moment; `jump`: far away, so that place comes first */
  update(x: number, z: number, ax: number, az: number, jump: boolean, short: boolean): void {
    this.wake();
    const [load, drop] = short ? [LOAD_RADIUS_SHORT, DROP_RADIUS_SHORT] : [LOAD_RADIUS, DROP_RADIUS];
    // All regions around, so there is no gap where one drives from one to another
    for (const a of WORLD_AREAS) {
      const d = Math.min(areaDistance(a, x, z), jump ? areaDistance(a, ax, az) : Infinity);
      if (d < load) this.request(a);
      else if (d > drop) this.release(a);
    }
    const reply = this.ready.shift();
    const far = (ix: number, iz: number) => tileDistance(x, z, ix, iz) > drop && !(jump && tileDistance(ax, az, ix, iz) <= drop);
    if (reply) this.accept(reply, far);
    this.live.forEach((t, key) => {
      const [ix, iz] = [Math.floor(key / 1024) - 512, (key % 1024) - 512];
      if (far(ix, iz)) this.drop(key, t);
    });
    if (!this.worker || !this.indexes.size || this.pending.size >= 2) return;
    let best = Infinity;
    let from = '';
    let road: string | undefined;
    let [bx, bz] = [0, 0];
    const [fx, fz] = jump ? [ax, az] : [x, z];
    for (let ix = Math.floor((Math.min(fx, ax) - load) / TILE_SIZE); ix <= Math.floor((Math.max(fx, ax) + load) / TILE_SIZE); ix++) {
      for (let iz = Math.floor((Math.min(fz, az) - load) / TILE_SIZE); iz <= Math.floor((Math.max(fz, az) + load) / TILE_SIZE); iz++) {
        const key = tileKey(ix, iz);
        if (this.live.has(key) || this.pending.has(key) || (this.failed.get(key) ?? 0) > performance.now()) continue;
        const ahead = tileDistance(ax, az, ix, iz);
        const d = jump ? ahead : Math.min(tileDistance(x, z, ix, iz), ahead + 1);
        if (d >= load || d >= best) continue;
        for (const [area, index] of this.indexes) {
          if (!index.keys.has(key)) continue;
          best = d;
          bx = ix;
          bz = iz;
          from = areaUrl(area.dir, `${ix}_${iz}.bin?${index.version}`);
          road = area.road ? areaUrl(area.dir, `road.bin?${index.version}`) : undefined;
          break;
        }
      }
    }
    if (best === Infinity) return;
    const key = tileKey(bx, bz);
    this.pending.set(key, [bx, bz]);
    const url = new URL(from, window.location.href).href;
    this.worker.postMessage({ key, url, road: road && new URL(road, window.location.href).href, green: new URL(`${import.meta.env.BASE_URL}green/`, window.location.href).href, relief: new URL(`${import.meta.env.BASE_URL}relief/`, window.location.href).href, rent: isHaliniarstwoOn() } satisfies TileRequest);
  }

  private accept({ key, tile, bytes, ms }: TileReply, far: (ix: number, iz: number) => boolean): void {
    const at = this.pending.get(key);
    this.pending.delete(key);
    if (!at) return;
    if (!tile) { this.failed.set(key, performance.now() + 5000); return; }
    this.stats.tiles++;
    this.stats.bytes += bytes;
    this.stats.workerMs += ms;
    if (far(at[0], at[1])) return;
    const { raster, cover, heights, walls, wallY, wallStart, wallItems, decks, deckStart, deckItems, bumps, kerbs, kerbStart, kerbItems, ditches, ditchStart, ditchItems } = tile;
    addCityGround(key, { raster, cover, heights, walls, wallY, wallStart, wallItems, decks, deckStart, deckItems, bumps, kerbs, kerbStart, kerbItems, ditches, ditchStart, ditchItems });
    addParked(key, tile.parked);
    addWalks(key, at[0], at[1], tile.walks);
    const made = makeTile(tile, at[0], at[1]);
    this.live.set(key, made);
    this.root.add(made.group);
    requestShadowMapUpdate(1);
  }

  private drop(key: number, t: LiveTile): void {
    this.root.remove(t.group);
    t.dispose();
    this.live.delete(key);
    removeCityGround(key);
    dropParked(key);
    dropWalks(key);
  }

  get awake(): boolean { return this.on; }

  private stopWorker(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }

  sleep(): void {
    this.live.forEach((t, key) => this.drop(key, t));
    this.stopWorker();
    WORLD_AREAS.forEach((a) => { if (a !== HOME_AREA) this.release(a); });
    this.on = false;
    this.ready.length = 0;
  }
}

function exitDistance(x: number, z: number): number {
  return Math.min(...EXITS.map(([ex, ez]) => Math.hypot(x - ex, z - ez)));
}

export const CityTiles: React.FC<{ cameraMode: CameraMode }> = ({ cameraMode }) => {
  const root = useRef<THREE.Group>(null);
  const loader = useRef<CityLoader | null>(null);
  const trees = useRef<NearTrees | null>(null);
  const last = useRef({ x: NaN, z: NaN, vx: 0, vz: 0 });

  useEffect(() => () => { loader.current?.sleep(); loader.current = null; trees.current?.dispose(); trees.current = null; cityState.awake = false; }, []);

  useFrame(({ camera, scene, gl, clock }, delta) => {
    const { x, z } = camera.position;
    const l = last.current;
    if (Number.isFinite(l.x) && delta > 0 && Math.hypot(x - l.x, z - l.z) < 20) {
      const k = Math.min(1, delta * 4);
      l.vx += ((x - l.x) / delta - l.vx) * k;
      l.vz += ((z - l.z) / delta - l.vz) * k;
    } else l.vx = l.vz = 0;
    l.x = x;
    l.z = z;

    const awake = loader.current?.awake ?? false;
    const outside = !isOnSite(x, z) || isOutsideWalls(x, z);
    const near = exitDistance(x, z);
    const jump = getTeleport();
    // In 3D / 2D planning over any Wrocław garage/parking outside Smardzów, also load the real city tiles around it!
    const wanted = cameraMode === 'walkthrough'
      ? (jump !== null || outside || near < (awake ? SLEEP_DISTANCE : WAKE_DISTANCE))
      : isHaliniarstwoOn() && !isOnSite(x, z);
    cityState.awake = wanted && !isInMountains(x, z);
    if (!wanted) {
      if (awake) { loader.current!.sleep(); trees.current?.update(gl, camera.position, clock.elapsedTime); cropSiteMeadow(scene, false); }
      return;
    }
    if (!root.current) return;
    if (!awake) { cropSiteMeadow(scene, true); registerCityMap(); }
    loader.current ??= new CityLoader(root.current);
    // Planning looks from afar
    const short = PHONE && cameraMode === 'walkthrough' && getGraphics().view === 'short';
    if (jump) loader.current.update(x, z, jump.x, jump.z, true, short);
    else loader.current.update(x, z, x + l.vx * LEAD, z + l.vz * LEAD, false, short);
    trees.current ??= new NearTrees(root.current);
    trees.current.update(gl, camera.position, clock.elapsedTime);
    // Lit windows from dusk to dawn
    getCityMaterials().buildings.emissiveIntensity = 0.85 * THREE.MathUtils.smoothstep(-ENV.sunAltDeg, -3, 5);
    if (import.meta.env.DEV) (window as unknown as { __city?: CityLoader }).__city = loader.current;
  });

  return <group ref={root} name="city" />;
};

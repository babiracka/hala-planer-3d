import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isInPoznan, POZNAN_BOXES, poznanClear } from '../utils/poznanTrack';
import { TOR_KRZYWA_OBSTACLES } from '../utils/raceTrack';
import { ENV } from '../utils/envState';
import { useGraphics } from '../utils/graphicsSettings';
import { EXTERIOR_OBSTACLES, getGroundY, HALL_ELEVATION } from '../utils/geometry';
import { detectMobileDevice } from '../utils/mobileControls';
import { pointInPolygon, SITE_FIELD, SITE_TREES } from '../utils/smardzowSite';
import { onForecourt } from '../fuel/canopy';
import { getSurfaceAt, Surface } from '../utils/surfaces';
import { isLevel, isOnSite } from './bounds';
import { cityCoverAt, cityGrassAt, isCityReady, subscribeCityGround } from './cityWorld';
import { CROP_CELL, Crops } from './plants/crops';
import { COVER, TREE } from './plants/kinds';
import { isOutsideWalls } from './siteGround';
import { setTree, treeMesh, treeView } from './plants/models';

/**
 * Tufts of grass around the player, wherever the ground is grass: at the hall, in the city, in the mountains and at
 * Tor Poznań. Square cells of one instanced mesh each, filled one per frame and used again once left behind.
 * Only for the eye: nothing collides with them.
 */
const CELL = CROP_CELL;
/** Tufts per side of a cell (they stand on a shaken grid), and how far they are drawn (m) */
const [ROWS, REACH] = [27, 50];
/** The same for what is tall: crops, meadows, ferns */
const REACH_CROPS = 76;
/** On phones and with sparse grass in the graphics settings */
const [ROWS_SPARSE, REACH_SPARSE] = [16, 34];
/** The ground of the tiles is drawn up to 6 cm below the height the wheels feel */
const SINK = 0.05;

/** Always the same number in 0..1 for the same place */
function hash(x: number, z: number): number {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/** Meadows are uneven: patches some 10 m across, 0..1 */
const patches = (x: number, z: number): number => 0.5 + 0.25 * (Math.sin(x * 0.31 + Math.sin(z * 0.17) * 2) + Math.sin(z * 0.27 + Math.sin(x * 0.13) * 2));

/** Ten blades of one triangle each, about 20 cm tall, darker at the root */
function tuftGeometry(): THREE.BufferGeometry {
  const [pos, color, normal]: number[][] = [[], [], []];
  const [root, tip] = [new THREE.Color('#46562c').toArray(), new THREE.Color('#8b9c55').toArray()];
  for (let i = 0; i < 10; i++) {
    const a = i * 2.4;
    const r = 0.03 + (i % 4) * 0.06;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const h = 0.13 + ((i * 5) % 7) * 0.014;
    const lean = 0.05 + (i % 4) * 0.022;
    const [wx, wz] = [Math.cos(a * 1.7) * 0.017, Math.sin(a * 1.7) * 0.017];
    pos.push(x - wx, 0, z - wz, x + wx, 0, z + wz, x + Math.cos(a) * lean, h, z + Math.sin(a) * lean);
    color.push(...root, ...root, ...tip);
    // Lit like the lawn they stand on
    normal.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return g;
}

/** x: time (s), y: reach (m), z: snow 0..1, w: no blades nearer than this to the camera (m) */
type Uniform = { value: THREE.Vector4 };

function grassMaterial(uniform: Uniform): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  // Whole waves per cell, so that gusts run on from one to the next
  const wave = (n: number) => ((n * Math.PI * 2) / CELL).toFixed(5);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grass = uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 grass;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec2 tuft = instanceMatrix[3].xz;
  float away = length((modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz);
  float gust = sin(grass.x * 1.7 + tuft.x * ${wave(1)} + tuft.y * ${wave(2)}) + 0.5 * sin(grass.x * 4.3 + tuft.x * ${wave(5)} - tuft.y * ${wave(3)});
  transformed.xz += vec2(0.8, 0.6) * (0.3 + gust) * position.y * position.y * 1.3;
  // Grows out of the ground at the edge instead of popping up
  transformed *= (1.0 - smoothstep(grass.y * 0.6, grass.y, away)) * (grass.w > 0.0 ? smoothstep(grass.w, grass.w + 0.8, away) : 1.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 grass;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.78, 0.82), grass.z * 0.85);')
      // Both sides of a blade face the sky
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => 'foliage-grass';
  return m;
}

const SITE_BOXES = [...EXTERIOR_OBSTACLES, ...POZNAN_BOXES, ...TOR_KRZYWA_OBSTACLES];
type Box = Pick<(typeof SITE_BOXES)[number], 'xMin' | 'xMax' | 'zMin' | 'zMax'>;

/** Height of a lawn on any of the maps, NaN where no grass grows. `boxes`: what stands there on the hand-made maps */
function lawnAt(x: number, z: number, boxes: readonly Box[]): number {
  if (onForecourt(x, z)) return NaN;
  const site = isOnSite(x, z);
  if (!site && !isLevel(x, z)) return cityGrassAt(x, z) - HALL_ELEVATION;
  if (getSurfaceAt(x, z) !== Surface.Grass) return NaN;
  if (isInPoznan(x, z) && Number.isNaN(cityGrassAt(x, z))) return NaN;
  if (site && isOutsideWalls(x, z)) {
    const y = cityGrassAt(x, z);
    if (!Number.isNaN(y)) return y - HALL_ELEVATION;
    // The city is asleep: the hall's own bare field
    if (pointInPolygon(x, z, SITE_FIELD)) return NaN;
  }
  for (const b of boxes) if (x > b.xMin && x < b.xMax && z > b.zMin && z < b.zMax) return NaN;
  return getGroundY(x, z);
}

/** Lawns of the hand-made maps. Outside the walls of the estate and away from the circuit it is the country around */
const isMown = (x: number, z: number): boolean => (isOnSite(x, z) && !isOutsideWalls(x, z)) || (isLevel(x, z) && (!isInPoznan(x, z) || poznanClear(x, z, 14)));

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** Plants the cell whose corner is at x0, z0 */
function plant(mesh: THREE.InstancedMesh, x0: number, z0: number, rows: number): void {
  const boxes = SITE_BOXES.filter((b) => b.xMin < x0 + CELL && b.xMax > x0 && b.zMin < z0 + CELL && b.zMax > z0);
  const step = CELL / rows;
  const [cx, cz] = [x0 + CELL / 2, z0 + CELL / 2];
  // The lawns of the hand-made maps are level and of a deeper green
  const kept = isMown(cx, cz);
  let n = 0;
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < rows; j++) {
      // Whole numbers that name the tuft: 155 km away sin() of the place itself would be too coarse
      const [a, b] = [(((x0 / CELL) % 512) * rows + i), (((z0 / CELL) % 512) * rows + j)];
      const [h1, h2, h3] = [hash(a, b), hash(a + 0.37, b), hash(a, b + 0.61)];
      const x = x0 + (i + h1) * step;
      const z = z0 + (j + h2) * step;
      const lush = patches(x % 8192, z % 8192);
      if (h3 > 0.35 + lush * 0.75) continue;
      const cover = kept ? COVER.lawn : cityCoverAt(x, z);
      if (cover === COVER.cereal || cover === COVER.rape || cover === COVER.corn || (cover === COVER.wood && h1 > 0.35)) continue;
      const y = lawnAt(x, z, boxes);
      // Blades must not hang over the edge of a road
      if (Number.isNaN(y) || Number.isNaN(lawnAt(x - 0.25, z - 0.25, boxes)) || Number.isNaN(lawnAt(x + 0.25, z + 0.25, boxes))) continue;
      const size = (0.65 + lush * 0.35 + h3 * 0.25) * (cover === COVER.meadow ? 1.9 : 1);
      _m.compose(_p.set(x - cx, y - (kept ? 0.02 : SINK), z - cz), _q.setFromAxisAngle(UP, h1 * 40), _s.set(size * 1.25, size, size * 1.25));
      mesh.setMatrixAt(n, _m);
      // From fresh green to dry straw
      const dry = Math.max(0, h2 - 0.55 - lush * 0.3);
      mesh.setColorAt(n++, kept
        ? _c.setRGB(0.6 + dry * 0.8 + h1 * 0.15, 1.05 + h1 * 0.2, 0.5 + h1 * 0.1)
        : _c.setRGB(0.85 + dry * 0.8 + h1 * 0.15, 0.95 + h1 * 0.15, 0.85 + h1 * 0.1));
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
  }
  mesh.count = n;
  mesh.visible = n > 0;
  if (!n) return;
  mesh.position.set(cx, 0, cz);
  mesh.updateMatrixWorld();
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor!.needsUpdate = true;
  mesh.boundingSphere!.set(_p.set(0, (lo + hi) / 2, 0), Math.hypot(CELL * 0.71, (hi - lo) / 2) + 0.4);
}

/** Square cells of plants around the player, one filled per frame */
class Carpet {
  private readonly cells = new Map<string, { mesh: THREE.InstancedMesh; x: number; z: number }>();
  private readonly spare: THREE.InstancedMesh[] = [];

  constructor(private readonly root: THREE.Group, private readonly reach: number, private readonly make: () => THREE.InstancedMesh, private readonly fill: (mesh: THREE.InstancedMesh, x0: number, z0: number) => void) {}

  private take(): THREE.InstancedMesh {
    const old = this.spare.pop();
    if (old) return old;
    const m = this.make();
    this.root.add(m);
    return m;
  }

  update(x: number, z: number): void {
    const far = (cx: number, cz: number) => Math.hypot(Math.max(cx - x, 0, x - cx - CELL), Math.max(cz - z, 0, z - cz - CELL));
    this.cells.forEach((c, key) => {
      if (far(c.x, c.z) < this.reach + CELL / 2) return;
      c.mesh.visible = false;
      this.spare.push(c.mesh);
      this.cells.delete(key);
    });
    let best = this.reach;
    let at: [number, number] | null = null;
    for (let cx = Math.floor((x - this.reach) / CELL) * CELL; cx < x + this.reach; cx += CELL) {
      for (let cz = Math.floor((z - this.reach) / CELL) * CELL; cz < z + this.reach; cz += CELL) {
        const d = far(cx, cz);
        if (d >= best || this.cells.has(`${cx},${cz}`) || !isCityReady(cx + CELL / 2, cz + CELL / 2, CELL / 2)) continue;
        best = d;
        at = [cx, cz];
      }
    }
    if (!at) return;
    const mesh = this.take();
    this.fill(mesh, at[0], at[1]);
    this.cells.set(at.join(), { mesh, x: at[0], z: at[1] });
  }

  /** Fills those on the hall's map anew: the ground there has come or gone */
  refill(): void {
    this.cells.forEach((c, key) => {
      if (!isOnSite(c.x, c.z) && !isOnSite(c.x + CELL, c.z + CELL)) return;
      c.mesh.visible = false;
      this.spare.push(c.mesh);
      this.cells.delete(key);
    });
  }

  dispose(): void {
    [...this.spare, ...[...this.cells.values()].map((c) => c.mesh)].forEach((m) => { m.removeFromParent(); m.dispose(); });
  }
}

/** Grass underfoot, and what stands in the fields, meadows and woods */
class Meadow {
  private readonly uniform: Uniform = { value: new THREE.Vector4() };
  private readonly geometry = tuftGeometry();
  private readonly material = grassMaterial(this.uniform);
  private readonly crops = new Crops();
  private readonly grass: Carpet;
  private readonly fields: Carpet;
  private readonly unsubscribe: () => void;

  constructor(root: THREE.Group, private readonly sparse: boolean) {
    const rows = sparse ? ROWS_SPARSE : ROWS;
    this.grass = new Carpet(root, sparse ? REACH_SPARSE : REACH, () => {
      const m = new THREE.InstancedMesh(this.geometry, this.material, rows * rows);
      m.boundingSphere = new THREE.Sphere();
      m.receiveShadow = true;
      m.raycast = () => undefined;
      return m;
    }, (mesh, x, z) => plant(mesh, x, z, rows));
    const crop = (x: number, z: number) => (isMown(x, z) || onForecourt(x, z) || (isOnSite(x, z) && getSurfaceAt(x, z) !== Surface.Grass) ? NaN : cityGrassAt(x, z) - HALL_ELEVATION);
    this.fields = new Carpet(root, sparse ? REACH_SPARSE : REACH_CROPS, () => this.crops.make(), (mesh, x, z) => this.crops.plant(mesh, x, z, sparse, hash, crop, cityCoverAt));
    this.unsubscribe = subscribeCityGround(() => { this.grass.refill(); this.fields.refill(); });
  }

  /** Once per frame; `inCar`: keep the blades out of the cabin */
  update(x: number, z: number, time: number, inCar: boolean): void {
    const near = inCar ? 1.7 : 0;
    this.uniform.value.set(time % 1000, this.sparse ? REACH_SPARSE : REACH, isMown(x, z) ? ENV.snow : 0, near);
    this.crops.view.value.set(time % 1000, this.sparse ? REACH_SPARSE : REACH_CROPS, 0, near);
    this.grass.update(x, z);
    this.fields.update(x, z);
  }

  dispose(): void {
    this.unsubscribe();
    this.grass.dispose();
    this.fields.dispose();
    this.crops.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** `active`: somebody walks or drives, instead of planning the hall from above */
export const Foliage: React.FC<{ active: boolean; inCar: boolean }> = ({ active, inCar }) => {
  const root = useRef<THREE.Group>(null);
  const meadow = useRef<Meadow | null>(null);
  const mobile = useMemo(() => detectMobileDevice(), []);
  const { grass } = useGraphics();
  const sparse = mobile || grass === 'low';

  // Bushes under the trees around the hall; those of the city come with its tiles
  const bushes = useMemo(() => {
    const spots = SITE_TREES.flatMap(({ pos: [tx, , tz] }) => {
      const turn = hash(tx, tz) * 60;
      const away = 1.3 + hash(tz, tx) * 1.6;
      const [x, z] = [tx + Math.cos(turn) * away, tz + Math.sin(turn) * away];
      const free = [[0, 0], [1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]].every(([dx, dz]) => !Number.isNaN(lawnAt(x + dx, z + dz, SITE_BOXES)));
      return hash(tx, tz) < 0.55 && free ? [[x, lawnAt(x, z, SITE_BOXES) - 0.05, z, 0.9 + hash(x, z) * 0.9]] : [];
    });
    const mesh = treeMesh(TREE.bush, spots.length);
    spots.forEach(([x, y, z, height], i) => setTree(mesh, i, x, y, z, height));
    mesh.computeBoundingSphere();
    return mesh;
  }, []);
  useEffect(() => () => { bushes.dispose(); }, [bushes]);
  useEffect(() => () => { meadow.current?.dispose(); meadow.current = null; }, [sparse, grass]);

  useFrame(({ camera, clock }) => {
    treeView.value.x = clock.elapsedTime % 1000;
    if (!root.current) return;
    root.current.visible = active;
    if (!active || grass === 'off') return;
    meadow.current ??= new Meadow(root.current, sparse);
    meadow.current.update(camera.position.x, camera.position.z, clock.elapsedTime, inCar);
  });

  return (
    <>
      <group ref={root} name="foliage" />
      <primitive object={bushes} />
    </>
  );
};

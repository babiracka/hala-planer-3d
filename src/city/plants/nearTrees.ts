import * as THREE from 'three';
import { getGraphics } from '../../utils/graphicsSettings';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import { TILE_SIZE } from '../tileFormat';
import { TREE_KINDS, TREE_SIZE } from './kinds';
import { farTrees, setTree, takeTreePictures, treeMesh, treeView } from './models';

/** The trees of the loaded tiles: models around the camera, cards beyond them */
const phone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
/** The models are picked anew once the camera has moved that far (m) */
const STEP = 5;
const MOST = 1600;
/** Cards of a tile are split into 2 x 2 meshes, to skip those out of view */
const PARTS = 2;

interface Stand { x: number; z: number; y: number; trees: Float32Array }
const stands = new Set<Stand>();
let changed = true;

/** `y`: added to the heights. Returns the cards, relative to the tile's centre x, z, and how to fell the trees */
export function addTrees(x: number, z: number, lift: number, y: number, trees: Float32Array): { cards: THREE.InstancedMesh[]; fell: () => void } {
  const parts: number[][] = Array.from({ length: PARTS * PARTS }, () => []);
  const part = (v: number) => Math.max(0, Math.min(PARTS - 1, Math.floor((v / TILE_SIZE + 0.5) * PARTS)));
  for (let o = 0; o < trees.length; o += TREE_SIZE) parts[part(trees[o]) * PARTS + part(trees[o + 2])].push(o);
  const stand = { x, z, y: lift + y, trees };
  stands.add(stand);
  changed = true;
  const cards = parts.filter((p) => p.length).map((p) => farTrees(trees, p, y));
  return { cards, fell: () => { stands.delete(stand); changed = true; cards.forEach((c) => c.dispose()); } };
}

export class NearTrees {
  private readonly meshes: THREE.InstancedMesh[];
  private readonly at = new THREE.Vector3(Infinity, 0, 0);
  private reach = 0;

  constructor(root: THREE.Object3D) {
    this.meshes = Array.from({ length: TREE_KINDS }, (_, kind) => {
      const m = treeMesh(kind, MOST);
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      root.add(m);
      return m;
    });
  }

  /** Once per frame */
  update(gl: THREE.WebGLRenderer, camera: THREE.Vector3, time: number): void {
    takeTreePictures(gl);
    const { grass } = getGraphics();
    const reach = phone || grass === 'off' ? 32 : grass === 'low' ? 50 : 75;
    treeView.value.set(time % 1000, reach, 0, 0);
    if (!changed && reach === this.reach && this.at.distanceToSquared(camera) < STEP * STEP) return;
    changed = false;
    this.reach = reach;
    this.at.copy(camera);
    const counts = new Array<number>(TREE_KINDS).fill(0);
    const r = reach + STEP + 1;
    for (const s of stands) {
      const [cx, cz] = [camera.x - s.x, camera.z - s.z];
      if (Math.abs(cx) > TILE_SIZE / 2 + r || Math.abs(cz) > TILE_SIZE / 2 + r) continue;
      const t = s.trees;
      for (let o = 0; o < t.length; o += TREE_SIZE) {
        const [dx, dz] = [t[o] - cx, t[o + 2] - cz];
        if (dx * dx + dz * dz > r * r) continue;
        const kind = t[o + 4];
        if (counts[kind] < MOST) setTree(this.meshes[kind], counts[kind]++, t[o], t[o + 1], t[o + 2], t[o + 3], -cx, s.y, -cz);
      }
    }
    this.meshes.forEach((m, kind) => {
      m.count = counts[kind];
      m.visible = m.count > 0;
      if (!m.visible) return;
      m.position.set(camera.x, 0, camera.z);
      m.updateMatrixWorld();
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    });
    requestShadowMapUpdate(1);
  }

  dispose(): void {
    this.meshes.forEach((m) => { m.removeFromParent(); m.dispose(); });
  }
}

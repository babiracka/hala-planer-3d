import * as THREE from 'three';
import { CarDamageState, DAMAGE_PART_IDS, PartStatus } from '../../utils/carDamage';
import { arePopupsUp } from '../../utils/carLights';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import type { DamageAttachment } from './carDamageRig';

/**
 * Pop-up headlights, shared by every car that has them: `popup` in GLB_CAR_CONFIGS names the lamp meshes
 * and the hinge. They rise with the car's lights or when its driver presses "1" (arePopupsUp in carLights.ts).
 */
export interface PopupConfig {
  /** Lowercase start of the mesh names that belong to the lamps */
  mesh: string;
  /** Hinge line across the car: a node of the model (lowercase), or its place in car space (m) */
  hinge: string | { y: number; z: number };
  /** Way between closed and raised (rad) */
  angle: number;
  /** The model has its lamps closed (default: raised, looking ahead) */
  closed?: boolean;
}

export interface PopupTemplate {
  y: number;
  z: number;
  angle: number;
  /** Geometry around the hinge, raised; `material` null = body paint */
  parts: { side: 0 | 1; geometry: THREE.BufferGeometry; material: THREE.Material | null }[];
}

/** Nodes in the sprung body, [left, right] (`headParts` in CAR_LIGHTS); no rotation = raised */
export const POPUP_NODES = ['popup_l', 'popup_r'] as const;

/** Bring lamp geometry from car space to the hinge and split it into the left and the right lamp */
export function addPopupGeometry(t: PopupTemplate, config: PopupConfig, baked: THREE.BufferGeometry, material: THREE.Material | null): void {
  baked.translate(0, -t.y, -t.z);
  if (config.closed) baked.rotateX(-t.angle);
  const pos = baked.getAttribute('position');
  const index = baked.index;
  const count = index ? index.count : pos.count;
  const sides: [number[], number[]] = [[], []];
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [i, i + 1, i + 2].map((k) => (index ? index.getX(k) : k));
    sides[pos.getX(tri[0]) + pos.getX(tri[1]) + pos.getX(tri[2]) >= 0 ? 0 : 1].push(...tri);
  }
  sides.forEach((list, side) => {
    if (list.length === 0) return;
    const geometry = new THREE.BufferGeometry();
    for (const name of Object.keys(baked.attributes)) geometry.setAttribute(name, baked.getAttribute(name));
    geometry.setIndex(list);
    t.parts.push({ side: side as 0 | 1, geometry, material });
  });
}

/** Seconds for the whole way: about as long as the real motors take */
const TRAVEL_TIME = 0.75;
/** Health of a headlight below which its motor jams, and where the lamp then stays */
const JAM_BELOW = 0.5;
const JAMMED_AT = 0.45;
const HOOD = DAMAGE_PART_IDS.indexOf('hood');
const HEADLIGHTS = [DAMAGE_PART_IDS.indexOf('headlightL'), DAMAGE_PART_IDS.indexOf('headlightR')];

export class PopupLights implements DamageAttachment {
  private readonly nodes: THREE.Group[];
  /** Per lamp: 0 = closed, 1 = raised */
  private readonly travel = [0, 0];
  /** Lamp whose motor gave up after a hard hit, -1 = none */
  private jammed = -1;

  constructor(private readonly body: THREE.Object3D, private readonly template: PopupTemplate, paint: THREE.Material, /** The bonnet ends behind the lamps: they stay on the body */ private readonly fixed: boolean) {
    this.nodes = POPUP_NODES.map((name) => {
      const node = new THREE.Group();
      node.name = name;
      node.position.set(0, template.y, template.z);
      body.add(node);
      return node;
    });
    for (const part of template.parts) {
      const mesh = new THREE.Mesh(part.geometry, part.material ?? paint);
      mesh.receiveShadow = true;
      this.nodes[part.side].add(mesh);
    }
    for (const i of [0, 1]) this.pose(i);
  }

  /** Every frame; `model` = any object inside the car's group */
  update(dt: number, model: THREE.Object3D): void {
    const up = arePopupsUp(model) ? 1 : 0;
    const step = Math.min(dt, 0.1) / TRAVEL_TIME;
    for (let i = 0; i < 2; i++) {
      const target = i === this.jammed ? JAMMED_AT : up;
      const now = this.travel[i];
      if (now === target) continue;
      this.travel[i] = target > now ? Math.min(target, now + step) : Math.max(target, now - step);
      this.pose(i);
      requestShadowMapUpdate(1);
    }
  }

  /** Lamps that sit in the bonnet lean and fly off with it; all are gone with a broken headlight */
  syncDamage(state: CarDamageState | null, carrier: (partIndex: number) => THREE.Object3D | null): void {
    const parent = (!this.fixed && state && state.status[HOOD] !== PartStatus.Attached && carrier(HOOD)) || this.body;
    this.nodes.forEach((node, i) => {
      if (node.parent !== parent) parent.add(node);
      node.visible = !state || state.status[HEADLIGHTS[i]] !== PartStatus.Detached;
    });
    // Everybody sees the same damage, so everybody sees the same lamp stuck
    const [l, r] = HEADLIGHTS.map((part) => (state ? state.health[part] : 1));
    this.jammed = Math.min(l, r) < JAM_BELOW ? (l <= r ? 0 : 1) : -1;
  }

  private pose(i: number): void {
    const t = this.travel[i];
    this.nodes[i].rotation.x = this.template.angle * (1 - t * t * (3 - 2 * t));
  }
}

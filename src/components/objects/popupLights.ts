import * as THREE from 'three';
import { CarDamageState, DAMAGE_PART_IDS, PartStatus } from '../../utils/carDamage';
import { isPopupHeadlightsOpen } from '../../utils/mx5NaCustom';
import type { DamageAttachment } from './carDamageRig';

/**
 * Pop-up headlights, shared by every car that has them: `popup` in GLB_CAR_CONFIGS names the lamp meshes
 * and the hinge. They rise when the car's lights go on (`carGroup.userData.headlightsOn`, set by
 * NightLights on every client, so other players' cars need no packet) or with the "1" key.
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

/** Nodes in the sprung body, [left, right]; no rotation = raised */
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
const HOOD = DAMAGE_PART_IDS.indexOf('hood');
const HEADLIGHTS = [DAMAGE_PART_IDS.indexOf('headlightL'), DAMAGE_PART_IDS.indexOf('headlightR')];

export class PopupLights implements DamageAttachment {
  private readonly nodes: THREE.Group[];
  /** 0 = closed, 1 = raised */
  private travel = 0;

  constructor(private readonly body: THREE.Object3D, private readonly template: PopupTemplate, paint: THREE.Material) {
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
    this.pose();
  }

  /** Every frame; `model` = any object inside the car's group */
  update(dt: number, model: THREE.Object3D): void {
    const target = carLightsOn(model) || isPopupHeadlightsOpen() ? 1 : 0;
    if (this.travel === target) return;
    const step = Math.min(dt, 0.1) / TRAVEL_TIME;
    this.travel = target > this.travel ? Math.min(1, this.travel + step) : Math.max(0, this.travel - step);
    this.pose();
  }

  /** The lamps sit in the bonnet: they lean and fly off with it, and are gone with a broken headlight */
  syncDamage(state: CarDamageState | null, carrier: (partIndex: number) => THREE.Object3D | null): void {
    const parent = (state && state.status[HOOD] !== PartStatus.Attached && carrier(HOOD)) || this.body;
    this.nodes.forEach((node, i) => {
      if (node.parent !== parent) parent.add(node);
      node.visible = !state || state.status[HEADLIGHTS[i]] !== PartStatus.Detached;
    });
  }

  private pose(): void {
    const t = this.travel;
    const angle = this.template.angle * (1 - t * t * (3 - 2 * t));
    for (const node of this.nodes) node.rotation.x = angle;
  }
}

function carLightsOn(model: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = model; o; o = o.parent) {
    if (o.userData.headlightsOn !== undefined) return o.userData.headlightsOn === true;
  }
  return false;
}

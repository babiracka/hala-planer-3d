import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getCarDamageRig, type CarDamageRig } from '../components/objects/carDamageRig';
import { hasHen } from '../barn/trabant';
import { CATALOG, type SceneObject } from '../types';
import { DAMAGE_PART_IDS, getCarDamage, PartStatus, peekCarDamage, subscribeCarDamage } from '../utils/carDamage';
import { IBL_HOLDER } from '../utils/lighting';
import { markReflectorDirty, requestShadowMapUpdate } from '../utils/renderControl';
import { engineBayOf, fitBay, henPose } from './bay';
import { engineShapes } from './geometry';
import { makeHen, moveHen } from './hen';
import type { EnginePart } from './parts';
import { engineLook, partsOf } from './spec';

/** Drawn only this near (m) */
const NEAR = 22;
const OPEN = 1.02;
const SPEED = 2.6;
/** Every part of every engine: colours are in the vertices */
const metal = new THREE.MeshStandardMaterial({ name: 'engine-parts', vertexColors: true, roughness: 0.48, metalness: 0.4, envMapIntensity: 0.7 });
function bindReflections(m: THREE.MeshStandardMaterial): void {
  const env = IBL_HOLDER.environment;
  if (m.envMap === env) return;
  if ((m.envMap === null) !== (env === null)) m.needsUpdate = true;
  m.envMap = env;
}

interface EngineBayProps {
  car: SceneObject;
  /** Parts that are not in the car */
  missing: ReadonlySet<EnginePart>;
  hoodOpen: boolean;
}

/**
 * The engine under the bonnet. Goes next to the car's model, in the same group. Nothing is mounted, built or drawn
 * while the lid is shut. The meshes carry `userData.enginePart`, so a click tells which part it hit.
 */
export const EngineBay: React.FC<EngineBayProps> = React.memo(({ car, missing, hoodOpen }) => {
  const bay = engineBayOf(car.kind);
  const lidPart = DAMAGE_PART_IDS.indexOf(bay?.rear ? 'trunk' : 'hood');
  const off = useSyncExternalStore(subscribeCarDamage, () => peekCarDamage(car.id)?.status[lidPart] === PartStatus.Detached);
  // Stays until the lid has swung shut
  const [closing, setClosing] = useState(false);
  useEffect(() => { if (hoodOpen) setClosing(true); }, [hoodOpen]);
  const shut = useCallback(() => setClosing(false), []);
  if (!bay || !(partsOf(car).length || hasHen(car)) || !(hoodOpen || off || closing)) return null;
  return <OpenBay car={car} missing={missing} hoodOpen={hoodOpen} off={off} onShut={shut} />;
});
EngineBay.displayName = 'EngineBay';

const OpenBay: React.FC<EngineBayProps & { off: boolean; onShut: () => void }> = ({ car, missing, hoodOpen, off, onShut }) => {
  const marker = useRef<THREE.Group>(null);
  const angle = useRef(0);
  const { id, kind, tuning, color } = car;
  const hen = hasHen(car);
  const shown = useRef<{ rig: CarDamageRig; group: THREE.Group; look: string; hen?: THREE.Group } | null>(null);
  const [tubPaint] = useState(() => new THREE.MeshStandardMaterial({ name: 'engine-bay', vertexColors: true, roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide, envMapIntensity: 0.3 }));
  useEffect(() => { tubPaint.color.set(color ?? CATALOG[kind].defaultColor); }, [tubPaint, color, kind]);

  const hide = useCallback(() => {
    const s = shown.current;
    if (!s) return;
    s.group.removeFromParent();
    s.rig.showBay(false);
    shown.current = null;
  }, []);

  useEffect(() => () => {
    const rig = shown.current?.rig;
    hide();
    if (rig && angle.current > 0) rig.swingLid(getCarDamage(id, kind), performance.now() / 1000, 0);
    angle.current = 0;
    requestShadowMapUpdate(1);
    markReflectorDirty();
  }, [hide, id, kind]);
  useEffect(() => () => tubPaint.dispose(), [tubPaint]);

  useFrame(({ camera }, delta) => {
    const home = marker.current?.parent;
    const rig = home ? getCarDamageRig(home, performance.now()) : null;
    if (!rig?.lid()) return;
    const now = performance.now() / 1000;
    const target = hoodOpen && !off ? OPEN : 0;
    const before = angle.current;
    angle.current = target > before ? Math.min(target, before + delta * SPEED) : Math.max(target, before - delta * SPEED);
    // Also while it stays open: a hit, a repair or another model puts the lid back
    if (angle.current > 0 || before > 0) rig.swingLid(getCarDamage(id, kind), now, angle.current);
    if (angle.current !== before) {
      requestShadowMapUpdate(1);
      markReflectorDirty();
    }
    if (angle.current === 0 && !hoodOpen && !off) { hide(); onShut(); return; }

    const a = rig.body.matrixWorld.elements;
    const b = camera.matrixWorld.elements;
    if (Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]) > NEAR) { hide(); return; }
    const look = engineLook({ kind, tuning });
    if (!look) return;
    const key = `${kind}|${hen}|${Object.values(look).join('|')}`;
    if (shown.current?.rig !== rig || shown.current.look !== key) {
      hide();
      const { tub, shapes, pose } = fitBay(rig.lid()!, look);
      const group = new THREE.Group();
      group.name = 'engine-bay';
      const add = (geometry: THREE.BufferGeometry, material: THREE.Material, matrix?: THREE.Matrix4): THREE.Mesh => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.matrixAutoUpdate = false;
        if (matrix) mesh.matrix.copy(matrix);
        mesh.receiveShadow = true;
        group.add(mesh);
        return mesh;
      };
      add(tub, tubPaint);
      let bird: THREE.Group | undefined;
      if (hen) {
        bird = makeHen();
        bird.applyMatrix4(henPose(rig.lid()!));
        group.add(bird);
      } else for (const part of partsOf(car)) add(shapes[part]!.geometry, metal, pose[part]).userData.enginePart = part;
      rig.body.add(group);
      rig.showBay(true);
      shown.current = { rig, group, look: key, hen: bird };
      markReflectorDirty();
    }
    if (shown.current!.hen) moveHen(shown.current!.hen, now);
    bindReflections(metal);
    bindReflections(tubPaint);
    for (const mesh of shown.current!.group.children) {
      const part = mesh.userData.enginePart as EnginePart | undefined;
      if (part) mesh.visible = !missing.has(part);
    }
  });
  return <group ref={marker} />;
};

/** One part lying on its own, its middle at the origin. Nothing when the car's engine has no such part */
export const EnginePartModel: React.FC<{ car: Pick<SceneObject, 'kind' | 'tuning'>; part: EnginePart }> = React.memo(({ car, part }) => {
  const look = engineLook(car);
  useFrame(() => bindReflections(metal));
  if (!look || !partsOf(car).includes(part)) return null;
  return <mesh geometry={engineShapes(look)[part]!.geometry} material={metal} dispose={null} receiveShadow castShadow userData={{ enginePart: part }} />;
});
EnginePartModel.displayName = 'EnginePartModel';

/** Size of the part (m): x and z on the floor, y up */
export function enginePartSize(car: Pick<SceneObject, 'kind' | 'tuning'>, part: EnginePart): THREE.Vector3 | null {
  const look = engineLook(car);
  return (look && engineShapes(look)[part]?.size) ?? null;
}

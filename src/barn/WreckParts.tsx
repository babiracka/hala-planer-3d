import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CATALOG, type BarnFind, type ObjectKind } from '../types';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { SPRUNG_BODY_NAME } from '../utils/sprungBody';
import { WHEEL_RIG_ROOT_NAME, type WheelRig } from '../utils/wheelRig';
import { PLACES } from './places';
import { dayText, DONE, WHEELS_ON } from './wreck';

const CHECK_MS = 300;
const timber = new THREE.MeshStandardMaterial({ color: '#6b4d2e', roughness: 1 });
const beam = new THREE.BoxGeometry(0.42, 0.11, 0.2);
const brass = new THREE.PlaneGeometry(0.34, 0.17);

function plate({ place, day }: BarnFind): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 256];
  const g = canvas.getContext('2d')!;
  const shine = g.createLinearGradient(0, 0, 512, 256);
  for (const [at, color] of [[0, '#8a6420'], [0.35, '#e6c36a'], [0.6, '#b48a35'], [1, '#e0bb60']] as const) shine.addColorStop(at, color);
  g.fillStyle = shine;
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = g.fillStyle = '#3a2708';
  g.lineWidth = 6;
  g.strokeRect(14, 14, 484, 228);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 38px Georgia, serif';
  g.fillText('ZNALEZIONY W STODOLE', 256, 62, 450);
  g.font = '700 66px Georgia, serif';
  g.fillText(PLACES[place].village, 256, 132, 450);
  g.font = '700 46px Georgia, serif';
  g.fillText(dayText(day), 256, 202, 450);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.4, metalness: 0.3 });
}

/** Blocks under a car without wheels, and the plate on one that is finished. Goes next to the car's model, in its group */
export const WreckParts: React.FC<{ kind: ObjectKind; find: BarnFind }> = React.memo(({ kind, find }) => {
  const { width, length, height } = CATALOG[kind];
  const group = useRef<THREE.Group>(null);
  const sign = useRef<THREE.Mesh>(null);
  const wheels = find.step >= WHEELS_ON;
  const done = find.step >= DONE;
  const { place, day } = find;
  const face = useMemo(() => (done ? plate({ place, step: DONE, day }) : null), [done, place, day]);
  useEffect(() => () => { face?.map?.dispose(); face?.dispose(); }, [face]);

  // The model comes when it has loaded, and again after some changes to it: look now and then
  useEffect(() => {
    const car = group.current!.parent!;
    let on: THREE.Object3D | null = null;
    /** We have them hidden. Else they are not ours: somebody may have unbolted one (assembly/) */
    let hidden = false;
    const show = (visible: boolean) => {
      if (visible && !hidden) return;
      const root = car.getObjectByName(WHEEL_RIG_ROOT_NAME);
      const rig = root?.userData.wheelRig as WheelRig | undefined;
      if (!rig || rig.wheels.every((w) => w.pivot.visible === visible)) return;
      rig.wheels.forEach((w) => { w.pivot.visible = visible; });
      hidden = !visible;
      requestShadowMapUpdate(2);
    };
    const update = () => {
      show(wheels);
      const body = car.getObjectByName(SPRUNG_BODY_NAME);
      if (!face || !sign.current || !body || on === body) return;
      // On the rear wing, wherever its sheet metal is
      car.updateWorldMatrix(true, true);
      const from = car.localToWorld(new THREE.Vector3(width, height * 0.56, -length * 0.42));
      const ray = new THREE.Raycaster(from, new THREE.Vector3(-1, 0, 0).transformDirection(car.matrixWorld), 0, width);
      const hit = ray.intersectObject(body, true).find((h) => h.face);
      if (!hit) return;
      on = body;
      const out = hit.face!.normal.clone().transformDirection(hit.object.matrixWorld);
      const back = new THREE.Matrix4().copy(car.matrixWorld).invert();
      const normal = out.transformDirection(back);
      if (normal.x < 0) normal.negate();
      sign.current.position.copy(car.worldToLocal(hit.point)).addScaledVector(normal, 0.012);
      sign.current.lookAt(car.localToWorld(sign.current.position.clone().add(normal)));
      sign.current.visible = true;
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => { window.clearInterval(timer); show(true); };
  }, [wheels, face, width, length, height]);

  return (
    <group ref={group}>
      {!wheels && [-1, 1].flatMap((sx) => [-0.24, 0.22].flatMap((k) => [0, 1].map((i) => (
        <mesh key={`${sx}${k}${i}`} geometry={beam} material={timber} castShadow
          position={[sx * width * 0.36, 0.055 + i * 0.11, length * k]} rotation={[0, i * Math.PI / 2, 0]} />
      ))))}
      {face && <mesh ref={sign} geometry={brass} material={face} visible={false} />}
    </group>
  );
});
WreckParts.displayName = 'WreckParts';

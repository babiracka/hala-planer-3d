import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CATALOG, type SceneObject } from '../../types';
import { leaksOil } from '../../utils/carDamage';
import type { DriftFxFrameData } from '../../utils/driftPhysics';
import { getGroundY } from '../../utils/geometry';
import type { RemoteCarLiveState } from '../../utils/multiplayer';
import { dripOil, dryOil, forgetDrips, MAX_STAINS, stains } from '../../utils/oil';
import { renderOrigin } from '../../utils/renderOrigin';

const DRAW_EVERY = 0.2;
/** Drawn a little larger than it is slippery: the rim of the blot is thin */
const RIM = 1.15;

/** A blot with an uneven rim, dark in the middle */
function blot(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.filter = 'blur(2px)';
  g.fillStyle = '#fff';
  g.beginPath();
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const r = 50 + 5 * Math.sin(a * 3 + 1) + 4 * Math.sin(a * 5) + 3 * Math.sin(a * 9 + 2);
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  g.fill();
  return new THREE.CanvasTexture(canvas);
}

interface Props {
  objects: SceneObject[];
  drivingCarId: string | null;
  fxRef: React.MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
}

/** Lays and draws the oil of leaking cars (utils/oil.ts) */
export const OilStains: React.FC<Props> = React.memo(({ objects, drivingCarId, fxRef, remoteCarStatesRef }) => {
  const { mesh, dispose } = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const map = blot();
    const material = new THREE.MeshStandardMaterial({
      color: '#07080a', alphaMap: map, transparent: true, opacity: 0.86, roughness: 0.12, metalness: 0.35, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    const m = new THREE.InstancedMesh(geometry, material, MAX_STAINS);
    m.count = 0;
    m.frustumCulled = false;
    m.receiveShadow = true;
    return { mesh: m, dispose: () => [geometry, map, material, m].forEach((d) => d.dispose()) };
  }, []);
  useEffect(() => dispose, [dispose]);

  const wait = useRef(0);
  const leaking = useRef(new Set<string>());
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const now = leaking.current;
    now.clear();
    for (const o of objects) {
      if (!leaksOil(o.id)) continue;
      now.add(o.id);
      const { length } = CATALOG[o.kind];
      const fx = fxRef.current;
      const remote = remoteCarStatesRef?.current.get(o.id);
      if (o.id === drivingCarId) { if (fx.active && !fx.airborne) dripOil(o.id, fx.carX, fx.carZ, fx.rotY, length, fx.speed, dt); }
      else if (remote) dripOil(o.id, remote.interpX, remote.interpZ, remote.interpRotY, length, remote.speed, dt);
      else dripOil(o.id, o.x, o.z, o.rotationY, length, 0, dt);
    }
    forgetDrips(now);
    dryOil();

    const moved = mesh.position.x !== renderOrigin.x || mesh.position.z !== renderOrigin.z;
    if (!stains.length && !mesh.count) return;
    if ((wait.current -= dt) > 0 && !moved) return;
    wait.current = DRAW_EVERY;
    mesh.position.set(renderOrigin.x, 0, renderOrigin.z);
    stains.forEach((o, i) => {
      // Lying on the slope, not flat
      _up.set(getGroundY(o.x - 0.5, o.z, o.y) - getGroundY(o.x + 0.5, o.z, o.y), 1, getGroundY(o.x, o.z - 0.5, o.y) - getGroundY(o.x, o.z + 0.5, o.y)).normalize();
      _at.set(o.x - renderOrigin.x, o.y + 0.018 + (i % 8) * 0.0006, o.z - renderOrigin.z);
      _turn.setFromUnitVectors(_y, _up).multiply(_spin.setFromAxisAngle(_y, o.turn));
      mesh.setMatrixAt(i, _matrix.compose(_at, _turn, _size.setScalar(o.r * RIM)));
    });
    mesh.count = stains.length;
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={mesh} />;
});

const _y = new THREE.Vector3(0, 1, 0);
const [_up, _at, _size] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const [_turn, _spin] = [new THREE.Quaternion(), new THREE.Quaternion()];
const _matrix = new THREE.Matrix4();

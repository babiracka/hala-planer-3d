import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getGroundY } from '../utils/geometry';
import { forEachAlarm } from './catTheft';

const CARS = 3;
const LAMP_HEIGHT = 0.68;

/** The indicators of cars whose alarm is on: an orange lamp at every corner */
export function AlarmLights() {
  const { lamps, dispose } = useMemo(() => {
    const geometry = new THREE.SphereGeometry(0.11, 10, 8);
    const material = new THREE.MeshBasicMaterial({ color: '#ff9a1f', toneMapped: false });
    const mesh = new THREE.InstancedMesh(geometry, material, CARS * 4);
    mesh.count = 0;
    mesh.visible = mesh.frustumCulled = false;
    return { lamps: mesh, dispose: () => [geometry, material, mesh].forEach((d) => d.dispose()) };
  }, []);
  useEffect(() => dispose, [dispose]);

  useFrame(() => {
    let n = 0;
    if (performance.now() % 700 < 350) {
      forEachAlarm((a) => {
        if (n >= CARS * 4) return;
        // Around the first car, so the numbers stay small far from the hall
        if (!n) lamps.position.set(a.x, getGroundY(a.x, a.z) + LAMP_HEIGHT, a.z);
        const [s, c] = [Math.sin(a.rotY), Math.cos(a.rotY)];
        for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const [lx, lz] = [i * (a.width / 2 - 0.12), j * (a.length / 2 - 0.08)];
          const [x, z] = [a.x + lx * c + lz * s, a.z - lx * s + lz * c];
          at.makeTranslation(x - lamps.position.x, getGroundY(x, z) + LAMP_HEIGHT - lamps.position.y, z - lamps.position.z);
          lamps.setMatrixAt(n++, at);
        }
      });
    }
    lamps.visible = n > 0;
    if (!n) return;
    lamps.count = n;
    lamps.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={lamps} />;
}
const at = new THREE.Matrix4();

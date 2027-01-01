import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { type Trail, trailAt, TRAIL_HALF, trailFacts, TRAILS } from '../../offroad/trails';
import { getGroundY } from '../../utils/geometry';
import { getSurfaceAt, Surface } from '../../utils/surfaces';

const REACH = 260;
const MOVE = 30;
/** Ground comes in with its tiles: looked at again this often (s) */
const AGAIN_S = 4;
const GAP = 22;
const HEIGHT = 1.15;
const MAX = 200;
const NO_STAKE = new Set([Surface.Asphalt, Surface.Setts, Surface.Concrete, Surface.Paving, Surface.Water]);

const spots = TRAILS.map((t) => Array.from({ length: Math.floor(t.length / GAP) }, (_, i) => {
  const p = trailAt(t, i * GAP);
  return [-1, 1].map((side) => ({ x: p.x - p.dz * side * (TRAIL_HALF + 0.7), z: p.z + p.dx * side * (TRAIL_HALF + 0.7) }));
}).flat());

/** Stakes with orange tops along the off-road trails nearby, and a board at each start */
export const TrailMarks: React.FC = React.memo(() => {
  const group = useRef<THREE.Group>(null);
  const [stakes, tops] = useMemo(() => [['#8a6a45', 0.07, HEIGHT, HEIGHT / 2], ['#ff6a13', 0.085, 0.3, HEIGHT - 0.1]].map(([color, width, height, y]) => {
    const box = new THREE.BoxGeometry(width as number, height as number, width as number).translate(0, y as number, 0);
    const m = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: color as string }), MAX);
    m.count = 0;
    m.frustumCulled = false;
    m.raycast = () => undefined;
    return m;
  }), []);
  useEffect(() => () => [stakes, tops].forEach((m) => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }), [stakes, tops]);
  const last = useRef({ x: NaN, z: NaN, at: 0 });

  useFrame(({ camera, clock }) => {
    const { x, z } = camera.position;
    const l = last.current;
    if (Math.hypot(x - l.x, z - l.z) < MOVE && clock.elapsedTime - l.at < AGAIN_S) return;
    last.current = { x, z, at: clock.elapsedTime };
    const matrix = new THREE.Matrix4();
    let n = 0;
    for (const s of spots) for (const p of s) {
      if (n === MAX || Math.abs(p.x - x) > REACH || Math.abs(p.z - z) > REACH || NO_STAKE.has(getSurfaceAt(p.x, p.z))) continue;
      matrix.setPosition(p.x - x, getGroundY(p.x, p.z), p.z - z);
      stakes.setMatrixAt(n, matrix);
      tops.setMatrixAt(n++, matrix);
    }
    group.current?.position.set(x, 0, z);
    for (const m of [stakes, tops]) { m.count = n; m.instanceMatrix.needsUpdate = true; }
  });

  return (
    <>
      <group ref={group}><primitive object={stakes} /><primitive object={tops} /></group>
      {TRAILS.map((t) => <StartBoard key={t.id} trail={t} />)}
    </>
  );
});

function StartBoard({ trail }: { trail: Trail }) {
  const ref = useRef<THREE.Group>(null);
  const { x, z, yaw } = useMemo(() => {
    const p = trailAt(trail, trail.run);
    const side = TRAIL_HALF + 1.9;
    return { x: p.x - p.dz * side, z: p.z + p.dx * side, yaw: Math.atan2(-p.dx, -p.dz) };
  }, [trail]);
  const map = useMemo(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [512, 256];
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#5b4026';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#ff6a13';
    ctx.lineWidth = 14;
    ctx.strokeRect(12, 12, 488, 232);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb27d';
    ctx.font = '600 34px sans-serif';
    ctx.fillText('TRASA TERENOWA', 256, 70);
    ctx.fillStyle = '#fff6ea';
    ctx.font = '800 64px sans-serif';
    ctx.fillText(trail.name, 256, 145, 450);
    ctx.font = '500 36px sans-serif';
    ctx.fillText(trailFacts(trail), 256, 205, 450);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, [trail]);
  useEffect(() => () => map.dispose(), [map]);
  const next = useRef(0);
  useFrame(({ clock, camera }) => {
    const g = ref.current;
    if (!g || clock.elapsedTime < next.current) return;
    next.current = clock.elapsedTime + 1;
    g.visible = Math.hypot(camera.position.x - x, camera.position.z - z) < 500;
    if (g.visible) g.position.y = getGroundY(x, z);
  });
  return (
    <group ref={ref} position={[x, 0, z]} rotation-y={yaw} visible={false}>
      {[-0.95, 0.95].map((sx) => (
        <mesh key={sx} position={[sx, 1, -0.06]}>
          <boxGeometry args={[0.1, 2.4, 0.1]} />
          <meshLambertMaterial color="#6d5032" />
        </mesh>
      ))}
      <mesh position={[0, 1.65, 0]}>
        <planeGeometry args={[2.2, 1.1]} />
        <meshLambertMaterial map={map} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

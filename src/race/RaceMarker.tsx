import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getGroundY } from '../utils/geometry';
import { GATE_RADIUS, isRally, nextTarget, STAGE_RADIUS, targetCount } from './engine';
import { useRace, type RaceStore } from './RaceStore';

/** Half of a line across a mountain road (m) */
const RALLY_LINE = 4.5;
const ignoreRaycast = () => null;

export function RaceMarker({ store, peerId, carId }: { store: RaceStore; peerId: string; carId: string }) {
  const { state } = useRace(store);
  if (!state || state.phase === 'finished') return null;
  const me = state.drivers.find(d => d.peerId === peerId && d.carId === carId);
  if (!me || (me.status !== 'joined' && me.status !== 'racing')) return null;

  const { route } = state;
  const staging = state.phase === 'lobby' || state.phase === 'service';
  const finish = !staging && me.passed + 1 === targetCount(route);
  const target = staging ? route.points[0] : me.dragFinish ?? nextTarget(route, me.passed);
  const [a, b] = route.points;
  if (isRally(route)) {
    // The road shows the way: only lines at both ends, and the gate that was missed by leaving the road
    if (!finish && !staging && me.passed > 0) return null;
    const [from, to] = finish ? route.points.slice(-2) : [a, b];
    const line = finish ? to : a;
    return (
      <Gate x={line.x} z={line.z} radius={RALLY_LINE} lane={Math.atan2(to.x - from.x, to.z - from.z)}
        label={finish ? 'META' : 'START'} color={finish ? '#ffcd49' : '#54f1a6'} />
    );
  }
  const number = (me.passed + 1) % route.points.length;
  return (
    <Gate
      x={target.x}
      z={target.z}
      radius={staging ? STAGE_RADIUS : GATE_RADIUS}
      lane={me.dragFinish && !staging ? Math.atan2(b.x - a.x, b.z - a.z) : null}
      label={staging ? 'START' : finish ? 'META' : number ? `PUNKT ${number}` : 'OKRĄŻENIE'}
      color={staging ? '#54f1a6' : finish ? '#ffcd49' : '#50deff'}
    />
  );
}

function makeSign(label: string, color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#09182be6';
  ctx.strokeStyle = color;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(6, 6, 372, 96, 27);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.font = '900 56px sans-serif';
  ctx.fillText(label, 192, 74, 340);
  ctx.beginPath();
  ctx.moveTo(143, 115);
  ctx.lineTo(192, 155);
  ctx.lineTo(241, 115);
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface GateProps {
  x: number;
  z: number;
  radius: number;
  lane: number | null;
  label: string;
  color: string;
}

// Keep telemetry updates out of the scene graph until the target changes.
export const Gate = memo(function Gate({ x, z, radius, lane, label, color }: GateProps) {
  const sign = useMemo(() => makeSign(label, color), [label, color]);
  useEffect(() => () => sign.dispose(), [sign]);
  const sprite = useRef<THREE.Sprite>(null);
  const ribbon = useRef<THREE.PlaneGeometry>(null);
  const segments = lane === null ? 80 : 24;
  const refresh = useRef(0);
  useLayoutEffect(() => { refresh.current = 0; }, [x, z, radius, lane]);

  useFrame(({ camera, clock }) => {
    const badge = sprite.current;
    const geometry = ribbon.current;
    if (!badge || !geometry) return;
    // Tiles can stream in after the checkpoint was announced. Follow slopes along the boundary.
    if (clock.elapsedTime >= refresh.current) {
      refresh.current = clock.elapsedTime + 0.5;
      const pos = geometry.attributes.position;
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const angle = lane ?? t * Math.PI * 2;
        // A drag finish spans the lane perpendicular to the route. Other gates use circular entry.
        const r = lane === null ? radius : radius * (2 * t - 1);
        const dx = Math.cos(angle) * r;
        const dz = -Math.sin(angle) * r;
        const y = getGroundY(x + dx, z + dz);
        const end = lane !== null && (i === 0 || i === segments);
        pos.setXYZ(i, dx, y + (end ? 4 : 0.42), dz);
        pos.setXYZ(i + segments + 1, dx, y + 0.04, dz);
      }
      pos.needsUpdate = true;
      geometry.computeBoundingSphere();
      badge.position.y = getGroundY(x, z) + 4;
    }
    const distance = Math.hypot(camera.position.x - x, camera.position.z - z);
    const height = distance * 0.064;
    badge.scale.set(height * 2.4, height, 1);
    badge.visible = distance > 5;
  });

  return (
    <group position={[x, 0, z]}>
      <mesh raycast={ignoreRaycast}>
        <planeGeometry ref={ribbon} args={[1, 1, segments, 1]} />
        <meshBasicMaterial
          color={color} side={THREE.DoubleSide} transparent opacity={0.75}
          toneMapped={false} depthWrite={false} fog={false}
        />
      </mesh>
      <sprite ref={sprite} center-y={0} renderOrder={20} raycast={ignoreRaycast}>
        <spriteMaterial map={sign} transparent depthTest={false} depthWrite={false} toneMapped={false} fog={false} />
      </sprite>
    </group>
  );
});

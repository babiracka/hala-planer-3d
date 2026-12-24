import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { EXAM_SIGN } from './route';

const SEEN = 400;

function paint(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1550a8';
  ctx.fillRect(0, 0, 256, 320);
  ctx.strokeStyle = ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 236, 300);
  ctx.textAlign = 'center';
  ctx.font = '900 190px system-ui, sans-serif';
  ctx.fillText('L', 128, 190);
  ctx.font = '800 50px system-ui, sans-serif';
  ctx.fillText('WORD', 128, 252);
  ctx.font = '700 28px system-ui, sans-serif';
  ctx.fillText('EGZAMIN', 128, 290);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** The board at the test centre, where the exam starts; it faces whoever comes down the street */
export function ExamSign() {
  const map = useMemo(paint, []);
  useEffect(() => () => map.dispose(), [map]);
  const group = useRef<THREE.Group>(null);
  const next = useRef(0);
  useFrame(({ clock }) => {
    if (!group.current || clock.elapsedTime < next.current) return;
    next.current = clock.elapsedTime + 0.5;
    group.current.visible = Math.hypot(localPlayerPose.x - EXAM_SIGN.x, localPlayerPose.z - EXAM_SIGN.z) < SEEN;
    // The tile under it may come later
    if (group.current.visible) group.current.position.y = getGroundY(EXAM_SIGN.x, EXAM_SIGN.z);
  });
  return (
    <group ref={group} visible={false} position={[EXAM_SIGN.x, 0, EXAM_SIGN.z]} rotation-y={EXAM_SIGN.yaw + Math.PI}>
      <mesh position={[0, 1.6, -0.06]}>
        <boxGeometry args={[0.09, 3.6, 0.09]} />
        <meshStandardMaterial color="#8b9199" roughness={0.6} metalness={0.4} />
      </mesh>
      <mesh position={[0, 2.7, -0.02]}>
        <boxGeometry args={[1.24, 1.54, 0.04]} />
        <meshStandardMaterial color="#8b9199" roughness={0.7} />
      </mesh>
      <mesh position={[0, 2.7, 0.005]}>
        <planeGeometry args={[1.2, 1.5]} />
        <meshBasicMaterial map={map} toneMapped={false} />
      </mesh>
    </group>
  );
}

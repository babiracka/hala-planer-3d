import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ENV } from '../utils/envState';

/** Wall clock with a cartoon portrait of John Paul II. Hands follow the in-game clock. */

const RADIUS = 0.38;
const TEX = 512;

/** The head sits below the hub so the hands don't cover it at the default 12:00 */
function drawFace(ctx: CanvasRenderingContext2D) {
  const C = TEX / 2;
  const ellipse = (x: number, y: number, rx: number, ry: number, fill: string, rot = 0) => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const curve = (x1: number, y1: number, cx: number, cy: number, x2: number, y2: number, width: number, color: string) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.stroke();
  };

  // Dial background
  const bg = ctx.createRadialGradient(C, C, 40, C, C, C);
  bg.addColorStop(0, '#fff9e8');
  bg.addColorStop(1, '#f1dfae');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, TEX, TEX);

  // White cassock with shoulder cape and collar
  ctx.beginPath();
  ctx.moveTo(78, TEX);
  ctx.quadraticCurveTo(100, 432, 200, 414);
  ctx.lineTo(312, 414);
  ctx.quadraticCurveTo(412, 432, 434, TEX);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#b8bfca';
  ctx.stroke();
  curve(132, TEX - 34, C, 452, 380, TEX - 34, 4, '#cbd1da');
  curve(204, 420, C, 452, 308, 420, 8, '#d5dae2');

  // Pectoral cross on a gold chain
  curve(208, 430, 228, 470, C, 472, 4, '#c9971f');
  curve(304, 430, 284, 470, C, 472, 4, '#c9971f');
  ctx.fillStyle = '#d4a52a';
  ctx.fillRect(C - 6, 466, 12, 40);
  ctx.fillRect(C - 17, 476, 34, 11);

  // Ears, head
  ellipse(C - 84, 346, 15, 24, '#eeb996');
  ellipse(C + 84, 346, 15, 24, '#eeb996');
  ellipse(C, 340, 84, 96, '#f5c9a8');

  // White hair at the temples
  for (const s of [-1, 1]) {
    ellipse(C + s * 78, 306, 17, 30, '#e9ecf1', s * 0.25);
    ellipse(C + s * 84, 328, 11, 19, '#dfe3ea', s * 0.1);
    ellipse(C + s * 64, 281, 22, 15, '#eef0f4', s * 0.6);
  }

  // White zucchetto
  ctx.beginPath();
  ctx.ellipse(C, 278, 66, 40, 0, Math.PI, Math.PI * 2);
  ctx.quadraticCurveTo(C, 262, C - 66, 278);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#aeb6c3';
  ctx.stroke();

  // Brows and smiling eyes
  for (const s of [-1, 1]) {
    curve(C + s * 52, 318, C + s * 33, 306, C + s * 14, 317, 7, '#cfd4dc');
    ellipse(C + s * 32, 334, 7, 8, '#3f5c7a');
    ellipse(C + s * 32 + 2, 331, 2.5, 2.5, '#ffffff');
    curve(C + s * 46, 334, C + s * 32, 320, C + s * 18, 334, 4, '#a9735a');
    curve(C + s * 52, 336, C + s * 60, 338, C + s * 64, 345, 3, '#d29a7c');
    // Rosy cheeks and laugh lines
    ellipse(C + s * 48, 370, 19, 13, 'rgba(226,112,100,0.28)');
    curve(C + s * 24, 366, C + s * 40, 382, C + s * 40, 398, 3, '#d29a7c');
  }

  // Nose and gentle smile
  curve(C - 4, 332, C - 8, 356, C - 16, 369, 4, '#cf9273');
  curve(C - 16, 369, C, 380, C + 15, 369, 4, '#cf9273');
  curve(C - 34, 394, C, 420, C + 34, 394, 6, '#a35a4c');

  // Numerals and ticks (6 is left out, the portrait sits there)
  ctx.fillStyle = '#4a3410';
  ctx.font = '900 52px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('12', C, 62);
  ctx.fillText('3', TEX - 54, C);
  ctx.fillText('9', 54, C);
  ctx.strokeStyle = '#6b4e16';
  ctx.lineCap = 'round';
  for (const i of [1, 2, 4, 5, 7, 8, 10, 11]) {
    const a = (i / 12) * Math.PI * 2;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(C + Math.sin(a) * 212, C - Math.cos(a) * 212);
    ctx.lineTo(C + Math.sin(a) * 236, C - Math.cos(a) * 236);
    ctx.stroke();
  }
}

export const PopeClock: React.FC<{ position: [number, number, number]; rotationY: number }> = React.memo(
  ({ position, rotationY }) => {
    const hourRef = useRef<THREE.Group>(null);
    const minuteRef = useRef<THREE.Group>(null);

    const faceTex = useMemo(() => {
      const canvas = document.createElement('canvas');
      canvas.width = TEX;
      canvas.height = TEX;
      drawFace(canvas.getContext('2d')!);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    }, []);

    useFrame(() => {
      const h = ENV.hour;
      if (hourRef.current) hourRef.current.rotation.z = -((h % 12) / 12) * Math.PI * 2;
      if (minuteRef.current) minuteRef.current.rotation.z = -(h % 1) * Math.PI * 2;
    });

    return (
      <group position={position} rotation={[0, rotationY, 0]}>
        {/* Case, dial, golden frame */}
        <mesh position={[0, 0, 0.02]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[RADIUS, RADIUS, 0.04, 48]} />
          <meshStandardMaterial color="#8a6a1f" metalness={0.6} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0, 0.042]}>
          <circleGeometry args={[RADIUS, 48]} />
          <meshStandardMaterial map={faceTex} roughness={0.6} />
        </mesh>
        <mesh position={[0, 0, 0.042]}>
          <torusGeometry args={[RADIUS, 0.03, 12, 56]} />
          <meshStandardMaterial color="#e0b23c" metalness={0.75} roughness={0.28} />
        </mesh>

        {/* Hands pivot at the dial centre */}
        <group ref={hourRef} position={[0, 0, 0.052]}>
          <mesh position={[0, RADIUS * 0.21, 0]}>
            <boxGeometry args={[0.022, RADIUS * 0.46, 0.004]} />
            <meshStandardMaterial color="#1f2937" roughness={0.5} />
          </mesh>
        </group>
        <group ref={minuteRef} position={[0, 0, 0.06]}>
          <mesh position={[0, RADIUS * 0.32, 0]}>
            <boxGeometry args={[0.012, RADIUS * 0.7, 0.004]} />
            <meshStandardMaterial color="#1f2937" roughness={0.5} />
          </mesh>
        </group>
        <mesh position={[0, 0, 0.066]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 0.012, 20]} />
          <meshStandardMaterial color="#e0b23c" metalness={0.75} roughness={0.3} />
        </mesh>
      </group>
    );
  }
);

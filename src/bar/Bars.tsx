import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, neonText, WallDoors, type DoorLook } from '../city/WallDoors';
import { BARS } from './places';

/** Doors of the bars: green wood, a warm window on either side and a sign with an eight ball and a dartboard */
const LOOK: DoorLook = {
  door: () => mergeGeometries([
    box('#17382c', 3.4, 3.6, 0.16, 0, 1.5, 0.06),
    box('#0d2019', 1.12, 2.7, 0.1, 0, 1.15, 0.13),
    box('#6b3f1f', 0.96, 2.6, 0.1, 0, 1.12, 0.17),
    box('#e0b45c', 0.06, 0.5, 0.08, 0.36, 1.1, 0.25),
    ...[-1, 1].flatMap((s) => [
      box('#0d2019', 0.92, 1.5, 0.08, s * 1.12, 1.65, 0.12),
      box('#e0b45c', 0.92, 0.06, 0.06, s * 1.12, 1.65, 0.2),
      box('#e0b45c', 0.05, 1.5, 0.06, s * 1.12, 1.65, 0.2),
    ]),
    box('#2b2f33', 1.5, 0.4, 0.9, 0, -0.17, 0.6),
    box('#0f2a20', 3.5, 0.16, 1, 0, 3.2, 0.5),
  ]),
  bulbs: () => mergeGeometries([
    ...[-1, 1].map((s) => new THREE.BoxGeometry(0.8, 1.38, 0.04).translate(s * 1.12, 1.65, 0.16)),
    new THREE.BoxGeometry(0.5, 0.5, 0.04).translate(0, 1.85, 0.22),
    new THREE.BoxGeometry(2.8, 0.03, 0.12).translate(0, 3.1, 0.8),
  ]),
  sign: (name) => {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#081510';
    ctx.fillRect(0, 0, 768, 256);
    const disc = (x: number, r: number, color: string) => {
      ctx.beginPath();
      ctx.arc(x, 66, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    };
    disc(92, 46, '#f4f1e6');
    disc(92, 42, '#15181a');
    disc(92, 22, '#f4f1e6');
    ctx.fillStyle = '#15181a';
    ctx.font = '800 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('8', 92, 68);
    ['#f4f1e6', '#c4213b', '#f4f1e6', '#1d8a55', '#f4f1e6', '#c4213b'].forEach((c, i) => disc(676, 46 - i * 8, c));
    neonText(ctx, 'BILARD I RZUTKI', 70, 56, '#ffc04d');
    neonText(ctx, name, 182, 100, '#4dffa6');
    return canvas;
  },
  back: '#17382c',
};

export const Bars = () => <WallDoors places={BARS} look={LOOK} />;

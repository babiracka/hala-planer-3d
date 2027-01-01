import * as THREE from 'three';
import { painted } from './trafficModels';

/** Small pieces the trams and trains are put together from */
export type Geo = THREE.BufferGeometry;
export const GLASS = '#1a232b';
export const DARK = '#202326';
export const GREY = '#8a9096';

/** How strongly the lights inside shine through after dark */
export const lit = (g: Geo, k: number): Geo => {
  g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(k), 1));
  return g;
};
export const box = (w: number, h: number, l: number, x: number, y: number, z: number, color: string): Geo => painted(new THREE.BoxGeometry(w, h, l).translate(x, y + h / 2, z), color);
export const wheels = (r: number, gauge: number, at: number[]): Geo[] => at.map((z) => painted(new THREE.CylinderGeometry(r, r, gauge, 10).rotateZ(Math.PI / 2).translate(0, r, z), '#1b1c1e'));
export const span = (from: number, to: number, step: number): number[] => {
  const n = Math.max(1, Math.round((to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
};

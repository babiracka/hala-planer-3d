import * as THREE from 'three';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { fittingType, type Fitting } from './fitting';

const WHITE = '#eef1f4';
const LIGHT = '#cfd6dd';
const STEEL = '#aab4be';
const DARK = '#2b3038';
const RED = '#d3202a';
const FLAT = Math.PI / 2;

/** One mesh with colours in its vertices. Wall ones stand with their back at Z = 0 and face +Z, ceiling ones hang down from Y = 0 */
export function buildFittingGeometry(fitting: Pick<Fitting, 'type' | 'duct'>): THREE.BufferGeometry {
  const { shape, w, h, d, count = 1 } = fittingType(fitting);
  const b = new MergedGeometryBuilder();
  const slats = (n: number, tilt: number) => {
    for (let i = 0; i < n; i++) b.addBox(w - 0.05, 0.012, d * 0.7, 0, -h / 2 + ((i + 1) * h) / (n + 1), d * 0.6, LIGHT, tilt);
  };
  const frame = (depth: number, color: string) => {
    b.addBox(w, 0.025, depth, 0, h / 2 - 0.0125, depth / 2, color);
    b.addBox(w, 0.025, depth, 0, -h / 2 + 0.0125, depth / 2, color);
    b.addBox(0.025, h, depth, w / 2 - 0.0125, 0, depth / 2, color);
    b.addBox(0.025, h, depth, -w / 2 + 0.0125, 0, depth / 2, color);
  };

  switch (shape) {
    case 'diffuser':
      b.addCylinder(w * 0.27, w * 0.27, 0.05, 20, 0, -0.025, 0, STEEL);
      b.addCylinder(w * 0.3, w / 2, 0.03, 28, 0, -0.045, 0, WHITE);
      b.addCylinder(w * 0.36, w * 0.36, 0.006, 28, 0, -0.063, 0, DARK);
      b.addCylinder(w * 0.2, w * 0.3, 0.02, 28, 0, -0.072, 0, WHITE);
      break;
    case 'grille':
      b.addBox(w - 0.02, h - 0.02, 0.006, 0, 0, 0.003, DARK);
      frame(d, WHITE);
      slats(5, 0.5);
      break;
    case 'louvre':
      b.addBox(w - 0.02, h - 0.02, 0.01, 0, 0, 0.005, DARK);
      frame(d, STEEL);
      slats(7, 0.7);
      break;
    case 'ductFan': {
      const r = (fitting.duct ?? w) / 2;
      b.addCylinder(r + 0.05, r + 0.05, d * 0.6, 24, 0, 0, 0, '#3d6f9e', FLAT);
      for (const s of [-1, 1]) {
        b.addCylinder(r + 0.02, r + 0.02, d * 0.2, 24, 0, 0, s * d * 0.4, LIGHT, FLAT);
        b.addCylinder(r + 0.065, r + 0.065, 0.015, 24, 0, 0, s * d * 0.3, DARK, FLAT);
      }
      b.addBox(0.1, 0.05, 0.12, 0, r + 0.07, 0, DARK);
      break;
    }
    case 'wallFan': {
      const r = w / 2 - 0.04;
      frame(d, STEEL);
      b.addBox(w - 0.04, h - 0.04, 0.01, 0, 0, 0.005, DARK);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        b.addBox(r * 0.8, 0.09, 0.008, Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, d * 0.5, LIGHT, 0, 0, a);
      }
      b.addCylinder(0.055, 0.055, 0.08, 16, 0, 0, d * 0.5, '#3d6f9e', FLAT);
      for (const k of [-2, -1, 0, 1, 2]) {
        b.addBox(w - 0.04, 0.005, 0.005, 0, (k * h) / 6, d, STEEL);
        b.addBox(0.005, h - 0.04, 0.005, (k * w) / 6, 0, d, STEEL);
      }
      break;
    }
    case 'ceilingFan':
      b.addCylinder(0.07, 0.05, 0.05, 16, 0, -0.025, 0, WHITE);
      b.addCylinder(0.014, 0.014, h - 0.1, 8, 0, -(h - 0.1) / 2, 0, LIGHT);
      b.addCylinder(0.1, 0.1, 0.11, 20, 0, -h + 0.055, 0, WHITE);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        b.addBox(w / 2 - 0.08, 0.012, 0.13, Math.cos(a) * (w / 4 + 0.04), -h + 0.05, -Math.sin(a) * (w / 4 + 0.04), LIGHT, 0, a, 0);
      }
      break;
    case 'socket':
      b.addBox(w, h, d * 0.7, 0, 0, d * 0.35, WHITE);
      for (let i = 0; i < count; i++) {
        const x = (i - (count - 1) / 2) * 0.075;
        b.addCylinder(0.03, 0.03, 0.014, 20, x, 0, d * 0.75, LIGHT, FLAT);
        b.addCylinder(0.024, 0.024, 0.004, 20, x, 0, d * 0.94, '#9aa3ac', FLAT);
        // The French kind of Polish sockets: two holes and a pin
        for (const s of [-1, 1]) b.addCylinder(0.0035, 0.0035, 0.004, 8, x + s * 0.0095, 0, d * 0.98, DARK, FLAT);
        b.addCylinder(0.003, 0.003, 0.016, 8, x, 0.011, d * 1.05, STEEL, FLAT);
      }
      break;
    case 'socket400':
      b.addBox(w, h, d * 0.55, 0, 0, d * 0.28, LIGHT);
      b.addCylinder(0.042, 0.042, 0.05, 20, 0, -0.015, d * 0.75, RED, FLAT + 0.3);
      b.addBox(0.07, 0.012, 0.05, 0, 0.035, d * 0.85, RED, 0.3);
      break;
    case 'fuses': {
      const rows = count / 12;
      b.addBox(w, h, d * 0.8, 0, 0, d * 0.4, WHITE);
      for (let row = 0; row < rows; row++) {
        const y = ((rows - 1) / 2 - row) * 0.15;
        b.addBox(0.24, 0.09, 0.006, 0, y, d * 0.8, DARK);
        for (let i = 0; i < 12; i++) {
          const x = -0.1045 + i * 0.019;
          // The first in the box: the main switch
          b.addBox(0.0165, 0.075, 0.016, x, y, d * 0.86, row === 0 && i < 3 ? '#8f9aa6' : LIGHT);
          b.addBox(0.009, 0.018, 0.012, x, y + 0.006, d * 0.96, row === 0 && i < 3 ? RED : DARK);
        }
      }
      b.addBox(0.05, 0.03, 0.002, w / 2 - 0.04, -h / 2 + 0.028, d * 0.81, '#facc15');
      break;
    }
  }
  return b.build();
}

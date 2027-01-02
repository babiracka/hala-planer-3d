import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { DOTS, type Dot } from './dots';
import { isWalled } from './places';
import { getGroups, type Group } from './store';

const ASK_MS = 120;
const LOOK_MS = 250;
/** Over the ground, for a place without a height (m) */
const OVER = 1.15;
const EYES = 1.7;
/** Width of one icon with its words, and the height of it all (px), as in interact.css */
const CELL = 84;
const HALF_H = 52;

const v = new THREE.Vector3();
const placed: Group[] = [];

function write(g: Group, show: boolean, best: boolean): void {
  const { el } = g;
  if (!el) return;
  if (show !== g.visible) { g.visible = show; el.classList.toggle('on', show); }
  if (!show) return;
  if (best !== g.best) { g.best = best; el.classList.toggle('best', best); }
  if (Math.abs(g.x - g.wx) < 0.3 && Math.abs(g.y - g.wy) < 0.3) return;
  g.wx = g.x;
  g.wy = g.y;
  el.style.transform = `translate3d(${g.x.toFixed(1)}px,${g.y.toFixed(1)}px,0) scale(${g.scale.toFixed(3)})`;
  el.style.opacity = g.alpha.toFixed(2);
}

/** One alone has room for longer words */
const halfWidth = (g: Group): number => (g.acts.length === 1 ? 75 : (g.acts.length * CELL) / 2);

/** Out of the corners with the joysticks and buttons, from under the minimap and the bars */
function keepClear(g: Group, w: number, h: number): void {
  const half = halfWidth(g);
  const clamp = (n: number, from: number, to: number): number => (from > to ? (from + to) / 2 : Math.max(from, Math.min(to, n)));
  if (w < h) {
    g.x = clamp(g.x, 58 + half, w - 74 - half);
    g.y = clamp(g.y, 160 + HALF_H, h - 210 - HALF_H);
    return;
  }
  g.y = clamp(g.y, 58 + HALF_H, h - 10 - HALF_H);
  g.x = clamp(g.x, 116 + half, w - 90 - half);
  if (g.y + HALF_H > h - 190) g.x = clamp(g.x, 190 + half, w - 200 - half);
  if (g.y - HALF_H < 144) g.x = clamp(g.x, 116 + half, w - 226 - half);
}

/** Puts the icons where their objects are on the screen: no React, and nothing drawn by the 3D scene. In world coordinates: the scene is moved to renderOrigin only while it is drawn */
export const InteractProjector: React.FC<{ gateOpen: boolean }> = ({ gateOpen }) => {
  useFrame(({ camera, size }) => {
    const groups = getGroups();
    if (!groups.length && !DOTS.some(isLit)) return;
    const now = performance.now();
    const { width: w, height: h } = size;
    const hidden = !localPlayerPose.valid || isUiModalOpen();
    const walking = localPlayerPose.mode === 'walk';
    camera.updateMatrixWorld();

    let best: Group | null = null;
    for (const g of groups) {
      g.shown = false;
      if (hidden) continue;
      const [first] = g.acts;
      if (first.live || now - g.askedAt > ASK_MS) {
        g.askedAt = now;
        g.place = typeof first.at === 'function' ? first.at() : first.at;
      }
      const p = g.place;
      if (!p) continue;
      if (p.y === undefined && !(Math.abs(p.x - g.gx) + Math.abs(p.z - g.gz) < 0.4)) {
        g.gx = p.x;
        g.gz = p.z;
        g.ground = getGroundY(p.x, p.z, localPlayerPose.y - EYES);
      }
      if (now - g.lookedAt > LOOK_MS) {
        g.lookedAt = now;
        // Only things standing about: a door or a counter lies in the wall of its house itself
        g.blocked = walking && /^(car|sofa|lift):/.test(g.key) && isWalled(p.x, p.z, gateOpen);
      }
      if (g.blocked) continue;
      v.set(p.x, p.y ?? g.ground + OVER, p.z).applyMatrix4(camera.matrixWorldInverse);
      const metres = v.length();
      if (v.z > -0.15) {
        // At the wheel one cannot just turn around: it waits at the edge
        if (walking) continue;
        g.x = v.x >= 0 ? w : 0;
        g.y = h / 2;
      } else {
        v.applyMatrix4(camera.projectionMatrix);
        g.x = ((v.x + 1) / 2) * w;
        g.y = ((1 - v.y) / 2) * h;
        if (walking && (Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.5)) continue;
      }
      g.score = (Math.hypot(g.x - w / 2, g.y - h / 2) / h + metres * 0.05) * (g.best ? 0.8 : 1);
      g.scale = Math.max(0.84, Math.min(1.05, 1.08 - metres * 0.018));
      g.alpha = Math.max(0.6, Math.min(1, 1.15 - metres * 0.03));
      g.shown = true;
      keepClear(g, w, h);
      if (!best || g.score < best.score) best = g;
    }

    // The best one keeps its place, the others make room for it
    placed.length = 0;
    if (best) placed.push(best);
    for (const g of groups) {
      if (!g.shown || g === best) continue;
      for (const other of placed) {
        const wide = halfWidth(g) + halfWidth(other);
        if (Math.abs(g.x - other.x) >= wide || Math.abs(g.y - other.y) >= HALF_H * 2) continue;
        g.x = other.x + (g.x < other.x ? -wide : wide);
        const was = g.x;
        keepClear(g, w, h);
        // No room beside it
        if (Math.abs(g.x - was) > 1) {
          g.y = other.y + (other.y > h / 2 ? -2 : 2) * HALF_H;
          keepClear(g, w, h);
        }
      }
      placed.push(g);
    }
    for (const g of groups) write(g, g.shown, g === best);

    for (const d of DOTS) {
      let show = d.on && !hidden && walking;
      if (show) {
        v.set(d.x, d.y, d.z).applyMatrix4(camera.matrixWorldInverse);
        const metres = v.length();
        show = v.z < -0.15;
        v.applyMatrix4(camera.projectionMatrix);
        const [x, y] = [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
        // Not among the buttons down both sides
        show = show && x > 70 && x < w - 84 && y > 60 && y < h - 10 && (y > 144 || x < w - 226);
        if (show && d.el) {
          d.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
          d.el.style.opacity = Math.max(0, Math.min(0.9, (d.reach - metres) / 4)).toFixed(2);
        }
      }
      if (show !== d.visible) { d.visible = show; d.el?.classList.toggle('on', show); }
    }
  });
  return null;
};
const isLit = (d: Dot): boolean => d.on || d.visible;

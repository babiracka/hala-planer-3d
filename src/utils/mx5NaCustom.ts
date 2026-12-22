import * as THREE from 'three';
import { MergedGeometryBuilder } from './meshMerge';
import { requestShadowMapUpdate } from './renderControl';
import type { WheelRig } from './wheelRig';

// === GLOBAL POP-UP HEADLIGHTS STATE (TOGGLED BY KEY '1': CLICK ON, CLICK OFF) ===
let popupHeadlightsOpen = false;
let keyListenerAttached = false;

function ensureKeyListener(): void {
  if (keyListenerAttached || typeof window === 'undefined') return;
  keyListenerAttached = true;
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Digit1' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    popupHeadlightsOpen = !popupHeadlightsOpen;
    requestShadowMapUpdate(2);
  });
}

export function isPopupHeadlightsOpen(): boolean {
  ensureKeyListener();
  return popupHeadlightsOpen;
}

export function togglePopupHeadlights(): void {
  ensureKeyListener();
  popupHeadlightsOpen = !popupHeadlightsOpen;
  requestShadowMapUpdate(2);
}

// === CHROME / SILVER HIRAGANA "おもしろい" SIDE DECAL TEXTURE ===
let cachedOmoshiroiTex: THREE.CanvasTexture | null = null;
function getOmoshiroiSilverTexture(): THREE.CanvasTexture {
  if (cachedOmoshiroiTex) return cachedOmoshiroiTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Bright metallic silver/chrome vertical reflection gradient
  const grad = ctx.createLinearGradient(0, 18, 0, 110);
  grad.addColorStop(0.0, '#ffffff');
  grad.addColorStop(0.28, '#e8eef5');
  grad.addColorStop(0.47, '#7c8796');
  grad.addColorStop(0.54, '#ffffff');
  grad.addColorStop(0.82, '#d5dde7');
  grad.addColorStop(1.0, '#ffffff');

  ctx.font = 'bold 74px "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(10, 14, 22, 0.9)';
  ctx.strokeText('おもしろい', 256, 66);
  ctx.fillStyle = grad;
  ctx.fillText('おもしろい', 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cachedOmoshiroiTex = tex;
  return tex;
}

/**
 * Attaches the custom MX-5 NA bodykit & styling onto the normalized GLB car's sprung body:
 *  - HKS front bumper (wide rounded oval center mouth, square upper side ducts, narrow lower corner slits)
 *  - Bomex side skirts (flared deep rockers sweeping into front & rear arches + rear bumper spats + ducktail)
 *  - Silver/chrome "おもしろい" hiragana script on both sides
 *  - Silver Advan SA3R split 3-spoke wheel faces
 */
export function attachMx5NaCustomKit(
  sprung: THREE.Group,
  paintMat: THREE.MeshStandardMaterial,
  wheelRig: WheelRig | null
): void {
  const kitGroup = new THREE.Group();
  kitGroup.name = 'mx5-na-bomex-hks-kit';

  // === 1. PAINTED AERO BODYKIT (shares car's black paintMat!) ===
  const painted = new MergedGeometryBuilder({ vertexColors: false, keepUv: false });

  // --- HKS FRONT BUMPER (Z ≈ +1.68 .. +2.02, Y ≈ 0.08 .. 0.44) ---
  // Main lower HKS front valence beam across bottom lip
  painted.addBox(1.58, 0.065, 0.24, 0, 0.115, 1.91);
  // Upper bumper crease bar above the oval center mouth
  painted.addBox(1.56, 0.095, 0.26, 0, 0.405, 1.88);
  // Left & right sculpted pillars separating oval center mouth from side brake ducts
  for (const s of [-1, 1]) {
    // Inner divider pillar between center mouth and square side duct
    painted.addBox(0.11, 0.25, 0.24, s * 0.44, 0.26, 1.9);
    // Outer corner cheek wrapping smoothly into the front fender
    painted.addBox(0.14, 0.34, 0.34, s * 0.74, 0.26, 1.8);
    // Horizontal divider bar between the upper square side duct and the lower narrow corner slit (signature HKS detail!)
    painted.addBox(0.24, 0.05, 0.22, s * 0.59, 0.195, 1.9);
    // Lower side bumper winglet curving back toward the front wheel arch
    painted.addBox(0.08, 0.22, 0.36, s * 0.79, 0.19, 1.66);
  }

  // --- BOMEX SIDE SKIRTS (deep flared rockers sweeping up into front & rear wheel arches!) ---
  for (const s of [-1, 1]) {
    // Main lower flared sill blade (Z: -0.84 .. +0.86)
    painted.addBox(0.14, 0.075, 1.7, s * 0.81, 0.115, 0.01);
    // Upper recessed rocker transition hugging the lower door sill
    painted.addBox(0.09, 0.13, 1.66, s * 0.785, 0.21, 0.01);
    // Front wheel-arch flared end cap sweeping upward behind front tire
    painted.addBox(0.13, 0.28, 0.16, s * 0.81, 0.22, 0.82, undefined, -0.18, 0, 0);
    // Rear wheel-arch flared end cap sweeping upward ahead of rear tire (iconic Bomex profile!)
    painted.addBox(0.14, 0.32, 0.2, s * 0.815, 0.24, -0.79, undefined, 0.2, 0, 0);
    // Rear bumper Bomex corner spat / valance flare behind rear wheel (from pink Miata photo!)
    painted.addBox(0.11, 0.24, 0.32, s * 0.8, 0.19, -1.56, undefined, -0.14, 0, 0);
  }

  // Subtle ducktail rear trunk lip spoiler
  painted.addBox(1.32, 0.06, 0.14, 0, 0.77, -1.86, undefined, 0.32, 0, 0);

  const paintedMesh = new THREE.Mesh(painted.build(), paintMat);
  paintedMesh.receiveShadow = true;
  kitGroup.add(paintedMesh);

  // === 2. DARK RECESSED HKS BUMPER DUCTS, INTERCOOLER & TURN SIGNALS ===
  const darkTrim = new MergedGeometryBuilder();
  // Dark recessed backing behind wide oval center mouth
  darkTrim.addBox(0.78, 0.23, 0.04, 0, 0.26, 1.94, '#090b0f');
  // Recessed aluminum intercooler core inside the HKS center mouth
  darkTrim.addBox(0.68, 0.17, 0.03, 0, 0.25, 1.955, '#94a3b8');
  for (const s of [-1, 1]) {
    // Upper square side brake duct opening
    darkTrim.addBox(0.19, 0.13, 0.04, s * 0.59, 0.285, 1.95, '#090b0f');
    // Lower narrow horizontal corner air slit (exact HKS bumper detail!)
    darkTrim.addBox(0.18, 0.045, 0.04, s * 0.59, 0.145, 1.96, '#090b0f');
    // Classic NA horizontal amber/clear turn-signal lamp on upper bumper
    darkTrim.addBox(0.24, 0.055, 0.035, s * 0.55, 0.42, 1.995, '#e2e8f0');
    darkTrim.addBox(0.08, 0.05, 0.038, s * 0.63, 0.42, 1.997, '#f59e0b');
  }
  const darkMesh = new THREE.Mesh(
    darkTrim.build(),
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.45,
      metalness: 0.4,
    })
  );
  kitGroup.add(darkMesh);

  // === 3. SILVER / CHROME "おもしろい" HIRAGANA SIDE SCRIPT ON BOTH DOORS ===
  const decalTex = getOmoshiroiSilverTexture();
  const decalMat = new THREE.MeshStandardMaterial({
    map: decalTex,
    transparent: true,
    metalness: 0.94,
    roughness: 0.12,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  for (const s of [-1, 1]) {
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.32), decalMat);
    decal.position.set(s * 0.835, 0.42, 0.04);
    decal.rotation.y = s === 1 ? Math.PI / 2 : -Math.PI / 2;
    kitGroup.add(decal);
  }

  sprung.add(kitGroup);
  if (wheelRig) attachSa3rFaces(wheelRig);
}

/** Distance of the spoke face from the middle of the wheel (m) */
const SA3R_FACE_X = 0.095;

/**
 * Silver Advan SA3R split 3-spoke faces. They sit in the rim groups, so they roll, steer and follow
 * the rim size. Geometry is baked in wheel space (hub at the origin), as the tuning code reads vertices.
 */
function attachSa3rFaces(rig: WheelRig): void {
  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    metalness: 0.9,
    roughness: 0.16,
  });
  for (const wheel of rig.wheels) {
    const outDir = wheel.sideSign;
    const faceX = outDir * SA3R_FACE_X;
    const sa3r = new MergedGeometryBuilder();
    // Bright silver outer rim lip ring
    sa3r.addCylinder(0.205, 0.205, 0.022, 20, faceX, 0, 0, '#e2e8f0', 0, 0, Math.PI / 2);
    // Dark recessed inner barrel behind spokes
    sa3r.addCylinder(0.18, 0.18, 0.026, 18, faceX - outDir * 0.004, 0, 0, '#1e242c', 0, 0, Math.PI / 2);
    // Iconic Advan SA3R split 3-spoke star (3 pairs of silver spokes at 120°)
    for (let sp = 0; sp < 3; sp++) {
      const a = (sp * Math.PI * 2) / 3 + 0.25;
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);
      const rMid = 0.092;
      const perpY = -sinA * 0.022;
      const perpZ = cosA * 0.022;
      const x = faceX + outDir * 0.008;
      sa3r.addBox(0.018, 0.17, 0.024, x, cosA * rMid + perpY, sinA * rMid + perpZ, '#eef2f7', a, 0, 0);
      sa3r.addBox(0.018, 0.17, 0.024, x, cosA * rMid - perpY, sinA * rMid - perpZ, '#eef2f7', a, 0, 0);
    }
    // Silver center cap
    sa3r.addCylinder(0.042, 0.042, 0.028, 12, faceX + outDir * 0.01, 0, 0, '#cbd5e1', 0, 0, Math.PI / 2);
    wheel.rim.add(new THREE.Mesh(sa3r.build(), material));
  }
}

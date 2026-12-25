import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cityHeightAt, isCityReady } from '../city/cityWorld';
import { cityState } from '../city/CityTiles';
import { HALL_ELEVATION } from '../utils/geometry';
import { JUMPS, profile, type StuntJump } from './jumps';
import { hideStuntResult, stopStunts } from './stuntRun';

/** The ramps themselves, arrows on the run-up and a board with the name. What one drives on is in jumps.ts */
const REACH = 600;
const PIECES = 16;
/** Metres of the ramp for one chevron */
const CHEVRON = 2.4;
/** Arrows on the ground this far before the foot (m) */
const ARROWS = [5, 14, 23, 32];

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** One orange chevron pointing up on white; repeats upwards */
const chevrons = (): THREE.CanvasTexture => {
  const texture = canvasTexture(256, 256, (c) => {
    c.fillStyle = '#f4f1ea';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#f0560e';
    for (const y of [-256, 0, 256]) {
      c.beginPath();
      c.moveTo(0, y + 160); c.lineTo(128, y + 32); c.lineTo(256, y + 160); c.lineTo(256, y + 288); c.lineTo(128, y + 160); c.lineTo(0, y + 288);
      c.fill();
    }
  });
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
};

const arrow = (): THREE.CanvasTexture => canvasTexture(128, 256, (c) => {
  c.fillStyle = '#ff6a1a';
  c.beginPath();
  c.moveTo(64, 8); c.lineTo(124, 104); c.lineTo(84, 104); c.lineTo(84, 248); c.lineTo(44, 248); c.lineTo(44, 104); c.lineTo(4, 104);
  c.fill();
});

const board = (j: StuntJump): THREE.CanvasTexture => canvasTexture(512, 256, (c) => {
  c.fillStyle = '#f0560e';
  c.fillRect(0, 0, 512, 256);
  c.fillStyle = '#17181c';
  c.fillRect(12, 12, 488, 232);
  c.textAlign = 'center';
  c.fillStyle = '#ffffff';
  c.font = '800 62px system-ui, sans-serif';
  c.fillText(j.name, 256, 104, 460);
  c.fillStyle = '#ffb21a';
  c.font = '700 46px system-ui, sans-serif';
  c.fillText(`★ ${j.stars[0]} m   ★★★ ${j.stars[2]} m`, 256, 190, 460);
});

function quads(list: number[][], uv?: number[][]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(), 2));
  g.setIndex(list.flatMap((_, i) => (i % 4 ? [] : [i, i + 1, i + 2, i, i + 2, i + 3])));
  g.computeVertexNormals();
  return g;
}

/** Forward is +Z, the edge at 0, heights from the foot */
function rampGeometry(j: StuntJump): { deck: THREE.BufferGeometry; sides: THREE.BufferGeometry } {
  const [deck, uv, sides]: number[][][] = [[], [], []];
  // The banks fall away under the ramps by the rivers
  const low = j.id > 4 ? -3.5 : -0.02;
  const at = (i: number): [z: number, y: number] => [(i / PIECES - 1) * j.length, j.rise * profile(i / PIECES)];
  for (let i = 0; i < PIECES; i++) {
    const [[z0, y0], [z1, y1]] = [at(i), at(i + 1)];
    deck.push([j.half, y0, z0], [j.half, y1, z1], [-j.half, y1, z1], [-j.half, y0, z0]);
    const [a, b] = [(z0 + j.length) / CHEVRON, (z1 + j.length) / CHEVRON];
    uv.push([0, a], [0, b], [1, b], [1, a]);
    for (const x of [-j.half, j.half]) sides.push([x, low, z0], [x, low, z1], [x, y1, z1], [x, y0, z0]);
  }
  sides.push([-j.half, low, 0], [j.half, low, 0], [j.half, j.rise, 0], [-j.half, j.rise, 0]);
  return { deck: quads(deck, uv), sides: quads(sides) };
}

export function StuntRamps({ drivingCarId }: { drivingCarId: string | null }) {
  const next = useRef(0);
  const { root, all, dispose } = useMemo(() => {
    const [stripes, pointer] = [chevrons(), arrow()];
    // Seen from far away at night too
    const deckMaterial = new THREE.MeshLambertMaterial({ map: stripes, emissive: '#ffffff', emissiveMap: stripes, emissiveIntensity: 0.18, side: THREE.DoubleSide });
    const sideMaterial = new THREE.MeshLambertMaterial({ color: '#3b3f47', side: THREE.DoubleSide });
    const arrowMaterial = new THREE.MeshLambertMaterial({
      map: pointer, emissive: '#ffffff', emissiveMap: pointer, emissiveIntensity: 0.25, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const arrowShape = new THREE.PlaneGeometry(1.6, 3.2).rotateX(-Math.PI / 2).rotateY(Math.PI);
    const boardShape = new THREE.PlaneGeometry(2.6, 1.3).rotateY(Math.PI).translate(0, 2.2, 0);
    const postShape = new THREE.BoxGeometry(0.1, 1.6, 0.1).translate(0, 0.8, 0);
    const group = new THREE.Group();
    const ramps = JUMPS.map((j) => {
      const ramp = new THREE.Group();
      ramp.visible = false;
      ramp.position.set(j.x, j.foot - HALL_ELEVATION, j.z);
      ramp.rotation.y = j.yaw;
      const { deck, sides } = rampGeometry(j);
      const boardMaterial = new THREE.MeshBasicMaterial({ color: '#d8d8d8', side: THREE.DoubleSide });
      const sign = new THREE.Group();
      sign.position.set(-j.half - 1.7, 0, -j.length);
      sign.add(new THREE.Mesh(boardShape, boardMaterial), ...[-1, 1].map((e) => { const post = new THREE.Mesh(postShape, sideMaterial); post.position.set(e, 0, 0.05); return post; }));
      const arrows = ARROWS.map((d) => { const m = new THREE.Mesh(arrowShape, arrowMaterial); m.position.z = -j.length - d; return m; });
      const body = [new THREE.Mesh(deck, deckMaterial), new THREE.Mesh(sides, sideMaterial)];
      body.forEach((m) => { m.castShadow = m.receiveShadow = true; });
      ramp.add(...body, sign, ...arrows);
      group.add(ramp);
      return { j, ramp, deck, sides, boardMaterial, sign, arrows, placed: false };
    });
    return {
      root: group, all: ramps,
      dispose: () => {
        [stripes, pointer, deckMaterial, sideMaterial, arrowMaterial, arrowShape, boardShape, postShape].forEach((d) => d.dispose());
        ramps.forEach((r) => { r.deck.dispose(); r.sides.dispose(); r.boardMaterial.map?.dispose(); r.boardMaterial.dispose(); });
      },
    };
  }, []);
  useEffect(() => () => { dispose(); stopStunts(); }, [dispose]);
  useEffect(() => () => { stopStunts(); hideStuntResult(); }, [drivingCarId]);

  useFrame(({ camera }) => {
    root.visible = cityState.awake;
    const real = performance.now();
    if (!cityState.awake || real < next.current) return;
    next.current = real + 400;
    for (const r of all) {
      const { j } = r;
      const near = Math.abs(j.x - camera.position.x) < REACH && Math.abs(j.z - camera.position.z) < REACH;
      if (near && !r.placed && isCityReady(j.x, j.z, 60)) {
        const ground = (along: number, side = 0): number => {
          const [s, c] = [Math.sin(j.yaw), Math.cos(j.yaw)];
          return cityHeightAt(j.x + s * along + c * side, j.z + c * along - s * side, j.foot + 0.5) - j.foot;
        };
        for (const a of r.arrows) {
          const z = a.position.z;
          const [front, rear] = [ground(z + 1.4), ground(z - 1.4)];
          a.position.y = (front + rear) / 2 + 0.05;
          a.rotation.x = -Math.atan2(front - rear, 2.8);
        }
        r.sign.position.y = ground(r.sign.position.z, r.sign.position.x);
        r.boardMaterial.map = board(j);
        r.boardMaterial.needsUpdate = true;
        r.placed = true;
      }
      r.ramp.visible = near && r.placed;
      if (!near && r.placed) { r.placed = false; r.boardMaterial.map?.dispose(); r.boardMaterial.map = null; }
    }
  });

  return <primitive object={root} name="stunt-ramps" />;
}

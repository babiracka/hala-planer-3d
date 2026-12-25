import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityOpen } from '../city/cityWorld';
import { beep } from '../gambling/sound';
import { merged, painted } from '../traffic/trafficModels';
import { ENV } from '../utils/envState';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { oddsOf, oddsText } from './bets';
import { makeHorses, type Pose } from './horseModel';
import { FIELD, getRace, isOfficial, leftText, openRace, orderAt, raceOnCourse, raceTime, runAt, SILKS, startText } from './races';
import { BOARD, BOOTH, FINISH, FINISH_S, finishDistance, LAP, railAt, START_S, type Spot } from './track';

/** The course and its horses exist for those this near (m) */
const RADIUS = 1100;
const CHECK_MS = 500;
/** The rail comes in pieces this long: the ground under the far ones may not be there yet */
const PIECE = 60;
const POST = 4;
/** Reach below the ground: it slopes */
const DEEP = 0.6;
const LANE = 1.6;
/** Heard this far (m) */
const EARSHOT = 90;

const box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number) => painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const standing = (color: string, w: number, h: number, d: number, x: number, z: number) => box(color, w, h + DEEP, d, x, (h - DEEP) / 2, z);

function boothGeometry(): THREE.BufferGeometry {
  const { width: w, length: d } = BOOTH;
  return merged([
    standing('#f2efe6', w, 2.8, d, 0, 0),
    standing('#1f5c3d', w + 0.04, 0.9, d + 0.04, 0, 0),
    box('#1f5c3d', w + 0.6, 0.22, d + 1.8, 0, 2.86, 0.7),
    ...[-2.2, 0, 2.2].flatMap((x) => [
      box('#17202a', 1.5, 1.05, 0.05, x, 1.6, d / 2 + 0.01),
      box('#c9973a', 1.7, 0.08, 0.4, x, 1.03, d / 2 + 0.2),
    ]),
  ]);
}
const boardGeometry = (): THREE.BufferGeometry => merged([
  ...[-6.5, 6.5].map((x) => standing('#4b525b', 0.35, 3, 0.35, x, 0)),
  box('#14241c', BOARD.width, 7.4, BOARD.length, 0, 6.1, 0),
]);
/** Eight stalls side by side, open at the front; +X is to the outside of the course */
function stallsGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i <= FIELD; i++) {
    const x = (i - 0.5) * LANE;
    for (const y of [0.7, 1.4, 2.1]) parts.push(box('#e8ebee', 0.08, 0.1, 2.9, x, y, 0));
    for (const z of [-1.45, 1.45]) parts.push(standing('#1f5c3d', 0.12, 2.7, 0.12, x, z));
  }
  parts.push(box('#1f5c3d', FIELD * LANE + 0.2, 0.45, 0.25, ((FIELD - 1) / 2) * LANE, 2.75, 1.45));
  return merged(parts);
}
function finishGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-0.6, 15]) {
    for (let i = 0; i < 8; i++) parts.push(box(i % 2 ? '#f4f4f4' : '#d62828', 0.2, 0.6, 0.2, x, 0.3 + i * 0.6, 0));
    parts.push(painted(new THREE.CylinderGeometry(0.6, 0.6, 0.12, 20).rotateX(Math.PI / 2).translate(x, 5.2, 0), '#d62828'));
  }
  return merged(parts);
}

const BOARD_PX = [1408, 640] as const;
function canvasTexture(width: number, height: number) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return { g: canvas.getContext('2d')!, map };
}
const font = (weight: number, size: number): string => `${weight} ${size}px system-ui, sans-serif`;

function drawSign(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#1f5c3d';
  g.fillRect(0, 0, 1024, 160);
  g.fillStyle = '#ffd43b';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = font(900, 96);
  g.fillText('TOTALIZATOR PARTYNICE', 512, 86, 980);
}

/** Odds before the start, places during the race, the result after it. Returns what it shows, to draw it once only */
function boardKey(): string {
  const id = shownRace();
  const t = raceTime(id);
  return t < 0 ? `${id} ${Math.ceil(-t)}` : `${id} ${orderAt(getRace(id), t).join('')} ${isOfficial(id)}`;
}
/** The race on the course while there is one, else the next */
const shownRace = (): number => raceOnCourse() ?? openRace();
function drawBoard(g: CanvasRenderingContext2D): void {
  const [w, h] = BOARD_PX;
  const id = shownRace();
  const race = getRace(id);
  const t = raceTime(id);
  g.fillStyle = '#0b1711';
  g.fillRect(0, 0, w, h);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = '#ffd43b';
  g.font = font(800, 56);
  g.fillText(`Gonitwa ${startText(id)}`, 40, 54);
  g.textAlign = 'right';
  g.fillText(t < 0 ? `Start za ${leftText(-t)}` : isOfficial(id) ? 'Wynik oficjalny' : 'W biegu', w - 40, 54);
  const rows = t < 0 ? race.runners.map((_, i) => i) : orderAt(race, t);
  rows.forEach((horse, i) => {
    const x = 40 + Math.floor(i / 4) * (w / 2 - 10);
    const y = 162 + (i % 4) * 126;
    if (t >= 0) {
      g.textAlign = 'right';
      g.font = font(800, 60);
      g.fillStyle = i < 3 ? '#ffd43b' : '#9fb5a8';
      g.fillText(`${i + 1}.`, x + 68, y);
    }
    const from = t >= 0 ? x + 86 : x;
    g.fillStyle = SILKS[horse];
    g.fillRect(from, y - 40, 80, 80);
    g.fillStyle = [1, 3, 6, 7].includes(horse) ? '#111111' : '#ffffff';
    g.textAlign = 'center';
    g.font = font(900, 58);
    g.fillText(`${horse + 1}`, from + 40, y + 3);
    g.fillStyle = '#f2f7f4';
    g.textAlign = 'left';
    g.font = font(700, 50);
    g.fillText(race.runners[horse].name, from + 100, y, t >= 0 ? 440 : 345);
    if (t < 0) {
      g.textAlign = 'right';
      g.fillStyle = '#6ee7a0';
      g.fillText(oddsText(oddsOf(race, 'win', [horse])), x + w / 2 - 70, y);
    }
  });
}

function build() {
  const group = new THREE.Group();
  group.position.set(FINISH.x, 0, FINISH.z);
  group.visible = false;
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const add = (g: THREE.BufferGeometry, parent: THREE.Object3D): THREE.Mesh => {
    const m = new THREE.Mesh(g, paint);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  /** Stands on the ground at a point of the world once that is known */
  const placed = (spot: Spot): THREE.Group => {
    const one = new THREE.Group();
    one.position.set(spot.x - FINISH.x, 0, spot.z - FINISH.z);
    one.rotation.y = spot.rotY;
    one.userData = { x: spot.x, z: spot.z };
    group.add(one);
    return one;
  };
  const [booth, board, stalls, post] = [BOOTH, BOARD, railAt(START_S, 2.2), FINISH].map(placed);
  add(boothGeometry(), booth);
  add(boardGeometry(), board);
  add(stallsGeometry(), stalls);
  add(finishGeometry(), post);

  const sign = canvasTexture(1024, 160);
  drawSign(sign.g);
  const signFace = new THREE.MeshStandardMaterial({ map: sign.map, emissive: '#ffffff', emissiveMap: sign.map, roughness: 0.6 });
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1), signFace);
  signMesh.position.set(0, 3.45, BOOTH.length / 2 + 0.9);
  const signBack = add(box('#1f5c3d', 6.5, 1.1, 0.12, 0, 3.45, BOOTH.length / 2 + 0.82), booth);
  signBack.receiveShadow = false;
  booth.add(signMesh);
  const tote = canvasTexture(...BOARD_PX);
  const toteFace = new THREE.MeshStandardMaterial({ map: tote.map, emissive: '#ffffff', emissiveMap: tote.map, roughness: 0.6 });
  const toteMesh = new THREE.Mesh(new THREE.PlaneGeometry(15.4, 7), toteFace);
  toteMesh.position.set(0, 6.1, BOARD.length / 2 + 0.02);
  board.add(toteMesh);

  const horses = makeHorses();
  horses.group.visible = false;
  group.add(horses.group);
  const pieces = Array.from({ length: Math.ceil(LAP / PIECE) }, (_, i) => ({ from: i * PIECE, mesh: null as THREE.Mesh | null }));
  group.traverse((o) => { o.raycast = () => {}; });
  return {
    group, stands: [booth, board, stalls, post], stalls, horses, pieces, paint, tote, toteFace, signFace,
    dispose: () => {
      group.traverse((o) => { if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh)) (o.geometry as THREE.BufferGeometry).dispose(); });
      horses.dispose();
      [paint, sign.map, signFace, tote.map, toteFace].forEach((d) => d.dispose());
    },
  };
}

function railPiece(from: number): THREE.BufferGeometry | null {
  const to = Math.min(LAP, from + PIECE);
  const n = Math.round((to - from) / POST);
  const at = Array.from({ length: n + 1 }, (_, i) => { const p = railAt(from + ((to - from) * i) / n, 0); return { x: p.x, z: p.z }; });
  if (!at.every((p) => isCityOpen(p.x, p.z))) return null;
  const tops = at.map((p) => new THREE.Vector3(p.x - FINISH.x, getGroundY(p.x, p.z) + 1.1, p.z - FINISH.z));
  const parts: THREE.BufferGeometry[] = [];
  const look = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const [a, b] = [tops[i], tops[i + 1]];
    parts.push(box('#eef1f3', 0.07, 1.1 + 0.3, 0.07, a.x, a.y - 0.7, a.z));
    look.lookAt(b, a, THREE.Object3D.DEFAULT_UP).setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(painted(new THREE.BoxGeometry(0.1, 0.1, a.distanceTo(b) + 0.05).applyMatrix4(look), '#f8fafb'));
  }
  return merged(parts);
}

/** Horse races on Partynice, with the betting office and the board */
export function HorseRaces() {
  const world = useMemo(build, []);
  useEffect(() => {
    let shown = '';
    const update = () => {
      const { x, z, valid } = localPlayerPose;
      const near = valid && finishDistance(x, z) < RADIUS;
      world.group.visible = near;
      if (!near) return;
      for (const s of world.stands) {
        const p = s.userData as { x: number; z: number };
        s.visible = isCityOpen(p.x, p.z);
        if (s.visible) s.position.y = getGroundY(p.x, p.z);
      }
      // The stalls are towed away before the horses come round again
      const on = raceOnCourse();
      if (on === null || raceTime(on) > 12) world.stalls.visible = false;
      for (const piece of world.pieces) {
        const g = piece.mesh ? null : railPiece(piece.from);
        if (!g) continue;
        piece.mesh = new THREE.Mesh(g, world.paint);
        piece.mesh.raycast = () => {};
        world.group.add(piece.mesh);
      }
      const key = boardKey();
      if (key !== shown) { shown = key; drawBoard(world.tote.g); world.tote.map.needsUpdate = true; }
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [world]);
  useEffect(() => world.dispose, [world]);

  const live = useMemo(() => ({
    dressed: -1, before: 0, hoof: 0, spot: { x: 0, z: 0, rotY: 0 } as Spot, ahead: { x: 0, z: 0, rotY: 0 } as Spot, pose: { x: 0, y: 0, z: 0, rotY: 0, slope: 0, run: 0, speed: 0 } as Pose,
  }), []);
  useFrame(() => {
    if (!world.group.visible) return;
    const night = ENV.palette.lamps;
    world.toteFace.emissiveIntensity = 0.35 + 0.5 * night;
    world.signFace.emissiveIntensity = 0.12 + 0.7 * night;
    const id = raceOnCourse();
    world.horses.group.visible = id !== null;
    if (id === null) return;
    const race = getRace(id);
    if (live.dressed !== id) { live.dressed = id; world.horses.dress(race); }
    const t = raceTime(id);
    const { spot, ahead, pose } = live;
    let closest = Infinity;
    for (let i = 0; i < FIELD; i++) {
      const run = runAt(race, i, t);
      // From the stalls into a bunch; each keeps its lane, so nobody runs through anybody
      const settled = Math.min(1, Math.max(0, run) / 120);
      const off = 2.2 + i * (LANE - 0.3 * settled);
      railAt(START_S + run, off, spot);
      railAt(START_S + run + 1.2, off, ahead);
      const y = getGroundY(spot.x, spot.z);
      const there = isCityOpen(spot.x, spot.z);
      pose.x = spot.x - FINISH.x;
      pose.z = spot.z - FINISH.z;
      // Its ground is not known yet: out of sight, far away
      pose.y = there ? y : -500;
      pose.rotY = spot.rotY;
      pose.slope = there && isCityOpen(ahead.x, ahead.z) ? Math.atan2(getGroundY(ahead.x, ahead.z) - y, 1.2) : 0;
      pose.run = run;
      pose.speed = t <= 0 ? 0 : (runAt(race, i, t + 0.1) - run) / 0.1;
      world.horses.pose(i, pose);
      closest = Math.min(closest, Math.hypot(spot.x - localPlayerPose.x, spot.z - localPlayerPose.z));
    }
    world.horses.moved();
    if (live.before < 0 && t >= 0 && t < 1 && finishDistance(localPlayerPose.x, localPlayerPose.z) < 300) {
      for (let i = 0; i < 6; i++) beep(1180, i * 0.09, 0.12, 0.12);
    }
    live.before = t;
    // Hooves: a dull patter while they pass
    if (t > 0 && closest < EARSHOT && performance.now() > live.hoof) {
      live.hoof = performance.now() + 75 + Math.random() * 50;
      beep(62 + Math.random() * 38, 0, 0.07, 0.3 * (1 - closest / EARSHOT) ** 2);
    }
  });
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __horses?: unknown }).__horses = { world, getRace, openRace, raceTime, raceOnCourse, orderAt, runAt, oddsOf, FINISH, FINISH_S, BOOTH, BOARD, LAP, railAt, START_S };
  }, [world]);
  return <primitive object={world.group} />;
}

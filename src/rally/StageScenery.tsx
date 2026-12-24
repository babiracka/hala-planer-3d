import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityBuilding, isCityWater } from '../city/cityWorld';
import { isRally } from '../race/engine';
import { useRace, type RaceStore } from '../race/RaceStore';
import type { RaceRoute } from '../race/types';
import { merged, painted } from '../traffic/trafficModels';
import { getGroundY } from '../utils/geometry';
import { detectMobileDevice } from '../utils/mobileControls';
import { layOutStage, type Arch, type Board, type Prop, type StageProps } from './stageProps';
import { stageRoadOf } from './stageRoad';

/** Drawn up to this far from the camera (m) */
const REACH = 380;
const REACH_MOBILE = 200;
/** Laid out afresh after this much moving (m), and every so often anyway: tiles bring their ground later */
const MOVE = 15;
const AGAIN_S = 2;
/** The meshes stand this near the camera: metres 50 km from the origin are too coarse for the GPU */
const GRID = 256;
/** Spectators this near (m) jump and wave */
const CHEER = 75;
/** Nobody stands further below or above the road than that (m) */
const SLOPE = 3.5;
const MAX = { fans: 320, marshals: 12, bales: 160, arrows: 40, tapes: 420 };

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, roll = 0) =>
  painted(new THREE.BoxGeometry(w, h, d).rotateZ(roll).translate(x, y, z), color);

/** White parts take the colour of the instance. Everybody looks along +Z */
const jacket = () => merged([
  box(0.44, 0.6, 0.26, 0, 1.14, 0, '#ffffff'),
  box(0.12, 0.62, 0.13, -0.33, 1.6, 0.02, '#ffffff', 0.35), box(0.12, 0.62, 0.13, 0.33, 1.6, 0.02, '#ffffff', -0.35),
]);
const person = () => merged([
  box(0.17, 0.86, 0.2, -0.11, 0.43, 0, '#2b3242'), box(0.17, 0.86, 0.2, 0.11, 0.43, 0, '#2b3242'),
  painted(new THREE.SphereGeometry(0.135, 8, 6).translate(0, 1.6, 0), '#d9a583'),
  painted(new THREE.SphereGeometry(0.145, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.63, -0.01), '#3a2c22'),
]);
/** Held up in the right hand */
const flag = () => merged([
  box(0.03, 1.5, 0.03, 0.44, 2.45, 0.02, '#c9c4b8'),
  box(0.75, 0.25, 0.015, 0.82, 3.06, 0.02, '#f4f4f2'), box(0.75, 0.25, 0.015, 0.82, 2.81, 0.02, '#d22f3d'),
]);
const marshal = () => merged([
  box(0.46, 0.62, 0.28, 0, 1.14, 0, '#ff7a1a'), box(0.47, 0.07, 0.29, 0, 1.1, 0, '#f2f4d0'),
  box(0.12, 0.6, 0.13, -0.3, 1.1, 0, '#ff7a1a', -0.12), box(0.12, 0.6, 0.13, 0.3, 1.1, 0, '#ff7a1a', 0.12),
  person(),
]);
const bale = () => merged([
  box(1.05, 0.46, 0.5, 0, 0.23, 0, '#cfae5c'),
  box(0.03, 0.47, 0.51, -0.25, 0.23, 0, '#8a6d31'), box(0.03, 0.47, 0.51, 0.25, 0.23, 0, '#8a6d31'),
]);
/** One metre along +X, stretched to the next stake */
const tape = () => merged([
  ...Array.from({ length: 6 }, (_, i) => box(1 / 6, 0.09, 0.008, (i + 0.5) / 6, 0.95, 0, i % 2 ? '#f5f5f3' : '#d8262f')),
  box(0.014, 1.5, 0.04, 0, 0.3, 0, '#8d7350'),
]);
/** `to`: 1 = pointing right for those who look at it */
const arrow = (to: 1 | -1) => merged([
  box(0.06, 1.9, 0.06, -0.35, 0.35, -0.04, '#8c9094'), box(0.06, 1.9, 0.06, 0.35, 0.35, -0.04, '#8c9094'),
  box(1.25, 0.72, 0.03, 0, 1.3, 0, '#d3202b'),
  ...[-0.3, 0.12].flatMap((x) => [1, -1].map((up) => box(0.13, 0.42, 0.012, to * (x + 0.09), 1.3 + up * 0.14, 0.022, '#ffffff', to * up * 0.75))),
]);

const JACKETS = ['#d6343f', '#2766c4', '#f0b429', '#2f9e5b', '#e8e6df', '#7a3fb0', '#ef7d2b', '#23303f', '#4fb3d9'].map((c) => new THREE.Color(c));

interface Kit { group: THREE.Group; meshes: Record<'jackets' | 'people' | 'flags' | 'marshals' | 'bales' | 'left' | 'right' | 'tapes', THREE.InstancedMesh>; dispose: () => void }

function makeKit(): Kit {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const group = new THREE.Group();
  const mesh = (geometry: THREE.BufferGeometry, max: number) => {
    const m = new THREE.InstancedMesh(geometry, material, max);
    m.count = 0;
    // Its instances move with the camera
    m.frustumCulled = false;
    m.raycast = () => {};
    group.add(m);
    return m;
  };
  const meshes = {
    jackets: mesh(jacket(), MAX.fans), people: mesh(person(), MAX.fans), flags: mesh(flag(), MAX.fans), marshals: mesh(marshal(), MAX.marshals),
    bales: mesh(bale(), MAX.bales), left: mesh(arrow(-1), MAX.arrows), right: mesh(arrow(1), MAX.arrows), tapes: mesh(tape(), MAX.tapes),
  };
  return {
    group, meshes,
    dispose: () => {
      Object.values(meshes).forEach((m) => { m.geometry.dispose(); m.dispose(); });
      material.dispose();
    },
  };
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _x = new THREE.Vector3();
const _up = new THREE.Vector3();
const _z = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function put(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, yaw: number, scale = 1): void {
  mesh.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q.setFromAxisAngle(UP, yaw), _s.setScalar(scale)));
}

interface Standing { x: number; y: number; z: number; yaw: number; seed: number; flag: number }

const free = (x: number, z: number) => !isCityBuilding(x, z) && !isCityWater(x, z);

/** Everything within reach, and those who will jump */
function fill({ meshes, group }: Kit, props: StageProps, cx: number, cz: number, reach: number): Standing[] {
  const [ox, oz] = [Math.round(cx / GRID) * GRID, Math.round(cz / GRID) * GRID];
  group.position.set(ox, 0, oz);
  const near = (p: { x: number; z: number }) => (p.x - cx) ** 2 + (p.z - cz) ** 2 < reach * reach;
  const simple = (mesh: THREE.InstancedMesh, list: Prop[], max: number) => {
    let n = 0;
    for (const p of list) if (n < max && near(p) && free(p.x, p.z)) put(mesh, n++, p.x - ox, getGroundY(p.x, p.z), p.z - oz, p.yaw);
    mesh.count = n;
  };
  simple(meshes.marshals, props.marshals, MAX.marshals);
  simple(meshes.bales, props.bales, MAX.bales);
  simple(meshes.left, props.arrows[0], MAX.arrows);
  simple(meshes.right, props.arrows[1], MAX.arrows);

  const standing: Standing[] = [];
  let flags = 0;
  for (const p of props.fans) {
    if (standing.length >= MAX.fans || !near(p) || !free(p.x, p.z)) continue;
    const y = getGroundY(p.x, p.z);
    // Three metres in front of them is the road, more or less
    if (Math.abs(y - getGroundY(p.x + Math.sin(p.yaw) * 5, p.z + Math.cos(p.yaw) * 5)) > SLOPE) continue;
    const i = standing.length;
    const f: Standing = { x: p.x - ox, y, z: p.z - oz, yaw: p.yaw, seed: p.seed, flag: p.seed * 7 % 1 < 0.16 ? flags++ : -1 };
    meshes.jackets.setColorAt(i, JACKETS[Math.floor(p.seed * 997) % JACKETS.length]);
    standing.push(f);
    pose(meshes, f, i, 0, 0);
  }
  meshes.jackets.count = meshes.people.count = standing.length;
  meshes.flags.count = flags;

  let n = 0;
  for (const t of props.tapes) {
    if (n >= MAX.tapes || !near(t) || !free(t.x, t.z) || !free(t.x1, t.z1)) continue;
    const [y, y1] = [getGroundY(t.x, t.z), getGroundY(t.x1, t.z1)];
    if (Math.abs(y1 - y) > 2) continue;
    _x.set(t.x1 - t.x, y1 - y, t.z1 - t.z);
    // The stakes stay upright, only the tape follows the slope
    _z.set(-_x.z, 0, _x.x).normalize();
    meshes.tapes.setMatrixAt(n++, _m.makeBasis(_x, _up.copy(UP), _z).setPosition(t.x - ox, y, t.z - oz));
  }
  meshes.tapes.count = n;
  for (const m of Object.values(meshes)) {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  return standing;
}

function pose({ jackets, people, flags }: Kit['meshes'], f: Standing, i: number, hop: number, sway: number): void {
  const size = 0.9 + f.seed * 0.18;
  put(jackets, i, f.x, f.y + hop, f.z, f.yaw + sway, size);
  people.setMatrixAt(i, _m);
  if (f.flag >= 0) put(flags, f.flag, f.x, f.y + hop, f.z, f.yaw + sway * 3, size);
}

/** Text on a coloured strip, with chequers at both ends for the arches */
function textTexture(text: string, back: string, ink: string, chequers: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = chequers ? 128 : 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (chequers) for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) {
    ctx.fillStyle = (i + j) % 2 ? '#ffffff' : '#14171c';
    for (const x of [0, 1024 - 256]) ctx.fillRect(x + i * 32, j * 32, 32, 32);
  }
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${chequers ? 100 : 130}px sans-serif`;
  ctx.fillText(text, 512, canvas.height / 2 + 6, chequers ? 480 : 960);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const useText = (...args: Parameters<typeof textTexture>) => {
  const [text, back, ink, chequers] = args;
  const texture = useMemo(() => textTexture(text, back, ink, chequers), [text, back, ink, chequers]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
};

/** Stands on the ground, which may arrive later */
function useGround(x: number, z: number) {
  const ref = useRef<THREE.Group>(null);
  const next = useRef(0);
  useFrame(({ clock, camera }) => {
    const g = ref.current;
    if (!g || clock.elapsedTime < next.current) return;
    next.current = clock.elapsedTime + 1;
    g.visible = Math.hypot(camera.position.x - x, camera.position.z - z) < 900;
    if (g.visible) g.position.y = getGroundY(x, z);
  });
  return ref;
}

const LEG = 0.9;
const CLEAR = 4.7;
/** An inflatable arch over the road */
function RallyArch({ at: { x, z, yaw, half }, text, color, ink }: { at: Arch; text: string; color: string; ink: string }) {
  const ref = useGround(x, z);
  const map = useText(text, color, ink, true);
  const side = half + 1.45;
  const width = side * 2 + LEG;
  return (
    <group ref={ref} position={[x, 0, z]} rotation-y={yaw}>
      {[-side, side].map((sx) => (
        <mesh key={sx} position={[sx, CLEAR / 2 - 0.5, 0]}>
          <cylinderGeometry args={[LEG / 2, LEG / 2 + 0.08, CLEAR + 1, 12]} />
          <meshLambertMaterial color={color} emissive={color} emissiveIntensity={0.12} />
        </mesh>
      ))}
      <mesh position={[0, CLEAR + 0.5, 0]}>
        <boxGeometry args={[width, 1.1, LEG]} />
        <meshLambertMaterial color={color} emissive={color} emissiveIntensity={0.12} />
      </mesh>
      {[0, Math.PI].map((turn) => (
        <group key={turn} rotation-y={turn}>
          <mesh position={[0, CLEAR + 0.5, LEG / 2 + 0.02]}>
            <planeGeometry args={[width - 0.1, 1]} />
            <meshLambertMaterial map={map} emissiveMap={map} emissive="#ffffff" emissiveIntensity={0.25} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function SplitBoard({ at: { x, z, yaw, text } }: { at: Board }) {
  const ref = useGround(x, z);
  const map = useText(text, '#f5c518', '#15181d', false);
  return (
    <group ref={ref} position={[x, 0, z]} rotation-y={yaw}>
      {[-0.7, 0.7].map((sx) => (
        <mesh key={sx} position={[sx, 0.6, -0.04]}>
          <boxGeometry args={[0.06, 2.6, 0.06]} />
          <meshLambertMaterial color="#8c9094" />
        </mesh>
      ))}
      <mesh position={[0, 1.65, 0]}>
        <planeGeometry args={[1.9, 0.48]} />
        <meshLambertMaterial map={map} emissiveMap={map} emissive="#ffffff" emissiveIntensity={0.2} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** Spectators, tape, bales, boards and arches along the stage somebody in the room is driving */
export function StageScenery({ store }: { store: RaceStore }) {
  const { state } = useRace(store);
  if (!state || !isRally(state.route)) return null;
  const { points } = state.route;
  const [a, b] = [points[0], points[points.length - 1]];
  return <Scenery key={`${a.x},${a.z},${b.x},${b.z}`} route={state.route} />;
}

/** Null until the road of the region is loaded */
function useStageProps(route: RaceRoute): StageProps | null {
  const [props, setProps] = useState<StageProps | null>(null);
  const road = useRef<unknown>(null);
  const next = useRef(0);
  useFrame(({ clock }) => {
    if (clock.elapsedTime < next.current) return;
    next.current = clock.elapsedTime + 1;
    const stage = stageRoadOf(route);
    if (stage?.road === road.current) return;
    road.current = stage?.road;
    setProps(stage && layOutStage(stage, route));
  });
  return props;
}

function Scenery({ route }: { route: RaceRoute }) {
  const kit = useMemo(makeKit, []);
  useEffect(() => () => kit.dispose(), [kit]);
  const props = useStageProps(route);
  const reach = useMemo(() => (detectMobileDevice() ? REACH_MOBILE : REACH), []);
  const live = useRef({ x: NaN, z: NaN, at: 0, standing: [] as Standing[] });

  useFrame(({ camera, clock }) => {
    if (!props) return;
    const l = live.current;
    const now = clock.elapsedTime;
    const { x, z } = camera.position;
    if (!(Math.hypot(x - l.x, z - l.z) < MOVE) || now - l.at > AGAIN_S) {
      l.standing = fill(kit, props, x, z, reach);
      Object.assign(l, { x, z, at: now });
    }
    const [lx, lz] = [x - kit.group.position.x, z - kit.group.position.z];
    let moved = false;
    l.standing.forEach((f, i) => {
      if (Math.abs(f.x - lx) > CHEER || Math.abs(f.z - lz) > CHEER) return;
      const t = now * (5 + f.seed * 3) + f.seed * 40;
      pose(kit.meshes, f, i, Math.max(0, Math.sin(t)) * 0.2 * (f.seed > 0.35 ? 1 : 0.15), Math.sin(t * 0.5) * 0.12);
      moved = true;
    });
    if (moved) for (const m of [kit.meshes.jackets, kit.meshes.people, kit.meshes.flags]) m.instanceMatrix.needsUpdate = true;
  });

  if (!props) return null;
  return (
    <>
      <primitive object={kit.group} />
      <RallyArch at={props.start} text="START" color="#1f9d57" ink="#ffffff" />
      <RallyArch at={props.finish} text="META" color="#d3202b" ink="#ffffff" />
      {props.boards.map((b) => <SplitBoard key={b.text} at={b} />)}
    </>
  );
}

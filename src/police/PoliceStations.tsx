import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityOpen } from '../city/cityWorld';
import { relaxMoves } from '../components/objects/avatarMoves';
import { animateAvatar, createAvatarAnimState, PlayerAvatar, type AvatarRig } from '../components/objects/PlayerAvatar';
import { merged, painted } from '../traffic/trafficModels';
import { ENV } from '../utils/envState';
import { getGroundY, HALL_ELEVATION } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { dressOfficer, UNIFORM } from './ArrestScene';
import { getJail } from './jail';
import {
  BARS_Z, BAYS, CELL_DOOR, CELL_X, cellMiddle, CELLS, DESK, DOORS, HOUSE, nearestPoliceStation, officerPlace, PARTS, PLOT, WALL, type PoliceStation,
} from './stations';

/** The police station around the player, inside and out. They are far apart, so one is enough */
const RADIUS = 450;
const CHECK_MS = 500;
/** Goes this deep: the ground around it is not level */
const DEEP = 0.7;
const DOOR_H = 2.2;
const [WHITE, BLUE, DARK, STEEL, CONCRETE] = ['#dfe3e6', '#1d3f8f', '#23282f', '#59626c', '#8b9094'];
const [X_MID, Z_MID] = [(HOUSE.x0 + HOUSE.x1) / 2, (HOUSE.z0 + HOUSE.z1) / 2];

type Box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number) => void;
const boxes = (into: THREE.BufferGeometry[]): Box => (color, w, h, d, x, y, z) => {
  into.push(painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color));
};

/** Rooms are lit by their own lamps, day and night: how bright a side is depends only on where it faces */
function bakeLight(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const [n, p, c] = ['normal', 'position', 'color'].map((k) => g.getAttribute(k) as THREE.BufferAttribute);
  for (let i = 0; i < c.count; i++) {
    const side = n.getY(i) > 0.5 ? 0.8 : n.getY(i) < -0.5 ? 0.62 : Math.abs(n.getX(i)) > 0.5 ? 0.6 : 0.7;
    const k = side * (0.82 + 0.18 * Math.min(1, Math.max(0, p.getY(i)) / 1.2));
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return g;
}

function barsTo(box: Box, x0: number, x1: number, z: number, height: number): void {
  const n = Math.max(1, Math.round((x1 - x0) / 0.13));
  for (let i = 0; i <= n; i++) box(STEEL, 0.028, height, 0.028, x0 + ((x1 - x0) * i) / n, height / 2, z);
  for (const y of [0.1, 1.1, height - 0.05]) box(STEEL, x1 - x0, 0.05, 0.045, (x0 + x1) / 2, y, z);
}

function outside(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = boxes(parts);
  // The level plot, painted bays
  box('#4a4d51', PLOT.x * 2, DEEP, PLOT.z * 2, 0, -DEEP / 2, 0);
  for (let i = 0; i <= BAYS.length; i++) {
    const z = i < BAYS.length ? BAYS[i][1] + 1.45 : BAYS[i - 1][1] - 1.4;
    box('#d8dade', 5.4, 0.02, 0.1, 10.9, 0.006, z);
  }
  // Pavement at the front door
  box('#a3a7aa', HOUSE.x1 - HOUSE.x0, 0.03, PLOT.z - HOUSE.z1 - 0.2, X_MID, 0.01, (PLOT.z + HOUSE.z1) / 2);
  const h = HOUSE.height;
  for (const p of PARTS) {
    if (p.kind === 'outer') {
      box(WHITE, p.w, h, p.l, p.x, h / 2, p.z);
      // Blue band all around
      box(BLUE, p.w + 0.03, 0.45, p.l + 0.03, p.x, 0.62, p.z);
    } else if (p.kind === 'post') box('#f2b705', p.w, 1.1, p.l, p.x, 0.55, p.z);
    else if (p.kind === 'fence') {
      const long = Math.max(p.w, p.l);
      const along = p.w > p.l;
      const at = (t: number): [number, number] => (along ? [p.x + t, p.z] : [p.x, p.z + t]);
      const n = Math.round(long / 0.22);
      for (let i = 0; i <= n; i++) {
        const [x, z] = at(-long / 2 + (long * i) / n);
        const post = i % 12 === 0 || i === n;
        box(DARK, post ? 0.08 : 0.025, post ? 2.3 : 2.1, post ? 0.08 : 0.025, x, post ? 1.15 : 1.1, z);
      }
      for (const y of [0.15, 1.1, 2.1]) box(DARK, along ? long : 0.05, 0.05, along ? 0.05 : long, p.x, y, p.z);
    }
  }
  // Over the doors
  const top = h - DOOR_H;
  box(WHITE, DOORS.front[1] - DOORS.front[0], top, WALL, (DOORS.front[0] + DOORS.front[1]) / 2, DOOR_H + top / 2, HOUSE.z1 - WALL / 2);
  box(WHITE, WALL, top, DOORS.side[1] - DOORS.side[0], HOUSE.x1 - WALL / 2, DOOR_H + top / 2, (DOORS.side[0] + DOORS.side[1]) / 2);
  box(CONCRETE, 2.6, 0.12, 1.3, (DOORS.front[0] + DOORS.front[1]) / 2, DOOR_H + 0.12, HOUSE.z1 + 0.6);
  // Roof with its edge and an air conditioner
  box('#5d6368', HOUSE.x1 - HOUSE.x0 + 0.3, 0.22, HOUSE.z1 - HOUSE.z0 + 0.3, X_MID, h + 0.11, Z_MID);
  for (const s of [-1, 1]) {
    box(BLUE, HOUSE.x1 - HOUSE.x0 + 0.36, 0.42, 0.16, X_MID, h + 0.27, Z_MID + s * ((HOUSE.z1 - HOUSE.z0) / 2 + 0.1));
    box(BLUE, 0.16, 0.42, HOUSE.z1 - HOUSE.z0 + 0.36, X_MID + s * ((HOUSE.x1 - HOUSE.x0) / 2 + 0.1), h + 0.27, Z_MID);
  }
  box('#aeb4b9', 1.5, 0.8, 1, -10.5, h + 0.6, -3.5);
  // Lamp over the car park, lower than the storeys above it (cutPlots.ts), and the posts of its sign
  box(DARK, 0.12, 3.9, 0.12, 13.5, 1.95, -8);
  box(DARK, 1.4, 0.08, 0.2, 12.9, 3.9, -8);
  for (const x of [8.3, 11.3]) box(DARK, 0.1, 3.4, 0.1, x, 1.7, PLOT.z - 0.15);
  return merged(parts);
}

/** Windows and lamps that shine at night */
function glowing(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = boxes(parts);
  for (const x of [-12.2, -9.6, -7]) box('#ffe9b8', 1.5, 1.15, 0.04, x, 1.75, HOUSE.z1 + 0.01);
  for (let i = 0; i < CELLS; i++) box('#ffe9b8', 0.9, 0.4, 0.04, cellMiddle(i), 2.5, HOUSE.z0 - 0.01);
  box('#ffe9b8', 0.04, 1.1, 1.6, HOUSE.x0 - 0.01, 1.75, 2);
  box('#e8f1ff', 0.7, 0.05, 0.16, 12.5, 3.84, -8);
  return merged(parts);
}

function inside(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = boxes(parts);
  const h = HOUSE.height;
  const [wide, deep] = [HOUSE.x1 - HOUSE.x0 - WALL * 2, HOUSE.z1 - HOUSE.z0 - WALL * 2];
  box('#8f9a96', wide, 0.02, deep, X_MID, 0.012, Z_MID);
  box('#f1f1ec', wide, 0.03, deep, X_MID, h - 0.02, Z_MID);
  const [cream, green] = ['#e6e2d3', '#6f8f86'];
  /** A wall, green up to the waist as in every office of that age */
  const wall = (x: number, z: number, w: number, l: number): void => {
    box(cream, w, h, l, x, h / 2, z);
    box(green, w + 0.012, 1.25, l + 0.012, x, 0.625, z);
  };
  for (const p of PARTS) {
    if (p.kind === 'inner') wall(p.x, p.z, p.w, p.l);
    else if (p.kind === 'outer') {
      // Only a skin on the side of the rooms
      if (p.w > p.l) wall(p.x, p.z + (p.z < Z_MID ? 1 : -1) * (WALL / 2 + 0.01), p.w, 0.02);
      else wall(p.x + (p.x < X_MID ? 1 : -1) * (WALL / 2 + 0.01), p.z, 0.02, p.l);
    } else if (p.kind === 'bars') barsTo(box, p.x - p.w / 2, p.x + p.w / 2, p.z, 2.5);
    else if (p.kind === 'bunk') {
      box(STEEL, p.w, 0.06, p.l, p.x, 0.42, p.z);
      for (const a of [-1, 1]) for (const b of [-1, 1]) box(STEEL, 0.05, 0.42, 0.05, p.x + a * (p.w / 2 - 0.04), 0.21, p.z + b * (p.l / 2 - 0.04));
      box('#46587a', p.w - 0.06, 0.13, p.l - 0.06, p.x, 0.51, p.z);
      box('#d6d4c8', p.w - 0.25, 0.1, 0.4, p.x, 0.62, p.z - p.l / 2 + 0.3);
    } else if (p.kind === 'toilet') {
      box('#c9d0d4', p.w, 0.4, 0.42, p.x, 0.2, p.z + 0.09);
      box('#39424a', p.w - 0.14, 0.02, 0.28, p.x, 0.405, p.z + 0.1);
      box('#c9d0d4', p.w, 0.85, 0.16, p.x, 0.43, p.z - 0.22);
    } else if (p.kind === 'desk') {
      box('#7a5a3c', p.w, 1, p.l, p.x, 0.5, p.z);
      box('#3a2c20', p.w + 0.12, 0.06, p.l + 0.12, p.x, 1.03, p.z);
      box(DARK, 0.55, 0.36, 0.04, p.x - 0.9, 1.32, p.z - 0.05);
      box(DARK, 0.08, 0.12, 0.08, p.x - 0.9, 1.1, p.z - 0.05);
      box('#f4f2ea', 0.22, 0.05, 0.3, p.x + 0.7, 1.085, p.z);
      // A doughnut, or what is left of the box
      box('#e58fb0', 0.3, 0.07, 0.24, p.x + 1.2, 1.095, p.z + 0.08);
    } else if (p.kind === 'bench') {
      box('#8a6a45', p.w, 0.07, p.l, p.x, 0.46, p.z);
      for (const s of [-1, 1]) box(STEEL, 0.06, 0.44, p.l, p.x + s * (p.w / 2 - 0.2), 0.22, p.z);
    } else if (p.kind === 'locker') {
      box('#5d7890', p.w, 1.9, p.l, p.x, 0.95, p.z);
      for (let i = 0; i < 4; i++) box('#4c6479', p.w / 4 - 0.05, 1.8, 0.02, p.x - p.w / 2 + (p.w / 4) * (i + 0.5), 0.95, p.z + p.l / 2 + 0.005);
    }
  }
  // Over the doors and the bars
  const top = h - DOOR_H;
  const y = DOOR_H + top / 2;
  box(cream, DOORS.front[1] - DOORS.front[0], top, 0.02, (DOORS.front[0] + DOORS.front[1]) / 2, y, HOUSE.z1 - WALL - 0.01);
  box(cream, 0.02, top, DOORS.side[1] - DOORS.side[0], HOUSE.x1 - WALL - 0.01, y, (DOORS.side[0] + DOORS.side[1]) / 2);
  box(cream, DOORS.cells[1] - DOORS.cells[0], top, WALL, (DOORS.cells[0] + DOORS.cells[1]) / 2, y, -0.8);
  box(cream, CELL_X[CELLS] - CELL_X[0], h - 2.5, 0.16, (CELL_X[0] + CELL_X[CELLS]) / 2, (h + 2.5) / 2, BARS_Z);
  for (let i = 0; i < CELLS; i++) {
    // Little window, and the days somebody counted on the wall
    box('#a9cbe6', 0.9, 0.4, 0.02, cellMiddle(i), 2.5, HOUSE.z0 + WALL + 0.03);
    for (let k = 0; k < 5; k++) box(DARK, 0.03, 0.4, 0.03, cellMiddle(i) - 0.36 + k * 0.18, 2.5, HOUSE.z0 + WALL + 0.05);
    for (let k = 0; k < 9 + i * 4; k++) box('#6b675a', 0.012, 0.13, 0.01, cellMiddle(i) + 0.3 + (k % 7) * 0.06, 1.65 - Math.floor(k / 7) * 0.2, HOUSE.z0 + WALL + 0.026);
  }
  return bakeLight(merged(parts));
}

/** Ceiling lamps: nothing dims them */
function lamps(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = boxes(parts);
  for (let i = 0; i < CELLS; i++) box('#ffffff', 1, 0.04, 0.22, cellMiddle(i), HOUSE.height - 0.05, -5.2);
  for (const x of [-11, -7, -3]) for (const z of [-2.1, 2]) box('#ffffff', 1.4, 0.04, 0.26, x, HOUSE.height - 0.05, z);
  return merged(parts);
}

function doorGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = boxes(parts);
  barsTo(box, -CELL_DOOR / 2, CELL_DOOR / 2, 0, 2.45);
  box(DARK, 0.16, 0.26, 0.09, -CELL_DOOR / 2 + 0.12, 1.1, 0);
  return bakeLight(merged(parts));
}

/** White on blue, or a sheet of paper */
function board(w: number, h: number, lines: ReadonlyArray<readonly [text: string, size: number]>, back: string, ink: string) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const draw = (list: typeof lines): void => {
    g.fillStyle = back;
    g.fillRect(0, 0, w, h);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const total = list.reduce((s, [, size]) => s + size * 1.2, 0);
    let y = (h - total) / 2;
    for (const [text, size] of list) {
      g.font = `800 ${size}px system-ui, sans-serif`;
      g.fillText(text, w / 2, y + size * 0.6, w - 24);
      y += size * 1.2;
    }
    map.needsUpdate = true;
  };
  draw(lines);
  return { map, draw };
}

/** From the edge of the plot down (or up) to the ground there. In the station's own axes */
function apron(s: PoliceStation): THREE.BufferGeometry {
  const ring: Array<[x: number, z: number, outX: number, outZ: number]> = [];
  const [X, Z] = [PLOT.x, PLOT.z];
  const side = (n: number, at: (t: number) => [number, number], ox: number, oz: number): void => {
    for (let i = 0; i < n; i++) { const [x, z] = at((i / n) * 2 - 1); ring.push(i ? [x, z, ox, oz] : [x, z, Math.sign(x), Math.sign(z)]); }
  };
  side(14, (t) => [t * X, -Z], 0, -1);
  side(9, (t) => [X, t * Z], 1, 0);
  side(14, (t) => [-t * X, Z], 0, 1);
  side(9, (t) => [-X, -t * Z], -1, 0);
  const [c, n] = [Math.cos(s.rotY), Math.sin(s.rotY)];
  const reach = PLOT.slope + 0.1;
  const points = ring.map(([x, z, ox, oz]) => {
    const [ex, ez] = [x + ox * reach, z + oz * reach];
    const y = getGroundY(s.x + ex * c + ez * n, s.z - ex * n + ez * c) - (s.y - HALL_ELEVATION);
    return { a: [x, -0.005, z], b: [ex, y - 0.06, ez] };
  });
  const pos: number[] = [];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    pos.push(...p.a, ...q.b, ...p.b, ...p.a, ...q.a, ...q.b);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function build() {
  const group = new THREE.Group();
  const junk: Array<{ dispose: () => void }> = [];
  const add = <M extends THREE.Material>(geometry: THREE.BufferGeometry, material: M): THREE.Mesh<THREE.BufferGeometry, M> => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.raycast = () => {};
    junk.push(geometry, material);
    group.add(mesh);
    return mesh;
  };
  const shell = add(outside(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  shell.castShadow = shell.receiveShadow = true;
  const glow = add(glowing(), new THREE.MeshStandardMaterial({ color: '#5d6f80', emissive: '#ffe2a8', roughness: 0.2 })).material;
  const rooms = new THREE.MeshBasicMaterial({ vertexColors: true });
  add(inside(), rooms);
  add(lamps(), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  const ground = add(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#6f7274', roughness: 0.95, side: THREE.DoubleSide }));
  ground.receiveShadow = true;

  const door = doorGeometry();
  const doors = Array.from({ length: CELLS }, (_, i) => {
    const mesh = add(door, rooms);
    mesh.position.set(cellMiddle(i) + CELL_DOOR, 0, BARS_Z + 0.07);
    return mesh;
  });

  const signs: THREE.MeshStandardMaterial[] = [];
  /** `lit`: a sign outside that shines at night; else paper on a wall, lit like the room */
  const put = (map: THREE.Texture, w: number, h: number, x: number, y: number, z: number, turn: number, lit: boolean): void => {
    const material = lit
      ? new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: 0.5 })
      : new THREE.MeshBasicMaterial({ map, color: '#c8c8c8' });
    if (lit) signs.push(material as THREE.MeshStandardMaterial);
    junk.push(map);
    const mesh = add(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
  };
  const front = board(1024, 256, [['POLICJA', 120]], BLUE, '#ffffff');
  put(front.map, 5.2, 1.3, X_MID + 1, HOUSE.height + 0.45, HOUSE.z1 + 0.32, 0, true);
  const lot = board(768, 384, [['PARKING', 110], ['POLICYJNY', 110], ['Odbiór aut po zatrzymaniu', 48]], BLUE, '#ffffff');
  put(lot.map, 3, 1.5, 9.8, 2.75, PLOT.z - 0.08, 0, true);
  put(lot.map, 3, 1.5, 9.8, 2.75, PLOT.z - 0.22, Math.PI, true);
  const rules = board(512, 640, [['REGULAMIN', 62], ['ARESZTU', 62], ['1. Siedzieć.', 44], ['2. Nie karmić', 44], ['zatrzymanych.', 44], ['3. Policjant', 44], ['ma rację.', 44]], '#efe9d8', '#23282f');
  // Across from the cells, and one in the front room
  put(rules.map, 0.9, 1.12, -7.5, 1.75, -0.95, Math.PI, false);
  const wanted = board(512, 640, [['POSZUKIWANY', 64], ['Bogdan', 88], ['za jazdę', 48], ['z kompletem', 48], ['katalizatorów', 48]], '#e9d9b0', '#5a1a16');
  put(wanted.map, 0.8, 1, -10.2, 1.75, -0.64, 0, false);
  const way = board(512, 192, [['PARKING  ➜', 80]], '#1b7a46', '#ffffff');
  put(way.map, 1.1, 0.41, HOUSE.x1 - WALL - 0.03, 2.45, 3, -Math.PI / 2, false);
  const out = board(512, 192, [['WYJŚCIE', 84]], '#1b7a46', '#ffffff');
  put(out.map, 1.1, 0.41, (DOORS.cells[0] + DOORS.cells[1]) / 2, 2.45, -0.95, Math.PI, false);

  group.visible = false;
  return { group, doors, ground, glow, signs, front, dispose: () => junk.forEach((d) => d.dispose()) };
}

export function PoliceStations() {
  const world = useMemo(build, []);
  const shown = useRef<PoliceStation | null>(null);
  const officer = useRef<AvatarRig>(null);
  const anim = useMemo(createAvatarAnimState, []);
  useEffect(() => dressed(officer.current!), []);
  useEffect(() => {
    const update = () => {
      const { x, z, valid } = localPlayerPose;
      const s = nearestPoliceStation(x, z);
      const on = valid && Math.hypot(s.x - x, s.z - z) < RADIUS && isCityOpen(s.x, s.z);
      if (on !== world.group.visible) requestShadowMapUpdate(2);
      world.group.visible = on;
      officer.current!.root.visible = on && Math.hypot(s.x - x, s.z - z) < 60;
      if (!on) { shown.current = null; return; }
      if (shown.current === s) return;
      shown.current = s;
      world.group.position.set(s.x, s.y - HALL_ELEVATION, s.z);
      world.group.rotation.y = s.rotY;
      world.ground.geometry.copy(apron(s));
      world.front.draw([['POLICJA', 120], [s.name, 62]]);
      const at = officerPlace(s);
      officer.current!.root.position.set(at.x, s.y - HALL_ELEVATION, at.z);
      officer.current!.root.rotation.y = at.rotY;
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [world]);
  useEffect(() => world.dispose, [world]);

  useFrame((_, delta) => {
    if (!world.group.visible) return;
    const night = ENV.palette.lamps;
    world.glow.emissiveIntensity = 0.05 + 0.9 * night;
    for (const m of world.signs) m.emissiveIntensity = 0.15 + 0.7 * night;
    const jail = getJail();
    world.doors.forEach((d, i) => {
      const to = cellMiddle(i) + (jail.phase === 'cell' && jail.cell === i && jail.station === shown.current ? 0 : CELL_DOOR);
      // Shut at once, it opens before our eyes
      d.position.x = to < d.position.x ? to : Math.min(to, d.position.x + delta * 1.2);
    });
    const r = officer.current;
    if (!r?.root.visible) return;
    relaxMoves(r);
    animateAvatar(r, anim, 0, 0, Math.min(delta, 0.05));
  });
  return (
    <>
      <primitive object={world.group} />
      <PlayerAvatar ref={officer} color={UNIFORM} hidden />
    </>
  );
}

function dressed(r: AvatarRig): () => void {
  const added = dressOfficer(r);
  return () => { added.removeFromParent(); };
}

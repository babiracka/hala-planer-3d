import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityOpen } from '../city/cityWorld';
import { readLook, writeLook, type Look } from '../character/look';
import { relaxMoves } from '../components/objects/avatarMoves';
import { animateAvatar, createAvatarAnimState, PlayerAvatar, type AvatarRig } from '../components/objects/PlayerAvatar';
import { merged, painted } from '../traffic/trafficModels';
import { ENV } from '../utils/envState';
import { getGroundY, HALL_ELEVATION } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { requestShadowMapUpdate } from '../utils/renderControl';
import { CHAIRS, COUNTER, DOOR, nearestOffice, PLATE_WINDOW, RAMP, RECEPTION, ROOM, toWorld, WINDOWS, type Office } from './offices';
import { PLATE_PRICE } from './price';

/** The registration office around the player: its glass front and the hall behind it. They are far apart, so one is enough */
const RADIUS = 450;
const CLERKS_SEEN = 40;
const CHECK_MS = 500;
const DOOR_H = 2.4;
/** Up to the edge of the hole in the facade */
const FASCIA = 4.15;
const COUNTER_H = 1.05;
const SCREEN_H = 2.05;
const [DARK, NAVY, WOOD, STEEL, CREAM] = ['#262c33', '#1f3b63', '#9c8468', '#7d868e', '#e8e5da'];
const DEEP = ROOM.front - ROOM.back;
const Z_MID = (ROOM.front + ROOM.back) / 2;

type Box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number) => void;
const boxes = (into: THREE.BufferGeometry[]): Box => (color, w, h, d, x, y, z) => {
  into.push(painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color));
};

/** The hall is lit by its own lamps, day and night: how bright a side is depends only on where it faces */
function bakeLight(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const [n, p, c] = ['normal', 'position', 'color'].map((k) => g.getAttribute(k) as THREE.BufferAttribute);
  for (let i = 0; i < c.count; i++) {
    const side = n.getY(i) > 0.5 ? 0.8 : n.getY(i) < -0.5 ? 0.64 : Math.abs(n.getX(i)) > 0.5 ? 0.62 : 0.74;
    const k = side * (0.82 + 0.18 * Math.min(1, Math.max(0, p.getY(i)) / 1.2));
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return g;
}

function front(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = boxes(parts);
  const z = ROOM.front;
  box(NAVY, ROOM.half * 2 + 0.2, FASCIA - ROOM.height + 0.3, 0.2, 0, (FASCIA + ROOM.height - 0.3) / 2, z + 0.05);
  box(DARK, ROOM.half * 2 + 0.2, 0.3, 0.14, 0, 0.15, z);
  for (const s of [-1, 1]) {
    for (const x of [DOOR, 2.5, 4, ROOM.half]) box(DARK, 0.09, ROOM.height, 0.14, s * x, ROOM.height / 2, z);
    box(DARK, ROOM.half - DOOR, 0.07, 0.12, (s * (ROOM.half + DOOR)) / 2, DOOR_H, z);
    // Leaves of the sliding door, open in office hours
    box(DARK, 0.06, DOOR_H - 0.05, 0.05, s * (DOOR + 0.06), DOOR_H / 2, z - 0.12);
    box(DARK, 0.06, DOOR_H - 0.05, 0.05, s * (DOOR + 0.95), DOOR_H / 2, z - 0.12);
  }
  box(DARK, DOOR * 2, 0.16, 0.24, 0, DOOR_H + 0.05, z);
  // Doorstep between the glass and the wall of the house
  box('#9da1a3', ROOM.half * 2 + 0.2, 0.9, -ROOM.front + 0.05, 0, -0.45, ROOM.front / 2);
  return merged(parts);
}

function glass(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = boxes(parts);
  for (const s of [-1, 1]) {
    box('#ffffff', ROOM.half - DOOR, ROOM.height - 0.3, 0.02, (s * (ROOM.half + DOOR)) / 2, (ROOM.height + 0.3) / 2, ROOM.front);
    box('#ffffff', 0.9, DOOR_H - 0.1, 0.02, s * (DOOR + 0.5), DOOR_H / 2, ROOM.front - 0.12);
  }
  box('#ffffff', DOOR * 2, ROOM.height - DOOR_H, 0.02, 0, (ROOM.height + DOOR_H) / 2, ROOM.front);
  // Screens of the counter, open at the bottom to pass papers through
  for (const x of WINDOWS) box('#ffffff', 2.5, SCREEN_H - COUNTER_H - 0.22, 0.02, x, (SCREEN_H + COUNTER_H + 0.22) / 2, COUNTER.z);
  return merged(parts);
}

function inside(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = boxes(parts);
  const [w, h] = [ROOM.half * 2, ROOM.height];
  box('#b9b6ac', w, 0.9, DEEP, 0, -0.45, Z_MID);
  // Tiles: a darker path to the windows, a doormat
  for (let i = 1; i < 8; i++) box('#a5a298', w, 0.004, 0.025, 0, 0.003, ROOM.front - i);
  for (let i = -4; i < 5; i++) box('#a5a298', 0.025, 0.004, DEEP, i * 1.2, 0.003, Z_MID);
  box('#3b4046', 2, 0.02, 1.1, 0, 0.01, ROOM.front - 0.7);
  box('#f2f2ee', w, 0.04, DEEP, 0, h, Z_MID);
  const wall = (x: number, z: number, a: number, b: number): void => {
    box(CREAM, a, h, b, x, h / 2, z);
    box('#8fa9a0', a + 0.012, 1.1, b + 0.012, x, 0.55, z);
  };
  for (const s of [-1, 1]) wall(s * (ROOM.half + 0.02), Z_MID, 0.06, DEEP);
  wall(0, ROOM.back, w, 0.06);
  // The counter with its partitions, screens and papers
  box(WOOD, w, COUNTER_H - 0.05, COUNTER.depth - 0.1, 0, (COUNTER_H - 0.05) / 2, COUNTER.z);
  box('#50392a', w, 0.05, COUNTER.depth, 0, COUNTER_H - 0.025, COUNTER.z);
  for (const x of [-ROOM.half + 0.05, -2.75, 0, 2.75, ROOM.half - 0.05]) box(STEEL, 0.05, SCREEN_H - COUNTER_H, COUNTER.depth, x, (SCREEN_H + COUNTER_H) / 2, COUNTER.z);
  box(STEEL, w, 0.05, 0.08, 0, SCREEN_H, COUNTER.z);
  box(NAVY, w, 0.5, 0.1, 0, SCREEN_H + 0.3, COUNTER.z);
  WINDOWS.forEach((x, i) => {
    box(DARK, 0.5, 0.33, 0.03, x + 0.75, COUNTER_H + 0.27, COUNTER.z - 0.2);
    box(DARK, 0.06, 0.12, 0.06, x + 0.75, COUNTER_H + 0.06, COUNTER.z - 0.2);
    box('#f4f2ea', 0.22, 0.03 + i * 0.03, 0.3, x - 0.8, COUNTER_H + 0.02 + i * 0.015, COUNTER.z - 0.1);
  });
  // A roller blind at the one that is closed, as ever
  box('#c9c3ae', 2.5, SCREEN_H - COUNTER_H, 0.03, WINDOWS[3], (SCREEN_H + COUNTER_H) / 2, COUNTER.z - 0.04);
  // Shelves of files behind the clerks
  for (const x of [-3.4, 0.1, 3.5]) {
    box('#8a6a45', 2.5, 2, 0.35, x, 1, ROOM.back + 0.22);
    for (let row = 0; row < 4; row++) for (let k = 0; k < 14; k++) {
      box(['#2c5d8a', '#8a2f2c', '#3c6b48', '#3a3d42', '#b08a2e'][(k * 7 + row * 3) % 5], 0.13, 0.36, 0.06, x - 1.1 + k * 0.17, 0.3 + row * 0.47, ROOM.back + 0.41);
    }
  }
  // Reception
  const r = RECEPTION;
  box(NAVY, r.w, 1, r.l, r.x, 0.5, r.z);
  box('#dcd9d0', r.w + 0.1, 0.05, r.l + 0.1, r.x, 1.03, r.z);
  box(DARK, 0.5, 0.33, 0.03, r.x - 0.7, 1.28, r.z - 0.1);
  box('#f4f2ea', 0.3, 0.06, 0.22, r.x + 0.2, 1.08, r.z + 0.1);
  box('#b8433b', 0.09, 0.1, 0.09, r.x + 0.9, 1.1, r.z - 0.05); // mug
  box(WOOD, 0.95, 1, 0.08, r.x - r.w / 2 - 0.5, 0.5, r.z);
  // Chairs in rows, bolted together
  for (const [cx, cz, cw] of CHAIRS) {
    const n = Math.round(cw / 0.56);
    box(DARK, cw, 0.05, 0.06, cx, 0.36, cz);
    for (const s of [-1, 1]) box(DARK, 0.05, 0.36, 0.4, cx + s * (cw / 2 - 0.3), 0.18, cz);
    for (let i = 0; i < n; i++) {
      const x = cx - cw / 2 + 0.28 + i * 0.56;
      box('#33628f', 0.48, 0.05, 0.44, x, 0.42, cz);
      box('#33628f', 0.48, 0.44, 0.05, x, 0.7, cz + 0.22);
    }
  }
  // Plant and ticket machine
  box('#8b5a3c', 0.38, 0.4, 0.38, 5.1, 0.2, -1.1);
  for (let i = 0; i < 9; i++) {
    const leaf = painted(new THREE.BoxGeometry(0.07, 0.8, 0.02).translate(0, 0.4, 0).rotateX(0.25 + (i % 3) * 0.22).rotateY((i * Math.PI * 2) / 9).translate(5.1, 0.4, -1.1), i % 2 ? '#3f7a3c' : '#2f6332');
    parts.push(leaf);
  }
  box('#c9ced2', 0.36, 1.25, 0.3, -1.5, 0.63, -1.2);
  box('#2e6fd0', 0.28, 0.2, 0.02, -1.5, 1.08, -1.36);
  return bakeLight(merged(parts));
}

function lamps(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = boxes(parts);
  for (const x of [-3.6, 0, 3.6]) for (const z of [-2.2, -4.8, -7.8]) box('#ffffff', 1.2, 0.04, 0.6, x, ROOM.height - 0.03, z);
  return merged(parts);
}

/** Lines of text on a plain board */
function board(w: number, h: number, lines: ReadonlyArray<readonly [text: string, size: number]>, back: string, ink: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext('2d')!;
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let y = (h - lines.reduce((s, [, size]) => s + size * 1.2, 0)) / 2;
  for (const [text, size] of lines) {
    g.font = `800 ${size}px system-ui, sans-serif`;
    g.fillText(text, w / 2, y + size * 0.6, w - 24);
    y += size * 1.2;
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** From the door down to the pavement, in the office's own axes */
function ramp(o: Office): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(DOOR * 2 + 1.2, 1, RAMP, 1, 1, 4).translate(0, -0.5, RAMP / 2);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const at = toWorld(o, p.getX(i), p.getZ(i));
    const top = getGroundY(at.x, at.z) - (o.y - HALL_ELEVATION) + 0.01;
    p.setY(i, p.getY(i) > -0.5 ? top : top - 0.8);
  }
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
  add(front(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })).receiveShadow = true;
  add(inside(), new THREE.MeshBasicMaterial({ vertexColors: true }));
  add(lamps(), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  add(glass(), new THREE.MeshStandardMaterial({ color: '#bcd6de', transparent: true, opacity: 0.16, roughness: 0.08, depthWrite: false }));
  const ground = add(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#a3a7aa', roughness: 0.9 }));
  ground.receiveShadow = true;

  const signs: THREE.MeshStandardMaterial[] = [];
  const put = (map: THREE.Texture, w: number, h: number, x: number, y: number, z: number, turn = 0, lit = false): void => {
    const material = lit
      ? new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: 0.5 })
      : new THREE.MeshBasicMaterial({ map, color: '#d8d8d8' });
    if (lit) signs.push(material as THREE.MeshStandardMaterial);
    junk.push(map);
    const mesh = add(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
  };
  put(board(2048, 256, [['URZĄD KOMUNIKACJI', 170]], NAVY, '#ffffff'), 7.2, 0.9, 0, 3.53, ROOM.front + 0.16, 0, true);
  const names = ['Rejestracja pojazdów', 'Prawa jazdy', 'Tablice indywidualne', 'PRZERWA'];
  WINDOWS.forEach((x, i) => put(board(768, 144, [[`${i + 1}  ${names[i]}`, 64]], i === PLATE_WINDOW ? '#c8891a' : NAVY, '#ffffff'), 2.4, 0.45, x, SCREEN_H + 0.3, COUNTER.z + 0.06));
  put(board(768, 192, [['RECEPCJA', 110]], NAVY, '#ffffff'), 1.6, 0.4, RECEPTION.x, 0.55, RECEPTION.z + RECEPTION.l / 2 + 0.01);
  put(board(512, 384, [['ZARAZ WRACAM', 58], ['(od 2019)', 40]], '#f4f1e6', '#23282f'), 0.8, 0.6, WINDOWS[3], 1.6, COUNTER.z + 0.03);
  put(board(640, 800, [['WŁASNY NUMER', 70], ['na tablicach', 56], ['D0 BRUM', 110], [`${PLATE_PRICE.toLocaleString('pl-PL')} zł`, 92], ['okienko 3', 60]], '#f6f3e8', '#1f3b63'), 1.2, 1.5, ROOM.half - 0.03, 1.85, -3.3, -Math.PI / 2);
  put(board(640, 800, [['UWAGA', 90], ['Bez numerka', 58], ['nie podchodzić.', 58], ['Z numerkiem', 58], ['też nie.', 58]], '#f6f3e8', '#7a1f1a'), 1, 1.25, -ROOM.half + 0.03, 1.85, -4.9, Math.PI / 2);
  group.visible = false;
  return { group, ground, signs, dispose: () => junk.forEach((d) => d.dispose()) };
}

const look = (parts: Partial<Look>): string => writeLook({ ...readLook(''), hat: 1, ...parts });
/** Where each of them stands, and in what */
const CLERKS = [
  { x: RECEPTION.x, z: RECEPTION.z - 0.75, color: '#2b4a78', look: look({ hair: 3, hairColor: 4, glasses: 1, top: 2, build: 1 }) },
  { x: WINDOWS[0], z: COUNTER.z - 0.8, color: '#6d7480', look: look({ hair: 1, beard: 1, glasses: 1, top: 1, build: 3 }) },
  { x: WINDOWS[1], z: COUNTER.z - 0.8, color: '#7a3b52', look: look({ hair: 2, hairColor: 3, top: 2, skin: 1 }) },
  { x: WINDOWS[2], z: COUNTER.z - 0.8, color: '#3f6b56', look: look({ hair: 0, hairColor: 5, beard: 1, glasses: 1, top: 1 }) },
] as const;

export function OfficeHalls() {
  const world = useMemo(build, []);
  const shown = useRef<Office | null>(null);
  const clerks = useRef<Array<AvatarRig | null>>([]);
  const anims = useMemo(() => CLERKS.map(createAvatarAnimState), []);
  useEffect(() => {
    shown.current = null;
    const update = () => {
      const { x, z, valid } = localPlayerPose;
      const o = nearestOffice(x, z);
      const far = Math.hypot(o.x - x, o.z - z);
      const on = valid && far < RADIUS && isCityOpen(o.x, o.z);
      if (on !== world.group.visible) requestShadowMapUpdate(2);
      world.group.visible = on;
      for (const r of clerks.current) if (r) r.root.visible = on && far < CLERKS_SEEN;
      if (!on) { shown.current = null; return; }
      if (shown.current === o) return;
      shown.current = o;
      world.group.position.set(o.x, o.y - HALL_ELEVATION, o.z);
      world.group.rotation.y = o.rotY;
      const slope = ramp(o);
      world.ground.geometry.copy(slope);
      slope.dispose();
      CLERKS.forEach((c, i) => {
        const r = clerks.current[i];
        if (!r) return;
        const at = toWorld(o, c.x, c.z);
        r.root.position.set(at.x, o.y - HALL_ELEVATION, at.z);
        r.root.rotation.y = o.rotY;
      });
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [world]);
  useEffect(() => world.dispose, [world]);

  useFrame((_, delta) => {
    if (!world.group.visible) return;
    for (const m of world.signs) m.emissiveIntensity = 0.12 + 0.7 * ENV.palette.lamps;
    clerks.current.forEach((r, i) => {
      if (!r?.root.visible) return;
      relaxMoves(r);
      animateAvatar(r, anims[i], 0, 0, Math.min(delta, 0.05));
    });
  });
  return (
    <>
      <primitive object={world.group} />
      {CLERKS.map((c, i) => <PlayerAvatar key={i} ref={(r) => { clerks.current[i] = r; }} color={c.color} look={c.look} hidden />)}
    </>
  );
}

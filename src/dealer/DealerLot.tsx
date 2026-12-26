import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityOpen } from '../city/cityWorld';
import { isEconomyOn, zl } from '../economy/wallet';
import { COLORS, merged, MODELS, painted } from '../traffic/trafficModels';
import { loadTrafficPack, trafficMaterial, type TrafficBody } from '../traffic/trafficPack';
import { CATALOG, type SceneObject } from '../types';
import { ENV } from '../utils/envState';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { isTaken, LOT, noteLayout, OFFICE, setLotCars, SIGN, SLOTS, slotPlace } from './lot';
import { currentOffers, type Offer } from './offers';

const RADIUS = 450;
const CHECK_MS = 500;
/** Goes this deep: the ground slopes a little */
const DEEP = 0.6;
const FLAGS = ['#d62828', '#f2b705', '#1d6fb8', '#2a9d55', '#f4f4f0'];

function placeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number) =>
    parts.push(painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color));
  // Office in a container, window and door to the cars
  const [ox, oz, ow, ol] = OFFICE;
  box('#dfe3e6', ow, 2.7 + DEEP, ol, ox, (2.7 - DEEP) / 2, oz);
  box('#1d6fb8', ow + 0.3, 0.28, ol + 0.5, ox, 2.76, oz + 0.1);
  box('#1b2730', 1.9, 1.1, 0.04, ox + 0.9, 1.55, oz + ol / 2 + 0.01);
  box('#2f363d', 0.95, 2.05, 0.05, ox - 1.2, 1.02, oz + ol / 2 + 0.01);
  box('#9aa1a7', 1.3, 0.14, 0.7, ox - 1.2, 0.05, oz + ol / 2 + 0.4);
  const [sx, sz, sw] = SIGN;
  for (const s of [-1, 1]) box('#495057', 0.12, 4 + DEEP, 0.12, sx + s * (sw / 2 - 0.2), (4 - DEEP) / 2, sz);
  // Pennants on a line over the cars. Thin posts, nobody runs into them
  const [left, right, front, back] = [-12.6, 7.2, 0.9, -6];
  for (const x of [left, right]) for (const z of [front, back]) box('#c7ccd1', 0.07, 4.2 + DEEP, 0.07, x, (4.2 - DEEP) / 2, z);
  for (const z of [front, back]) for (let i = 0; i < 40; i++) {
    const k = (i + 0.5) / 40;
    const y = 4.1 - Math.sin(k * Math.PI) * 0.75;
    const flag = new THREE.BufferGeometry();
    flag.setAttribute('position', new THREE.Float32BufferAttribute([-0.17, 0, 0, 0, -0.42, 0, 0.17, 0, 0, 0.17, 0, 0, 0, -0.42, 0, -0.17, 0, 0], 3));
    flag.computeVertexNormals();
    parts.push(painted(flag.translate(left + (right - left) * k, y, z), FLAGS[i % FLAGS.length]));
    box('#c7ccd1', (right - left) / 40, 0.02, 0.02, left + (right - left) * k, y, z);
  }
  return merged(parts);
}

function board(width: number, height: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const g = canvas.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  paint(g);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
const signBoard = () => board(1024, 384, (g) => {
  g.fillStyle = '#1d6fb8';
  g.fillRect(0, 0, 1024, 384);
  g.fillStyle = '#ffffff';
  g.font = '900 150px system-ui, sans-serif';
  g.fillText('IGŁA I SYN', 512, 130, 960);
  g.fillStyle = '#ffd43b';
  g.font = '800 74px system-ui, sans-serif';
  g.fillText('AUTA UŻYWANE, JAK NOWE', 512, 285, 960);
});
const priceBoard = (o: Offer) => board(384, 192, (g) => {
  g.fillStyle = '#ffd43b';
  g.fillRect(0, 0, 384, 192);
  g.fillStyle = '#16191d';
  g.font = '700 50px system-ui, sans-serif';
  g.fillText(CATALOG[o.kind].shortName, 192, 50, 360);
  g.font = '900 88px system-ui, sans-serif';
  g.fillText(isEconomyOn() ? zl(o.ask) : 'GRATIS', 192, 130, 360);
});

/** One car with its price on the roof. Shares its vertices with the traffic */
function makeCar(body: TrafficBody, o: Offer) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'mark']) g.setAttribute(name, body.geometry.getAttribute(name));
  g.setIndex(body.geometry.index);
  g.setAttribute('lamps', new THREE.InstancedBufferAttribute(new Float32Array(3), 3));
  const car = new THREE.InstancedMesh(g, trafficMaterial(body.map), 1);
  car.setMatrixAt(0, new THREE.Matrix4());
  car.setColorAt(0, new THREE.Color(COLORS[o.color]));
  car.castShadow = true;
  const map = priceBoard(o);
  const price = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.65), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  price.position.set(0, CATALOG[o.kind].height + 0.38, 0.2);
  const group = new THREE.Group();
  for (const m of [car, price]) m.raycast = () => {};
  group.add(car, price);
  return { group, dispose: () => { g.dispose(); (car.material as THREE.Material).dispose(); car.dispose(); price.geometry.dispose(); price.material.dispose(); map.dispose(); } };
}

function build() {
  const group = new THREE.Group();
  const place = new THREE.Mesh(placeGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  place.castShadow = place.receiveShadow = true;
  const map = signBoard();
  const face = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: 0.6 });
  const [sx, sz, sw] = SIGN;
  const faces = [0, Math.PI].map((turn) => new THREE.Mesh(new THREE.PlaneGeometry(sw, 1.5).translate(0, 0, 0.09).rotateY(turn).translate(sx, 3.3, sz), face));
  for (const m of [place, ...faces]) m.raycast = () => {};
  group.add(place, ...faces);
  group.visible = false;
  return { group, face, dispose: () => { [place.geometry, place.material, ...faces.map((f) => f.geometry), map, face].forEach((d) => d.dispose()); } };
}

/** The used-car lot with what is for sale right now */
export const DealerLot: React.FC<{ objects: SceneObject[] }> = ({ objects }) => {
  const world = useMemo(build, []);
  const pack = useRef<TrafficBody[] | null>(null);
  const cars = useRef<Array<{ key: string; car: ReturnType<typeof makeCar> } | null>>(SLOTS.map(() => null));
  useEffect(() => { noteLayout(objects); }, [objects]);
  useEffect(() => {
    let gone = false;
    let asked = -Infinity;
    const drop = (slot: number) => {
      const old = cars.current[slot];
      if (!old) return;
      world.group.remove(old.car.group);
      old.car.dispose();
      cars.current[slot] = null;
    };
    const update = () => {
      const { x, z, valid } = localPlayerPose;
      const near = valid && Math.hypot(LOT.x - x, LOT.z - z) < RADIUS && isCityOpen(LOT.x, LOT.z);
      world.group.visible = near;
      if (!near) return;
      const y = getGroundY(LOT.x, LOT.z);
      world.group.position.set(LOT.x, y, LOT.z);
      world.group.rotation.y = LOT.rotY;
      if (!pack.current) {
        if (performance.now() - asked < 10_000) return;
        asked = performance.now();
        loadTrafficPack().then((p) => { pack.current = p; if (!gone) update(); }, (e) => console.warn('[dealer]', e));
        return;
      }
      const offers = currentOffers();
      offers.forEach((o, slot) => {
        const key = isTaken(o.id) ? '' : `${o.id}${isEconomyOn()}`;
        if ((cars.current[slot]?.key ?? '') === key) return;
        drop(slot);
        if (!key) return;
        const car = makeCar(pack.current![o.model], o);
        const at = slotPlace(slot);
        car.group.position.set(SLOTS[slot][0], getGroundY(at.x, at.z) - y, SLOTS[slot][1]);
        world.group.add(car.group);
        cars.current[slot] = { key, car };
      });
      // Only what can be seen is solid
      setLotCars(offers.map((o, slot) => (cars.current[slot] ? { id: o.id, width: MODELS[o.model].width, length: MODELS[o.model].length } : null)));
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => {
      gone = true;
      window.clearInterval(timer);
      SLOTS.forEach((_, slot) => drop(slot));
      setLotCars([]);
    };
  }, [world]);
  useEffect(() => world.dispose, [world]);
  useFrame(() => { world.face.emissiveIntensity = 0.12 + 0.6 * ENV.palette.lamps; });
  return <primitive object={world.group} />;
};

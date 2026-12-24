import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isOnSite } from '../city/bounds';
import { isCityOpen } from '../city/cityWorld';
import { ENV } from '../utils/envState';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { isInPoznan } from '../utils/poznanTrack';
import { drawPictures, paintMaterial, stationGeometry } from './stationModel';
import { STATIONS, type Brand, type Station } from './stations';

/** Petrol stations around the player: two draw calls each, paint and pictures (stationModel.ts) */
const RADIUS = 450;
const MAX = 8;
const CHECK_MS = 500;

interface Shown { key: string; group: THREE.Group; paint: THREE.BufferGeometry; pictures: THREE.BufferGeometry }

function build() {
  const group = new THREE.Group();
  const paint = paintMaterial();
  const shown = new Map<string, Shown>();
  /** One picture for each brand, kept once drawn: there are only a few */
  const brands = new Map<Brand, THREE.MeshStandardMaterial>();
  const picturesOf = (brand: Brand): THREE.MeshStandardMaterial => {
    let m = brands.get(brand);
    if (!m) {
      const canvas = document.createElement('canvas');
      drawPictures(canvas, brand);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      m = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: 0.6 });
      brands.set(brand, m);
    }
    return m;
  };
  const hide = (id: string): void => {
    const old = shown.get(id);
    if (!old) return;
    group.remove(old.group);
    old.paint.dispose();
    old.pictures.dispose();
    shown.delete(id);
  };
  const show = (s: Station, y: number): void => {
    const key = y.toFixed(2);
    if (shown.get(s.id)?.key === key) return;
    hide(s.id);
    const [c, n] = [Math.cos(s.rotY), Math.sin(s.rotY)];
    const g = stationGeometry(s, (lx, lz) => getGroundY(s.x + lx * c + lz * n, s.z - lx * n + lz * c, y) - y);
    const station = new THREE.Group();
    station.position.set(s.x, y, s.z);
    station.rotation.y = s.rotY;
    const body = new THREE.Mesh(g.paint, paint);
    body.castShadow = body.receiveShadow = true;
    const pictures = new THREE.Mesh(g.pictures, picturesOf(s.brand));
    body.raycast = pictures.raycast = () => {};
    station.add(body, pictures);
    group.add(station);
    shown.set(s.id, { key, group: station, ...g });
  };
  const light = (night: number): void => {
    paint.emissiveIntensity = 0.12 + 0.95 * night;
    for (const m of brands.values()) m.emissiveIntensity = 0.15 + 0.75 * night;
  };
  const dispose = (): void => {
    [...shown.keys()].forEach(hide);
    for (const m of [paint, ...brands.values()]) { m.map?.dispose(); m.dispose(); }
    brands.clear();
  };
  return { group, shown, show, hide, light, dispose };
}

export function FuelStations() {
  const world = useMemo(build, []);

  useEffect(() => {
    const update = () => {
      // Seen from above without a player: those by the hall
      const { x, z } = localPlayerPose.valid ? localPlayerPose : { x: 0, z: 0 };
      const near: Array<{ s: Station; d: number }> = [];
      for (const s of STATIONS) {
        const d = Math.hypot(s.x - x, s.z - z);
        // Its tile on the way: the height of the ground is not known yet
        if (d < RADIUS && (isOnSite(s.x, s.z) || isInPoznan(s.x, s.z) || isCityOpen(s.x, s.z))) near.push({ s, d });
      }
      near.sort((a, b) => a.d - b.d);
      near.length = Math.min(near.length, MAX);
      for (const id of [...world.shown.keys()]) if (!near.some(({ s }) => s.id === id)) world.hide(id);
      for (const { s } of near) world.show(s, getGroundY(s.x, s.z));
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [world]);
  useEffect(() => world.dispose, [world]);

  useFrame(() => world.light(ENV.palette.lamps));

  return <primitive object={world.group} />;
}

import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { isCityBuilding, isCityOpen, isCityWater } from '../city/cityWorld';
import { isEconomyOn } from '../economy/wallet';
import { box, limb } from '../kukirin/RiderModels';
import { merged, painted } from '../traffic/trafficModels';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { getSurfaceAt, Surface } from '../utils/surfaces';
import { getCourier, target, type Place } from './courier';

/** Whoever waits for us: the dealer in a black hoodie, a customer in a light one. One is enough, the next is far away */
const RADIUS = 220;
const CHECK_MS = 400;

const isPavement = (x: number, z: number): boolean => {
  const s = getSurfaceAt(x, z);
  return s !== Surface.Asphalt && s !== Surface.Setts && !isCityBuilding(x, z) && !isCityWater(x, z);
};
/** A bit away from the post of the stop, off the street; right there if there is no such place */
function standAt({ x, z }: Place): [number, number] {
  for (let r = 2; r <= 7; r++) {
    for (let i = 0; i < 12; i++) {
      const [px, pz] = [x + Math.sin((i / 6) * Math.PI) * r, z + Math.cos((i / 6) * Math.PI) * r];
      if (isPavement(px, pz) && isPavement(px + 0.5, pz) && isPavement(px - 0.5, pz) && isPavement(px, pz + 0.5) && isPavement(px, pz - 0.5)) return [px, pz];
    }
  }
  return [x, z];
}

/** Hands in the pocket of the hoodie, hood up */
const figure = (hoodie: string, trousers: string): THREE.BufferGeometry => merged([
  painted(new THREE.SphereGeometry(0.125, 12, 10).translate(0, 1.67, 0.04), '#e3b08f'),
  painted(new THREE.SphereGeometry(0.165, 12, 10, Math.PI, Math.PI).translate(0, 1.68, 0.03), hoodie),
  painted(new THREE.TorusGeometry(0.135, 0.035, 6, 14).translate(0, 1.68, 0.04), hoodie),
  box('#111318', 0.19, 0.045, 0.03, 0, 1.7, 0.16),
  limb(hoodie, 0.19, [0, 1.02, 0], [0, 1.32, 0]),
  ...[-1, 1].flatMap((s) => [
    limb(hoodie, 0.065, [s * 0.24, 1.4, 0], [s * 0.29, 1.12, 0.03]),
    limb(hoodie, 0.06, [s * 0.29, 1.12, 0.03], [s * 0.08, 1.02, 0.2]),
    limb(trousers, 0.09, [s * 0.1, 0.92, 0], [s * 0.12, 0.12, 0]),
    box('#e8e8e8', 0.11, 0.09, 0.27, s * 0.12, 0.045, 0.05),
  ]),
]);

function build() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const make = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, material); m.castShadow = true; m.raycast = () => {}; return m; };
  const group = new THREE.Group();
  const dealer = make(figure('#2c2f37', '#3a4150'));
  const customer = make(figure('#8b93a1', '#3d4a63'));
  group.add(dealer, customer);
  group.visible = false;
  return { group, dealer, customer, dispose: () => { dealer.geometry.dispose(); customer.geometry.dispose(); material.dispose(); } };
}

export function CourierPeople() {
  const world = useMemo(build, []);
  useEffect(() => {
    let stood: Place | null = null;
    const update = () => {
      const { x, z, valid } = localPlayerPose;
      const at = target();
      const near = valid && isEconomyOn() && Math.hypot(at.x - x, at.z - z) < RADIUS && isCityOpen(at.x, at.z);
      world.group.visible = near;
      if (!near) { stood = null; return; }
      if (stood === at) return;
      stood = at;
      const [px, pz] = standAt(at);
      world.group.position.set(px, getGroundY(px, pz), pz);
      world.dealer.visible = getCourier().run === null;
      world.customer.visible = !world.dealer.visible;
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => { window.clearInterval(timer); world.dispose(); };
  }, [world]);
  // Keeps an eye on us
  useFrame(() => {
    const { group } = world;
    if (group.visible) group.rotation.y = Math.atan2(localPlayerPose.x - group.position.x, localPlayerPose.z - group.position.z);
  });
  return <primitive object={world.group} />;
}

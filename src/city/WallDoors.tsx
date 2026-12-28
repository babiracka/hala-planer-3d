import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ENV } from '../utils/envState';
import { getGroundY } from '../utils/geometry';
import { localPlayerPose } from '../utils/playerPresence';
import { isCityOpen } from './cityWorld';
import { GLOW, PALETTE } from '../utils/palette';

/** Doors of made-up venues on the walls of real buildings, with a lit sign above. Nothing to bump into */
const RADIUS = 450;
const CHECK_MS = 500;

export interface DoorPlace { name: string; x: number; z: number; rotY: number }
export interface DoorLook {
  /** Painted parts. Local +Z looks at the street, 0 is the wall. Things reach below the ground: it may slope */
  door: () => THREE.BufferGeometry;
  /** Parts that glow */
  bulbs: () => THREE.BufferGeometry;
  /** 3 : 1 */
  sign: (name: string) => HTMLCanvasElement;
  /** Box behind the sign */
  back: string;
}

export function box(color: string, w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const c = new THREE.Color(color);
  g.setAttribute('color', new THREE.BufferAttribute(
    Float32Array.from({ length: g.attributes.position.count * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}

/** Glowing letters on the canvas of a sign */
export function neonText(ctx: CanvasRenderingContext2D, text: string, y: number, size: number, color: string): void {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  ctx.shadowColor = color;
  ctx.shadowBlur = 26;
  ctx.fillStyle = color;
  ctx.fillText(text, 384, y, 720);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.fillText(text, 384, y, 720);
}

function build(places: readonly DoorPlace[], look: DoorLook) {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  const bulbs = new THREE.MeshStandardMaterial({ color: PALETTE.lampGlow, emissive: GLOW.amber, roughness: 0.5 });
  const [door, bulb, board] = [look.door(), look.bulbs(), new THREE.PlaneGeometry(3.3, 1.1)];
  const doors = places.map((place) => {
    const map = new THREE.CanvasTexture(look.sign(place.name));
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const sign = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, roughness: 0.6 });
    const front = new THREE.Mesh(board, sign);
    front.position.set(0, 3.85, 0.9);
    const back = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.2, 0.8), new THREE.MeshStandardMaterial({ color: look.back, roughness: 0.6 }));
    back.position.set(0, 3.85, 0.48);
    const one = new THREE.Group();
    one.add(new THREE.Mesh(door, paint), new THREE.Mesh(bulb, bulbs), back, front);
    one.position.set(place.x, 0, place.z);
    one.rotation.y = place.rotY;
    one.visible = false;
    one.traverse((o) => { o.raycast = () => {}; });
    group.add(one);
    return { place, one, sign };
  });
  const dispose = () => {
    group.traverse((o) => {
      const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      if (!m.isMesh) return;
      m.geometry.dispose();
      m.material.map?.dispose();
      m.material.dispose();
    });
  };
  return { group, doors, bulbs, dispose };
}

/** `places` and `look` are constants of a module */
export function WallDoors({ places, look }: { places: readonly DoorPlace[]; look: DoorLook }) {
  const world = useMemo(() => build(places, look), [places, look]);
  useEffect(() => {
    const update = () => {
      const { x, z } = localPlayerPose;
      for (const { place: p, one } of world.doors) {
        // Its tile on the way: the height of the ground is not known yet
        one.visible = Math.hypot(p.x - x, p.z - z) < RADIUS && isCityOpen(p.x, p.z);
        // Level with the pavement in front, not with the floor of the building
        if (one.visible) one.position.y = getGroundY(p.x + Math.sin(p.rotY) * 1.5, p.z + Math.cos(p.rotY) * 1.5);
      }
    };
    update();
    const timer = window.setInterval(update, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [world]);
  useEffect(() => world.dispose, [world]);

  useFrame(({ clock }) => {
    const night = ENV.palette.lamps;
    world.bulbs.emissiveIntensity = (0.5 + 1.8 * night) * (0.85 + 0.15 * Math.sin(clock.elapsedTime * 5));
    for (const d of world.doors) d.sign.emissiveIntensity = 0.45 + 0.9 * night;
  });
  return <primitive object={world.group} />;
}

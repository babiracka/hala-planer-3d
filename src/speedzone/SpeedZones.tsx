import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { cityHeightAt, citySurfaceAt, isCityReady } from '../city/cityWorld';
import { cityState } from '../city/CityTiles';
import { isWorldFrozen } from '../photo/photoState';
import { carLabel } from '../police/policeNet';
import { merged, painted } from '../traffic/trafficModels';
import type { SceneObject } from '../types';
import type { DriftFxFrameData } from '../utils/driftPhysics';
import { HALL_ELEVATION } from '../utils/geometry';
import { Surface } from '../utils/surfaces';
import { stepZones, stopZones } from './zoneRun';
import { headingAt, ZONES, type SpeedZone } from './zones';
import { isRealRun } from '../utils/realDriveSettings';

/** The gantries with the cameras at both ends of an average speed check, and the measuring. Nothing to bump into */
const REACH = 700;
/** Clear height under the beam, and the most there is of a carriageway to one side (m) */
const BEAM = 6;
const WIDEST = 14;

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string): THREE.BufferGeometry =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

function signTexture(zone: SpeedZone, end: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, 768, 256);
  c.fillStyle = end ? '#374151' : '#0b4ea2';
  c.beginPath();
  c.roundRect(8, 8, 752, 240, 18);
  c.fill();
  c.fillStyle = '#ffffff';
  // A camera looking down the road
  c.beginPath();
  c.roundRect(52, 76, 104, 62, 8);
  c.fill();
  c.fillRect(156, 90, 24, 34);
  c.fillRect(96, 138, 16, 50);
  c.textAlign = 'left';
  c.font = '800 58px system-ui, sans-serif';
  c.fillText(end ? 'KONIEC POMIARU' : 'KONTROLA', 212, 88, 520);
  c.font = '700 44px system-ui, sans-serif';
  c.fillText('średniej prędkości', 212, 146, 520);
  c.font = '700 40px system-ui, sans-serif';
  c.fillText(`${zone.road} · ${(zone.length / 1000).toFixed(1).replace('.', ',')} km`, 212, 208, 520);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** How far the asphalt goes on to one side of the lane (m) */
function reachOfRoad(x: number, z: number, dx: number, dz: number): number {
  let wide = 2;
  for (let d = 2; d <= WIDEST; d += 0.5) {
    const s = citySurfaceAt(x + dx * d, z + dz * d);
    if (s === Surface.Asphalt || s === Surface.Setts) wide = d;
    else if (d - wide > 1) break;
  }
  return wide;
}

interface Props { objects: readonly SceneObject[]; drivingCarId: string | null; driftFxRef: MutableRefObject<DriftFxFrameData> }

export function SpeedZones({ objects, drivingCarId, driftFxRef }: Props) {
  const next = useRef(0);
  const clock = useRef(0);
  const { root, gates, dispose } = useMemo(() => {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const post = box(0.32, BEAM + 0.7, 0.32, 0, (BEAM + 0.7) / 2, 0, '#9aa3af');
    const beam = box(1, 0.4, 0.4, 0, BEAM + 0.35, 0, '#9aa3af');
    // Looks back at those who come
    const camera = merged([box(0.34, 0.34, 0.8, 0, BEAM - 0.1, -0.35, '#f2c200'), box(0.24, 0.24, 0.03, 0, BEAM - 0.1, -0.77, '#111827')]);
    const plate = new THREE.PlaneGeometry(4.8, 1.6).rotateY(Math.PI).translate(0, BEAM + 1.4, -0.25);
    const signs: THREE.Material[] = [];
    const group = new THREE.Group();
    const all = ZONES.flatMap((zone) => [false, true].map((end) => {
      const i = end ? zone.x.length - 1 : 0;
      const gate = new THREE.Group();
      gate.visible = false;
      gate.rotation.y = headingAt(zone, end);
      const face = new THREE.MeshBasicMaterial({ color: '#d4d4d4' });
      signs.push(face);
      const parts = [post, post, beam, camera, camera, camera].map((g) => new THREE.Mesh(g, material));
      gate.add(...parts, new THREE.Mesh(plate, face));
      group.add(gate);
      return { zone, end, x: zone.x[i], z: zone.z[i], gate, parts, face, placed: false };
    }));
    return {
      root: group, gates: all,
      dispose: () => {
        [post, beam, camera, plate, material].forEach((d) => d.dispose());
        all.forEach(({ face }) => { face.map?.dispose(); face.dispose(); });
      },
    };
  }, []);
  useEffect(() => () => { dispose(); stopZones(); }, [dispose]);

  useFrame(({ camera }, delta) => {
    const real = performance.now();
    // The time of the car's physics (WalkthroughController): below 20 fps it drives in slow motion, and photo mode stops it
    if (!isWorldFrozen()) clock.current += Math.min(delta, 0.05);
    root.visible = cityState.awake;
    const fx = driftFxRef.current;
    stepZones({ driving: fx.active && !isRealRun(), x: fx.carX, z: fx.carZ, car: carLabel(objects, drivingCarId) }, clock.current);

    if (!cityState.awake || real < next.current) return;
    next.current = real + 400;
    for (const g of gates) {
      const near = Math.abs(g.x - camera.position.x) < REACH && Math.abs(g.z - camera.position.z) < REACH;
      if (near && !g.placed && isCityReady(g.x, g.z, WIDEST)) {
        // The gate's own +X, and how far the road goes that way and the other
        const [dx, dz] = [Math.cos(g.gate.rotation.y), -Math.sin(g.gate.rotation.y)];
        const right = reachOfRoad(g.x, g.z, dx, dz) + 0.8;
        const left = -reachOfRoad(g.x, g.z, -dx, -dz) - 0.8;
        const mid = (left + right) / 2;
        const [a, b, beam, ...cams] = g.parts;
        a.position.x = left;
        b.position.x = right;
        beam.position.x = mid;
        beam.scale.x = right - left;
        cams.forEach((m, i) => { m.position.x = left + ((right - left) * (i + 1)) / 4; });
        g.gate.children[g.parts.length].position.x = mid;
        g.gate.position.set(g.x, cityHeightAt(g.x, g.z) - HALL_ELEVATION, g.z);
        g.face.map = signTexture(g.zone, g.end);
        g.face.needsUpdate = true;
        g.placed = true;
      }
      g.gate.visible = near && g.placed;
      // Streets come and go with their tiles: measured again on the next visit
      if (!near && g.placed) { g.placed = false; g.face.map?.dispose(); g.face.map = null; }
    }
  });

  return <primitive object={root} name="speed-zones" />;
}

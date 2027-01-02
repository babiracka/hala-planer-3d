import React, { MutableRefObject, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CATALOG, type SceneObject } from '../types';
import { cityState } from '../city/CityTiles';
import { additive, makeGradientTexture } from '../components/NightLights';
import type { DriftFxFrameData } from '../utils/driftPhysics';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import { detectMobileDevice } from '../utils/mobileControls';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { clearPolice, isPoliceRacing, policeHolds, stepPolice, type PolicePlayer } from '../police/police';
import { carLabel } from '../police/policeNet';
import { isPoliceOn } from '../police/policeSettings';
import { setSiren } from '../police/siren';
import { units } from '../police/units';
import { stolenKey } from '../economy/theft';
import { moveCar, signalFor, type Motion } from './carMotion';
import { getDisguise, stepDisguised } from '../chameleon/disguise';
import { insideTransit } from './transitSim';
import { clearIncidents, sceneCars, stepIncidents } from '../incidents/incidents';
import { isInRound } from '../chameleon/round';
import { isInExam } from '../licence/exam';
import { loadRoutes, routes } from './routes';
import { COLORS, MODELS } from './trafficModels';
import { loadTrafficPack, trafficMaterial, type TrafficBody } from './trafficPack';
import { cars, clearTraffic, stepTraffic, takeTrafficCar, trafficClock, type OwnCar, type TrafficCar, type TrafficView } from './trafficSim';
import { isTrafficOn, subscribeTraffic } from './trafficSettings';
import { fogEnd, getGraphics, PHONE } from '../utils/graphicsSettings';
import { isWorldFrozen } from '../photo/photoState';

/**
 * Draws the traffic: one InstancedMesh per model (its lamps glow and its wheels turn in the shader), and one each for the shadow under
 * the car and the light on the road after dark. No real lights and no cast shadows: those would redraw the shadow map
 * every frame.
 */
const LIMIT = 26;
const LIMIT_MOBILE = 12;
const MAX = 56;
/** Blue lights and their glow on the road: two of a car */
const BLUES = 32;
/** The meshes stand this near the player: metres 20 km from the origin are too coarse for the GPU */
const GRID = 256;

const _m = new THREE.Matrix4();
const _car = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _forward = new THREE.Vector3();

function makeMeshes(pack: TrafficBody[]) {
  const pool = makeGradientTexture('pool');
  const beam = makeGradientTexture('beam');
  const shade = new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: null, map: pool, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const glow = additive(beam, '#fff0d0');
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  // The beam starts at the car and points ahead (+Z)
  const ahead = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0, 0.5);
  const make = (g: THREE.BufferGeometry, m: THREE.Material, order = 0, max = MAX) => {
    const mesh = new THREE.InstancedMesh(g, m, max);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return mesh;
  };
  const bodies = pack.map(({ geometry, map }) => {
    const lamps = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const pose = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const mesh = make(geometry.setAttribute('lamps', lamps).setAttribute('pose', pose), trafficMaterial(map, true));
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
    return { mesh, lamps, pose, roof: roofOf(geometry) };
  });
  const shadows = make(flat, shade, 1);
  const beams = make(ahead, glow, 2);
  const blue = new THREE.MeshBasicMaterial({ color: '#2f6bff', toneMapped: false });
  const halo = additive(pool, '#2a5cff');
  const blues = make(new THREE.BoxGeometry(1, 1, 1), blue, 0, BLUES);
  const halos = make(flat.clone(), halo, 2, BLUES);
  const all = [...bodies.map((b) => b.mesh), shadows, beams, blues, halos];
  return {
    bodies, shadows, beams, blues, halos, all, glow, halo,
    dispose: () => {
      all.forEach((m) => { m.geometry.dispose(); m.dispose(); });
      bodies.forEach((b) => (b.mesh.material as THREE.Material).dispose());
      pack.forEach((p) => p.map.dispose());
      [shade, glow, blue, halo, pool, beam].forEach((d) => d.dispose());
    },
  };
}
/** Top of the car and where along it that is: the beacons sit there */
function roofOf(g: THREE.BufferGeometry): { y: number; z: number } {
  g.computeBoundingBox();
  const y = g.boundingBox!.max.y;
  const at = g.getAttribute('position');
  let [sum, n] = [0, 0];
  for (let i = 0; i < at.count; i++) if (at.getY(i) > y - 0.06) { sum += at.getZ(i); n++; }
  return { y, z: sum / n };
}
type Meshes = ReturnType<typeof makeMeshes>;

const paints = COLORS.map((c) => new THREE.Color(c));

/** A part of the car, in the car's own axes */
function put(mesh: THREE.InstancedMesh, x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
  _m.makeScale(sx, sy, sz).setPosition(x, y, z).premultiply(_car);
  mesh.setMatrixAt(mesh.count++, _m);
}

type Drawn = Pick<TrafficCar, 'model' | 'color' | 'x' | 'y' | 'z' | 'pitch' | 'yaw' | 'scale' | 'hazard' | 'braking' | 'dist'> & { /** Over on its side or roof (rad) */ roll?: number };
function draw(c: Drawn, move: Motion, signal: number, meshes: Meshes, ox: number, oz: number, night: number, blink: boolean): void {
  const m = MODELS[c.model];
  const roll = c.roll ?? 0;
  // It turns about the ground under it, and must not sink into it
  const lift = roll ? (meshes.bodies[c.model].roof.y * (1 - Math.cos(roll)) + m.width * Math.abs(Math.sin(roll))) / 2 : 0;
  _car.compose(_p.set(c.x - ox, c.y - HALL_ELEVATION + lift, c.z - oz), _q.setFromEuler(_e.set(c.pitch, c.yaw, roll)), _s.setScalar(Math.max(0.001, c.scale)));
  const { mesh, lamps, pose } = meshes.bodies[c.model];
  mesh.setColorAt(mesh.count, paints[c.color]);
  lamps.setXYZ(mesh.count, 0.15 + night * 1.6, c.braking ? 2 : 0.1 + night * 0.6, blink ? (c.hazard ? 2 : signal) : 0);
  pose.setXYZW(mesh.count, move.roll, move.steer, move.dive, move.lean);
  put(mesh, 0, 0, 0, 1, 1, 1);
  if (roll > 0.3) return;
  put(meshes.shadows, 0, 0.03, 0, m.width * 1.55, 1, m.length * 1.3);
  if (night > 0.02 && c.dist < 220) put(meshes.beams, 0, 0.06, m.length / 2, 5, 1, 17);
}

/** Two beacons in turn, each with its light on the road */
function drawBlue(model: number, meshes: Meshes, dist: number): void {
  const t = performance.now() % 640;
  const side = t < 320 ? 1 : -1;
  if (t % 320 > 230 || meshes.blues.count >= BLUES) return;
  const { y, z } = meshes.bodies[model].roof;
  put(meshes.blues, side * 0.42, y - 0.03, z, 0.5, 0.14, 0.28);
  if (dist < 250) put(meshes.halos, side * 2.2, 0.07, z, 9, 1, 9);
}

interface Props {
  objects: SceneObject[];
  drivingCarId: string | null;
  driftFxRef: MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: MutableRefObject<Map<string, RemoteCarLiveState>>;
}

/** Switched off, nothing of it is mounted: no cars, no collisions, no work per frame */
export const TrafficCars: React.FC<Props> = (props) => (useSyncExternalStore(subscribeTraffic, isTrafficOn) ? <Traffic {...props} /> : null);

const Traffic: React.FC<Props> = ({ objects, drivingCarId, driftFxRef, remoteCarStatesRef }) => {
  const root = useRef<THREE.Group>(null);
  const meshes = useRef<Meshes | null>(null);
  const pack = useRef<TrafficBody[] | null>(null);
  const asked = useRef(-Infinity);
  const limit = useMemo(() => (detectMobileDevice() ? LIMIT_MOBILE : LIMIT), []);
  const view = useRef<TrafficView>({ x: 0, z: 0, fx: 0, fz: 1, fogFar: 0, limit });
  const own = useRef<OwnCar>({ id: null, active: false, x: 0, z: 0, rotY: 0, vx: 0, vz: 0 });

  const police = useRef<PolicePlayer>({ own: own.current, object: undefined, car: '', length: 4.4, width: 1.8, few: limit === LIMIT_MOBILE });
  const policeOff = useRef(true);

  useEffect(() => () => { clearTraffic(); clearPolice(); clearIncidents(); setSiren(Infinity); meshes.current?.dispose(); meshes.current = null; }, []);

  // Stolen by anybody in the room: it no longer drives along with the traffic
  const stolen = useRef(new Set<string>());
  useEffect(() => {
    for (const o of objects) {
      const key = stolenKey(o.id);
      if (key === null || stolen.current.has(o.id)) continue;
      stolen.current.add(o.id);
      takeTrafficCar(key);
    }
  }, [objects]);

  /** Model the round of "Kameleon" has filled the streets with */
  const common = useRef<number | undefined>();

  useFrame(({ camera }, delta) => {
    if (!root.current) return;
    if (!cityState.awake) {
      if (cars.size) clearTraffic();
      clearIncidents();
      if (!policeOff.current) { policeOff.current = true; clearPolice(); }
      setSiren(Infinity);
      meshes.current?.all.forEach((m) => { m.count = 0; });
      return;
    }
    // Alone in photo mode: the traffic waits where it is
    if (isWorldFrozen()) return;
    loadRoutes();
    if (!pack.current) {
      // No cars at all until they can be seen: nobody should crash into thin air
      if (performance.now() - asked.current > 10_000) {
        asked.current = performance.now();
        loadTrafficPack().then((p) => { pack.current = p; }, (e) => console.warn('[traffic]', e));
      }
      return;
    }
    if (!meshes.current) {
      meshes.current = makeMeshes(pack.current);
      root.current.add(...meshes.current.all);
    }
    const v = view.current;
    camera.getWorldDirection(_forward);
    const l = Math.hypot(_forward.x, _forward.z) || 1;
    v.x = camera.position.x;
    v.z = camera.position.z;
    v.fx = _forward.x / l;
    v.fz = _forward.z / l;
    // On a phone the few cars it has stay where they can be seen
    v.fogFar = fogEnd(ENV.palette.fogFar, PHONE && getGraphics().view === 'short');
    v.limit = limit;
    const [fx, o] = [driftFxRef.current, own.current];
    o.id = drivingCarId;
    o.active = fx.active;
    o.x = fx.carX; o.z = fx.carZ; o.rotY = fx.rotY; o.vx = fx.vx; o.vz = fx.vz;
    if (common.current !== getDisguise()?.model) { common.current = getDisguise()?.model; clearTraffic(); }
    const hidden = stepDisguised(v.x, v.z, v.fogFar + 15, delta);
    if (hidden) hidden.ghost = insideTransit(hidden.x, hidden.z, hidden.y, hidden.width, hidden.length, hidden.yaw);
    // In a race, an exam and a round of "Kameleon" the streets have to be as everybody expects them
    stepIncidents(trafficClock(), v.x, v.z, v.fogFar, isPoliceRacing() || isInExam() || isInRound());
    stepTraffic(v, objects, o, remoteCarStatesRef?.current);
    if (isPoliceOn()) {
      policeOff.current = false;
      const p = police.current;
      p.object = objects.find((c) => c.id === drivingCarId);
      p.car = carLabel(objects, drivingCarId);
      p.length = p.object ? CATALOG[p.object.kind].length : 4.4;
      p.width = p.object ? CATALOG[p.object.kind].width : 1.8;
      stepPolice(v, p);
    } else if (!policeOff.current) {
      policeOff.current = true;
      clearPolice();
    }

    const ms = meshes.current;
    const ox = Math.round(v.x / GRID) * GRID;
    const oz = Math.round(v.z / GRID) * GRID;
    root.current.position.set(ox, 0, oz);
    const night = ENV.palette.lamps;
    const blink = performance.now() % 800 < 400;
    ms.all.forEach((m) => { m.count = 0; });
    ms.glow.opacity = 0.5 * night;
    let n = 0;
    const dt = Math.min(0.1, delta);
    // Nobody knows where the chameleon will turn: in its round no car indicates, or it would be the odd one out
    const indicate = getDisguise() === null;
    cars.forEach((c) => {
      const move = moveCar(c, dt, c.hit !== null);
      if (!c.ghost && n++ < MAX) draw(c, move, indicate && c.dist < 200 ? signalFor(c, move, performance.now()) : 0, ms, ox, oz, night, blink);
    });
    if (hidden) {
      const move = moveCar(hidden, dt, false);
      if (!hidden.ghost) { n++; draw(hidden, move, 0, ms, ox, oz, night, blink); }
    }
    ms.halo.opacity = 0.25 + 0.55 * night;
    let siren = Infinity;
    units.forEach((u) => {
      const move = moveCar(u, dt, false);
      if (n++ >= MAX) return;
      draw({ ...u, color: 0, hazard: false }, move, 0, ms, ox, oz, night, blink);
      if (!u.siren) return;
      drawBlue(u.model, ms, u.dist);
      // At an arrest only the lights stay on
      if (!policeHolds()) siren = Math.min(siren, Math.hypot(u.x - v.x, u.z - v.z));
    });
    for (const c of sceneCars) {
      if (c.dist > v.fogFar + 20 || n++ >= MAX) continue;
      draw(c, moveCar(c, dt, c.locked), 0, ms, ox, oz, night, blink);
      if (c.blue) drawBlue(c.model, ms, c.dist);
      if (c.siren) siren = Math.min(siren, c.dist);
    }
    setSiren(siren);
    ms.all.forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.visible = m.count > 0;
    });
    ms.bodies.forEach((b) => { b.lamps.needsUpdate = true; b.pose.needsUpdate = true; });
    if (import.meta.env.DEV) (window as unknown as { __traffic?: unknown }).__traffic = { cars, routes, meshes: ms };
  });

  return <group ref={root} name="traffic" />;
};

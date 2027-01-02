import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CATALOG, HALL, SceneObject } from '../types';
import { getGroundY, HALL_ELEVATION } from '../utils/geometry';
import { ENV } from '../utils/envState';
import { BOGDAN_TO_TRACK_WAYPOINTS, bogdanRuntime } from '../utils/bogdanShuttle';
import { CAR_LIGHTS, flashOf, LIGHT_BRAKE, LIGHT_REVERSE, localCarLights, POPUP_AUTO, publishLocalHeadlights, trailerLights } from '../utils/carLights';
import { updateLampLight, type LampLight } from '../city/lampLight';
import { isPositionInsideHall } from '../utils/driftPhysics';
import { GroundGlow } from '../utils/groundGlow';
import { HALINA, isNearHalina, worldToHalina } from '../utils/halina';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { isLevel } from '../city/bounds';
import { BEAM_DIR, BEAM_INSIDE, BEAM_POS, fadeNear, MAX_BEAMS, NIGHT_PARAMS, softLight } from '../utils/nightLight';
import { renderOrigin } from '../utils/renderOrigin';
import { isOnRemoteAutopilot, rig as trailerRigState } from '../utils/trailer';
import { lampLost } from '../utils/carDamage';
import { RACER_CARS } from '../racers/crew';
import { racerGroups, racerStates } from '../racers/racerState';
import { getSprungBody } from '../utils/sprungBody';
import { checkWallDrivingCollision } from '../utils/turningPath';
import { getCarDamageRig } from './objects/carDamageRig';
import { CarLightRig } from './objects/carLightRig';
import { CAR_LAMP_RGB, PALETTE, YARD_HEAD_RGB, YARD_LAMP_RGB } from '../utils/palette';

/**
 * Artificial light without adding real light sources (a new light would recompile every material and
 * cost fragment work all day long):
 * - yard wall lamps: emissive heads + additive light pools on the ground,
 * - cars that somebody drives: glowing lamps (objects/carLightRig.ts), headlight beams and a brake glow
 *   on the road. The beams of the first few cars light everything ahead (utils/nightLight.ts). Brake and reverse lights work in daylight too, the rest only after dark.
 */

const YARD_Y = -HALL_ELEVATION;

/** Wall lamps: head position (world) and the centre of its light pool on the yard */
const YARD_LAMPS: { head: [number, number, number]; pool: [number, number]; r: number }[] = [
  // Our long building's north facade (above the ramp), the gate floodlight is at z = 7.4
  { head: [-0.32, 3.45, 7.4], pool: [-5.5, 7.4], r: 6.5 },
  { head: [-0.32, 3.45, 22.0], pool: [-5.5, 22.0], r: 5.5 },
  { head: [-0.32, 3.45, -10.0], pool: [-5.5, -10.0], r: 5.5 },
  { head: [-0.32, 3.45, -28.0], pool: [-5.5, -28.0], r: 5.5 },
  { head: [-0.32, 3.45, -46.0], pool: [-5.5, -46.0], r: 5.5 },
  // Facade of the large hall across the lane
  { head: [-15.55, 4.6, -20.0], pool: [-11.0, -20.0], r: 5.5 },
  { head: [-15.55, 4.6, -40.0], pool: [-11.0, -40.0], r: 5.5 },
];

/** The same lamps for the shaders. Hung a little off the wall, so that it gets some light too */
const YARD_LIGHTS: LampLight[] = YARD_LAMPS.map(({ head: [x, y, z], r }) => ({
  x: x - 0.9 * Math.sign(x + 11), y, z, height: y - YARD_Y, range: r * 2, rgb: YARD_LAMP_RGB,
}));

const MAX_CARS = 8;
/** Headlights: how far they light things up (m), and how strongly */
const BEAM_FAR = 60;
const BEAM_POWER = 11;

/** Headlight beam on the road (m) */
const BEAM_LENGTH = 18;
const BEAM_WIDTH = 5;
/** Red / white patch behind a braking or reversing car */
const REAR_GLOW = 3.4;

/** Soft radial (pool) or forward-fading (beam) gradient, drawn once on a small canvas */
export function makeGradientTexture(kind: 'pool' | 'beam'): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  if (kind === 'pool') {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  } else {
    // v = 0 at the car, 1 far ahead; the beam widens and fades with distance
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const v = 1 - y / (size - 1); // canvas y=0 is the far end (texture v = 1)
      const halfW = 0.18 + 0.32 * v;
      for (let x = 0; x < size; x++) {
        const u = (x / (size - 1)) * 2 - 1;
        const side = Math.max(0, 1 - Math.abs(u) / halfW);
        const along = Math.min(1, v * 6) * Math.pow(1 - v, 1.4);
        const a = Math.pow(side, 1.5) * along;
        const i = (y * size + x) * 4;
        img.data[i] = 255;
        img.data[i + 1] = 255;
        img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function additive(map: THREE.Texture, color: string): THREE.MeshBasicMaterial {
  return softLight(new THREE.MeshBasicMaterial({
    map,
    color,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  }));
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

/** How far a beam gets before the first wall (m). No walls outside the estate, only open road */
function beamReach(x: number, z: number, dx: number, dz: number, yaw: number, gateOpen: boolean): number {
  if (isLevel(x, z)) return BEAM_LENGTH;
  const blocked = (d: number) => {
    const px = x + dx * d;
    const pz = z + dz * d;
    return !isLevel(px, pz) && checkWallDrivingCollision(px, pz, yaw, 0.2, 1.5, gateOpen);
  };
  for (let d = 0.75; d < BEAM_LENGTH; d += 1.5) {
    if (!blocked(d)) continue;
    // The probe is 1.5 m long: narrow it down to where its nose touches the wall
    let lo = Math.max(0, d - 1.5);
    let hi = d;
    for (let k = 0; k < 4; k++) {
      const mid = (lo + hi) / 2;
      if (blocked(mid)) hi = mid;
      else lo = mid;
    }
    return lo + 0.75;
  }
  return BEAM_LENGTH;
}

/** The beam is wider than the gate: what falls beside the opening stays on this side of the wall */
let litInside = false;
let litGate = false;
function reachesPoint(x: number, z: number): boolean {
  if (isPositionInsideHall(x, z) === litInside) return true;
  if (!litGate) return false;
  if (isNearHalina(x, z)) {
    const lz = worldToHalina(x, z).z;
    return lz > HALINA.GATE_Z_MIN && lz < HALINA.GATE_Z_MAX;
  }
  return z > HALL.GATE_Z_MIN && z < HALL.GATE_Z_MAX;
}

/** Bogdan's autopilot has no pedals: it brakes on the last metres of its route (see stepBogdanAlongWaypoints) */
function isBogdanBraking(): boolean {
  const rt = bogdanRuntime;
  const route = BOGDAN_TO_TRACK_WAYPOINTS;
  if (rt.phase === 'departing') return true;
  if (rt.phase !== 'driving_to_track' || rt.wpIdx !== route.length - 1) return false;
  const [x, z] = route[rt.wpIdx];
  return Math.hypot(x - rt.bx, z - rt.bz) < 12;
}

/** Colours in linear RGB. Position lights stay well below full red, so braking stands out at night too */
function showLights(rig: CarLightRig, flags: number, lamps: number, flash = 0): void {
  const brake = (flags & LIGHT_BRAKE) !== 0;
  const reverse = (flags & LIGHT_REVERSE) !== 0;
  const night = lamps > 0.02 ? lamps : 0;
  const head = flash ? flash * 3 : night;
  const p = CAR_LAMP_RGB;
  rig.set('head', p.head[0] * head, p.head[1] * head, p.head[2] * head);
  if (brake) rig.set('tail', p.brake[0], p.brake[1], p.brake[2]);
  else rig.set('tail', p.tail[0] * night, p.tail[1] * night, p.tail[2] * night);
  rig.set('stop', brake ? p.brake[0] : 0, brake ? p.brake[1] : 0, brake ? p.brake[2] : 0);
  rig.set('reverse', reverse ? p.reverse[0] : 0, reverse ? p.reverse[1] : 0, reverse ? p.reverse[2] : 0);
}

/** Glare of lamps that flash: a glowing lens alone is lost in daylight from across a car park */
class FlashHalos {
  readonly group = new THREE.Group();
  private readonly material: THREE.SpriteMaterial;
  private n = 0;
  constructor(map: THREE.Texture) {
    this.material = softLight(new THREE.SpriteMaterial({ map, color: PALETTE.lampHalo, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Sprite(this.material);
      s.scale.setScalar(1.3);
      s.visible = false;
      s.raycast = () => undefined;
      this.group.add(s);
    }
  }
  begin(): void {
    for (let i = 0; i < this.n; i++) this.group.children[i].visible = false;
    this.n = 0;
  }
  /** Round the bulb as the eye sees it, drawn just in front of the glass; from behind the car hides it */
  add(bulb: THREE.Vector3, eye: THREE.Vector3): void {
    const s = this.group.children[this.n];
    if (!s) return;
    this.n++;
    s.position.copy(eye).sub(bulb).setLength(0.4).add(bulb);
    s.visible = true;
  }
  dispose(): void { this.material.dispose(); }
}

interface NightLightsProps {
  objects: SceneObject[];
  drivingCarId: string | null;
  carOccupants?: Record<string, { nickname: string; isLocal: boolean }>;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
  gateOpen: boolean;
}

interface LitCar {
  id: string;
  group: THREE.Group;
  rig: CarLightRig;
}

export const NightLights: React.FC<NightLightsProps> = React.memo(
  ({ objects, drivingCarId, carOccupants, carGroupRefs, remoteCarStatesRef, gateOpen }) => {
    const assets = useMemo(() => {
      const poolTex = makeGradientTexture('pool');
      const beamTex = makeGradientTexture('beam');
      const beamMat = additive(beamTex, PALETTE.lampBeam);
      beamMat.vertexColors = true;
      const glowMat = additive(poolTex, '#ffffff');
      glowMat.vertexColors = true;
      return {
        poolTex,
        beamTex,
        poolMat: fadeNear(additive(poolTex, PALETTE.lampPool)),
        headMat: new THREE.MeshBasicMaterial({ color: PALETTE.lampGlow, toneMapped: false }),
        plane: new THREE.PlaneGeometry(1, 1),
        box: new THREE.BoxGeometry(0.22, 0.12, 0.42),
        beams: new GroundGlow(beamMat, MAX_CARS * 2, 10),
        glows: new GroundGlow(glowMat, MAX_CARS + 1, 4),
        halos: new FlashHalos(poolTex),
      };
    }, []);
    // Rigs (and their materials) are reused, so getting into a car compiles nothing after the first time
    const spareRigs = useRef<CarLightRig[]>([]);
    const litRigs = useRef(new Map<string, LitCar>());
    const trailerRig = useRef<CarLightRig | null>(null);
    useEffect(() => {
      const lit = litRigs.current;
      return () => {
        lit.forEach((c) => {
          c.rig.dispose();
          c.group.userData.headlightsOn = false;
          c.group.userData.popups = POPUP_AUTO;
        });
        lit.clear();
        spareRigs.current.forEach((r) => r.dispose());
        spareRigs.current = [];
        trailerRig.current?.dispose();
        trailerRig.current = null;
        Object.values(assets).forEach((a) => a.dispose());
      };
    }, [assets]);

    const poolsRef = useRef<THREE.InstancedMesh>(null);
    const headsRef = useRef<THREE.InstancedMesh>(null);

    // Static yard lamp instances
    useEffect(() => {
      const pools = poolsRef.current;
      const heads = headsRef.current;
      if (!pools || !heads) return;
      YARD_LAMPS.forEach((l, i) => {
        _m.compose(_p.set(l.pool[0], YARD_Y + 0.025, l.pool[1]), _flat, _s.set(l.r * 2, l.r * 2, 1));
        pools.setMatrixAt(i, _m);
        _m.compose(_p.set(...l.head), _q.identity(), _s.set(1, 1, 1));
        heads.setMatrixAt(i, _m);
      });
      pools.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
    }, []);

    // Cars with somebody inside get their lights on; our own car always has a slot. Bogdan's drives by itself
    const cars = useMemo(() => {
      const ids = new Set<string>(Object.keys(carOccupants ?? {}));
      if (drivingCarId) ids.add(drivingCarId);
      const bogdan = objects.find((o) => o.kind === 'bmw_f11_laweta')?.id ?? null;
      const list = objects.filter((o) => CATALOG[o.kind]?.category === 'car' && (ids.has(o.id) || o.id === bogdan));
      list.sort((a, b) => Number(b.id === drivingCarId) - Number(a.id === drivingCarId));
      RACER_CARS.forEach((o) => { ids.add(o.id); });
      return [...list, ...RACER_CARS].map((o) => ({ id: o.id, kind: o.kind, length: CATALOG[o.kind].length, occupied: ids.has(o.id) }));
    }, [objects, drivingCarId, carOccupants]);

    const lastLamps = useRef(-1);
    useFrame(({ camera }) => {
      const lamps = ENV.palette.lamps;
      updateLampLight(camera, lamps, YARD_LIGHTS);
      NIGHT_PARAMS[2] = 0;
      const on = lamps > 0.02;
      const pools = poolsRef.current;
      const heads = headsRef.current;
      if (!pools || !heads) return;

      pools.visible = on;
      heads.visible = on;
      if (Math.abs(lamps - lastLamps.current) > 0.01) {
        lastLamps.current = lamps;
        assets.poolMat.opacity = 0.55 * lamps;
        assets.headMat.color.setRGB(YARD_HEAD_RGB[0], YARD_HEAD_RGB[1], YARD_HEAD_RGB[2]).multiplyScalar(0.35 + 2.2 * lamps);
      }

      const { beams, glows, halos } = assets;
      beams.begin();
      glows.begin();
      halos.begin();
      const lit = litRigs.current;
      const shuttle = bogdanRuntime.phase !== 'idle' && bogdanRuntime.phase !== 'prompt';
      const towId = trailerRigState.exists ? trailerRigState.hitch : null;
      let towFlags = 0;
      let towLit = false;
      let used = 0;

      for (const car of cars) {
        const g = carGroupRefs.current[car.id] ?? racerGroups[car.id];
        const autopilot = shuttle && car.id === bogdanRuntime.bogdanId;
        const driven = car.occupied || autopilot || isOnRemoteAutopilot(car.id, car.occupied);
        const spec = CAR_LIGHTS[car.kind];
        const body = g && getSprungBody(g);
        let entry = lit.get(car.id);
        if (!driven || !spec || !g || !body || used >= MAX_CARS) {
          if (entry) {
            entry.rig.detach();
            spareRigs.current.push(entry.rig);
            lit.delete(car.id);
            entry.group.userData.headlightsOn = false;
            entry.group.userData.popups = POPUP_AUTO;
          }
          continue;
        }
        used++;
        if (!entry) {
          entry = { id: car.id, group: g, rig: spareRigs.current.pop() ?? new CarLightRig() };
          lit.set(car.id, entry);
        }
        const rig = entry.rig;
        // Cut the lamps again once the damage rig has redrawn the car (crash or repair) or its model changed
        const drawn = getCarDamageRig(g, performance.now())?.syncedVersion ?? 0;
        if (rig.body !== body || rig.damageVersion !== drawn) rig.build(body, spec, drawn);

        const flags = autopilot
          ? isBogdanBraking() ? LIGHT_BRAKE : 0
          : car.id === drivingCarId
            ? localCarLights.carId === car.id ? localCarLights.flags : 0
            : (remoteCarStatesRef?.current.get(car.id) ?? racerStates.get(car.id))?.lights ?? 0;
        const flash = flashOf(car.id);
        showLights(rig, flags, lamps, flash);
        entry.group = g;
        g.userData.headlightsOn = on || flash > 0;
        if (car.id === drivingCarId) publishLocalHeadlights(on);
        g.userData.popups = car.id !== drivingCarId
          ? remoteCarStatesRef?.current.get(car.id)?.popups ?? POPUP_AUTO
          : localCarLights.carId === car.id ? localCarLights.popups : POPUP_AUTO;
        if (car.id === towId) {
          towFlags = flags;
          towLit = true;
        }
        if (!on && !flash) continue;

        body.updateWorldMatrix(true, false);
        const e = g.matrixWorld.elements;
        const l = Math.hypot(e[8], e[10]) || 1;
        const dx = e[8] / l;
        const dz = e[10] / l;
        // On a trailer the car stands too high for its lamps to reach the road like this
        if (e[13] - getGroundY(e[12], e[14]) > 0.35) continue;
        litGate = gateOpen;
        // One beam for both headlights in the shaders; cars beyond their number keep the painted one
        const slot = NIGHT_PARAMS[2] < MAX_BEAMS ? NIGHT_PARAMS[2] : -1;
        let power = 0;
        let far = 0;
        _mid.set(0, 0, 0);
        for (let i = 0; i < 2; i++) {
          const lamp = rig.headlights[i];
          const space = rig.headSpace[i];
          if (!lamp || !space || lampLost(car.id, i)) continue;
          let k = flash || 0.5 * lamps;
          if (space !== body) {
            // A pop-up lamp throws its beam only once it is up and looks ahead
            space.updateWorldMatrix(true, false);
            _p.copy(rig.headAhead).transformDirection(space.matrixWorld);
            const ahead = _p.x * e[8] + _p.y * e[9] + _p.z * e[10];
            k *= THREE.MathUtils.smoothstep(ahead, 0.8, 0.98);
            if (k <= 0) continue;
          }
          _p.copy(lamp).applyMatrix4(space.matrixWorld);
          if (flash > 0.5) halos.add(_p, camera.position);
          litInside = isPositionInsideHall(_p.x, _p.z);
          const reach = beamReach(_p.x, _p.z, dx, dz, Math.atan2(dx, dz), gateOpen);
          if (slot >= 0) {
            power += k;
            _mid.addScaledVector(_p, k);
            far = Math.max(far, reach < BEAM_LENGTH ? reach + 1.5 : BEAM_FAR);
            continue;
          }
          beams.add(_p.x, _p.z, dx, dz, BEAM_LENGTH, reach, BEAM_WIDTH, k, k, k, isLevel(_p.x, _p.z) ? null : reachesPoint);
        }
        if (power > 0) {
          _mid.divideScalar(power);
          const n = Math.hypot(e[8], e[9], e[10]) || 1;
          BEAM_POS.set([_mid.x - renderOrigin.x, _mid.y, _mid.z - renderOrigin.z, far], slot * 4);
          BEAM_DIR.set([e[8] / n, e[9] / n, e[10] / n, power * BEAM_POWER], slot * 4);
          BEAM_INSIDE[slot] = isPositionInsideHall(_mid.x, _mid.z) && !isNearHalina(_mid.x, _mid.z) ? 1 : 0;
          NIGHT_PARAMS[2] = slot + 1;
        }
        if (flags && !(car.id === towId && trailerRig.current?.body)) {
          const back = car.length * 0.5 - 0.3;
          litInside = isPositionInsideHall(e[12], e[14]);
          rearGlow(glows, e[12] - dx * back, e[14] - dz * back, -dx, -dz, flags, lamps);
        }
      }
      // Cars taken out of the layout
      if (lit.size > used) {
        lit.forEach((entry, id) => {
          if (cars.some((c) => c.id === id)) return;
          entry.rig.detach();
          spareRigs.current.push(entry.rig);
          lit.delete(id);
          entry.group.userData.headlightsOn = false;
          entry.group.userData.popups = POPUP_AUTO;
        });
      }

      // The trailer repeats the lights of the car that tows it
      const model = trailerLights.model;
      if (model && towLit) {
        const rig = (trailerRig.current ??= new CarLightRig());
        if (rig.body !== model) rig.build(model, trailerLights.spec, 0);
        showLights(rig, towFlags, lamps);
        if (on && towFlags) {
          model.updateWorldMatrix(true, false);
          const e = model.matrixWorld.elements;
          litInside = isPositionInsideHall(e[12], e[14]);
          rearGlow(glows, e[12] - e[8] * trailerLights.back, e[14] - e[10] * trailerLights.back, -e[8], -e[10], towFlags & LIGHT_BRAKE, lamps);
        }
      } else if (trailerRig.current?.body) {
        trailerRig.current.detach();
      }
      beams.end();
      glows.end();
    });

    return (
      <>
        <instancedMesh
          ref={poolsRef}
          args={[assets.plane, assets.poolMat, YARD_LAMPS.length]}
          frustumCulled={false}
          renderOrder={2}
        />
        <instancedMesh ref={headsRef} args={[assets.box, assets.headMat, YARD_LAMPS.length]} frustumCulled={false} />
        <primitive object={assets.beams.mesh} />
        <primitive object={assets.glows.mesh} />
        <primitive object={assets.halos.group} />
      </>
    );
  }
);

function rearGlow(glows: GroundGlow, x: number, z: number, dx: number, dz: number, flags: number, lamps: number): void {
  if (!flags) return;
  const red = flags & LIGHT_BRAKE ? 0.42 * lamps : 0;
  const white = flags & LIGHT_REVERSE ? 0.28 * lamps : 0;
  glows.add(
    x, z, dx, dz, REAR_GLOW, REAR_GLOW, REAR_GLOW,
    red + white, red * 0.06 + white, red * 0.03 + white, isLevel(x, z) ? null : reachesPoint
  );
}

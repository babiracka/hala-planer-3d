import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CATALOG, type CameraMode, type SceneObject } from '../../types';
import { IBL_HOLDER } from '../../utils/lighting';
import { TRAILER_LIGHTS, trailerLights } from '../../utils/carLights';
import { batchMaterials, mergePlainParts, PlainPart } from '../../utils/carBatch';
import { drawSimplerFromAfar } from '../../utils/meshLod';
import { bogdanRuntime } from '../../utils/bogdanShuttle';
import { getGroundY } from '../../utils/geometry';
import type { RemoteCarLiveState } from '../../utils/multiplayer';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import { computeCarRoadPose } from '../../utils/suspensionPhysics';
import {
  followCar, isGuest, loadPose, placeBehind, RAMP_FOOT_Z, RAMP_HINGE_Z, remoteRig, resolveTrailer, restOnGround, rig, wrapAngle,
} from '../../utils/trailer';
import { BuiltTrailer } from './BuiltTrailer';
import { DeckCargo } from '../../moving/MovingWorld';
import { GlbErrorBoundary, preloadModel, useModel } from './GlbCarModel';

const TRAILER_MODEL_URL = '/models/car_trailer.glb';
preloadModel(TRAILER_MODEL_URL);

/** Thin parts whose shadow falls onto the trailer itself or is narrower than a shadow-map texel (~7 cm) */
const NO_SHADOW_PARTS = /^(Wiring|Safety_Chain|TieDowns|Hardware|Jack_Crank|Lights)/;

const HINGE_Y = 0.47;
const RAMP_LEN = Math.hypot(RAMP_HINGE_Z - RAMP_FOOT_Z, HINGE_Y);
const RAMP_DOWN = -Math.asin((HINGE_Y - 0.02) / RAMP_LEN);
const RAMP_UP = 1.42;
const RUNGS = [0.15, 0.32, 0.49, 0.66, 0.83];

interface TrailerRigProps {
  objects: SceneObject[];
  drivingCarId: string | null;
  cameraMode: CameraMode;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
}

/** Strength of the reflections on the zinc and aluminium */
const REFLECTION = 0.55;

/** The whole model in two meshes: nothing on it moves (the ramps are not part of it) */
function buildTrailer(scene: THREE.Object3D): THREE.Group {
  const model = new THREE.Group();
  model.name = 'Car_Trailer';
  const casting: PlainPart[] = [];
  const rest: PlainPart[] = [];
  scene.updateMatrixWorld(true);
  const toModel = scene.matrixWorld.clone().invert();
  scene.traverse((child) => {
    const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!mesh.isMesh) return;
    const shadow = !NO_SHADOW_PARTS.test(mesh.name) && !NO_SHADOW_PARTS.test(mesh.parent?.name ?? '');
    const material = mesh.material.clone();
    material.envMapIntensity = REFLECTION;
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(toModel);
    (shadow ? casting : rest).push({ geometry, material });
    // The tail lights look for their lenses by the material; they are drawn with the rest
    if (!TRAILER_LIGHTS.material.test(material.name.toLowerCase())) return;
    const lens = new THREE.Mesh(geometry, material);
    lens.layers.disableAll();
    model.add(lens);
  });
  for (const parts of [casting, rest]) {
    const { geometry, material } = mergePlainParts(parts);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = parts === casting;
    mesh.receiveShadow = true;
    drawSimplerFromAfar(mesh);
    model.add(mesh);
  }
  return model;
}

/** Both ramps, hinged at the origin: the rails, which cast a shadow, and the rungs */
const [RAMP_RAILS, RAMP_STEPS] = (() => {
  const box = (w: number, h: number, l: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, l).translate(x, y, z);
  const rail = new THREE.MeshStandardMaterial({ color: '#8d949b', metalness: 0.75, roughness: 0.42 });
  const rung = new THREE.MeshStandardMaterial({ color: '#767d84', metalness: 0.7, roughness: 0.5 });
  const sides = [-0.72, 0.72];
  return [
    mergePlainParts(sides.flatMap((x) => [-0.2, 0.2].map((dx) => ({ geometry: box(0.05, 0.06, RAMP_LEN, x + dx, 0, -RAMP_LEN / 2), material: rail })))),
    mergePlainParts(sides.flatMap((x) => RUNGS.map((t) => ({ geometry: box(0.38, 0.03, 0.12, x, 0.01, -RAMP_LEN * t), material: rung })))),
  ];
})();

const TrailerModel: React.FC = () => {
  const { scene } = useModel(TRAILER_MODEL_URL);
  const model = useMemo(() => buildTrailer(scene), [scene]);

  // Tail lights: repeated from the towing car by NightLights
  useEffect(() => {
    Object.assign(trailerLights, { model, spec: TRAILER_LIGHTS, back: 2.5 });
    return () => {
      if (trailerLights.model === model) trailerLights.model = null;
    };
  }, [model]);

  // Scene environment map for the zinc and aluminium reflections
  const boundEnv = useRef<THREE.Texture | null>(null);
  useFrame(() => {
    const env = IBL_HOLDER.environment;
    if (env === boundEnv.current) return;
    boundEnv.current = env;
    for (const mat of batchMaterials(REFLECTION)) {
      if (mat.envMap === env) continue;
      const togglesDefine = (mat.envMap === null) !== (env === null);
      mat.envMap = env;
      if (togglesDefine) mat.needsUpdate = true;
    }
  });
  return <primitive object={model} />;
};

/**
 * Bogdan's trailer in the world: behind the car that tows it or on its own, with its ramps and the car
 * strapped onto it. The state is described in utils/trailer.ts.
 */
export const TrailerRig: React.FC<TrailerRigProps> = (props) => {
  const groupRef = useRef<THREE.Group>(null);
  const rampsRef = useRef<THREE.Group>(null);
  const type = resolveTrailer(props.objects)?.type ?? 0;
  const exists = props.objects.some((o) => o.kind === 'bmw_f11_laweta');
  return (
    <>
      <group ref={groupRef} visible={exists}>
        <GlbErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            {type === 0 && <TrailerModel />}
          </Suspense>
        </GlbErrorBoundary>
        {type > 0 && <BuiltTrailer key={type} type={type} />}
        <DeckCargo />
        <group ref={rampsRef} visible={type === 0} position={[0, HINGE_Y, RAMP_HINGE_Z]}>
          <mesh {...RAMP_RAILS} castShadow receiveShadow />
          <mesh {...RAMP_STEPS} receiveShadow />
        </group>
      </group>
      {/* Remounted with the camera mode, like the driving code, so that it always runs after the cars moved */}
      <RigDriver key={props.cameraMode} {...props} groupRef={groupRef} rampsRef={rampsRef} />
    </>
  );
};

const road = { y: 0, pitch: 0, roll: 0 };

/** Offsets that fade away instead of a visible jump when the trailer is hitched or a car strapped down */
const slide = { x: 0, z: 0, yaw: 0, loadX: 0, loadZ: 0, loadYaw: 0 };
/** What the last frame was based on; survives remounts */
const last = { hitch: null as string | null, load: null as string | null, rev: -1, rel: 0, movedAt: -1e9, movedRev: -1, autoId: null as string | null };

const RigDriver: React.FC<TrailerRigProps & {
  groupRef: React.RefObject<THREE.Group>;
  rampsRef: React.RefObject<THREE.Group>;
}> = ({ objects, drivingCarId, carGroupRefs, remoteCarStatesRef, groupRef, rampsRef }) => {
  useFrame((_, delta) => {
    const t = resolveTrailer(objects);
    const group = groupRef.current;
    if (!t || !group) {
      rig.exists = false;
      rig.hitch = rig.load = rig.guest = null;
      return;
    }
    const dt = Math.min(delta, 0.05);
    const now = performance.now();
    const cars = carGroupRefs.current;
    const remoteCars = remoteCarStatesRef?.current;
    const fresh = !rig.exists || rig.type !== t.type || rig.ownerId !== t.ownerId;
    const px = rig.x;
    const pz = rig.z;
    const pyaw = rig.yaw;

    rig.exists = true;
    rig.ownerId = t.ownerId;
    rig.hitch = t.hitch;
    rig.flip = t.flip;
    rig.type = t.type;

    // === Where is it? ===
    const tow = t.hitch ? cars[t.hitch] : null;
    const net = remoteRig();
    const shuttle = bogdanRuntime.phase !== 'idle' && bogdanRuntime.phase !== 'prompt';
    const byShuttle = shuttle && bogdanRuntime.bogdanId === t.hitch;
    const byUs = drivingCarId === t.hitch || byShuttle;
    const byNet = !byUs && net !== null && net.towId === t.hitch;
    const towDriven = t.hitch !== null && Boolean(remoteCars?.has(t.hitch));

    // Another player's shuttle: nobody sits in Bogdan's car, so it is moved here
    if (byNet && !towDriven && tow) {
      last.autoId = t.hitch;
      const far = Math.hypot(net.x - tow.position.x, net.z - tow.position.z) > 25;
      const k = far ? 1 : 1 - Math.exp(-9 * dt);
      const x = tow.position.x + (net.x - tow.position.x) * k;
      const z = tow.position.z + (net.z - tow.position.z) * k;
      const rotY = tow.rotation.y + wrapAngle(net.rotY - tow.rotation.y) * k;
      tow.position.set(x, getGroundY(x, z), z);
      tow.rotation.set(0, rotY, 0, 'YXZ');
    } else if (last.autoId) {
      // Over (or its player is gone): the car is where the layout says
      const obj = objects.find((o) => o.id === last.autoId);
      const grp = cars[last.autoId];
      if (obj && grp && !byUs && !remoteCars?.has(obj.id)) {
        const s = CATALOG[obj.kind];
        computeCarRoadPose(obj.x, obj.z, obj.rotationY, s.length, s.width, road, obj.y);
        grp.position.set(obj.x, road.y, obj.z);
        grp.rotation.set(road.pitch, obj.rotationY, road.roll, 'YXZ');
      }
      last.autoId = null;
    }

    const live = byUs || (towDriven && !byNet);
    if (tow && t.hitchKind) {
      const { x, z } = tow.position;
      const rotY = tow.rotation.y;
      if (byNet) {
        const goal = wrapAngle(net.yaw - net.rotY);
        const cur = last.hitch === t.hitch ? last.rel : t.angle;
        placeBehind(t.hitchKind, x, z, rotY, cur + wrapAngle(goal - cur) * (1 - Math.exp(-12 * dt)));
        last.movedAt = now;
        last.movedRev = t.rev;
      } else if (live) {
        if (fresh || last.hitch !== t.hitch) placeBehind(t.hitchKind, x, z, rotY, t.angle);
        followCar(t.hitchKind, x, z, rotY);
        last.movedAt = now;
        last.movedRev = t.rev;
      } else {
        // Parked: folded as it was left. Just after a drive that is not in the layout yet
        const pending = t.rev === last.movedRev && last.hitch === t.hitch && now - last.movedAt < 1500;
        placeBehind(t.hitchKind, x, z, rotY, pending ? last.rel : t.angle);
      }
      last.rel = wrapAngle(rig.yaw - rotY);
    } else {
      rig.x = t.x;
      rig.z = t.z;
      rig.yaw = t.rotY;
    }
    restOnGround();

    // Hitched, let go or corrected by another player: glide the last bit
    if (!fresh && (last.hitch !== t.hitch || last.rev !== t.rev) && Math.hypot(px - rig.x, pz - rig.z) < 1.5) {
      slide.x += px - rig.x;
      slide.z += pz - rig.z;
      slide.yaw += wrapAngle(pyaw - rig.yaw);
      if (Math.hypot(slide.x, slide.z) > 1.5) slide.x = slide.z = slide.yaw = 0;
    }
    const fade = Math.exp(-7 * dt);
    slide.x *= fade;
    slide.z *= fade;
    slide.yaw *= fade;

    // === Speed, ramps, who is on it ===
    let vx = fresh || delta <= 0 ? 0 : (rig.x - px) / delta;
    let vz = fresh || delta <= 0 ? 0 : (rig.z - pz) / delta;
    if (Math.hypot(vx, vz) > 80 || last.hitch !== t.hitch) vx = vz = 0;
    rig.vx = vx;
    rig.vz = vz;
    const moving = Math.hypot(vx, vz) > 0.08;
    rig.stillFor = moving ? 0 : fresh ? 1 : rig.stillFor + dt;
    const wantRamps = !moving && !t.load && !rig.cargo && rig.stillFor > 0.5 ? 1 : 0;
    const prevRamps = rig.ramps;
    rig.ramps = fresh ? wantRamps : rig.ramps + Math.max(-1.8 * dt, Math.min(1.8 * dt, wantRamps - rig.ramps));

    // === The car on it ===
    const loadGrp = t.load ? cars[t.load] : null;
    const loadObj = t.load ? objects.find((o) => o.id === t.load) : undefined;
    if (loadGrp && loadObj && t.load !== drivingCarId) {
      const p = loadPose();
      if (last.load !== t.load) {
        slide.loadX = loadGrp.position.x - p.x;
        slide.loadZ = loadGrp.position.z - p.z;
        slide.loadYaw = wrapAngle(loadGrp.rotation.y - p.rotY);
        if (fresh || Math.hypot(slide.loadX, slide.loadZ) > 3.5) slide.loadX = slide.loadZ = slide.loadYaw = 0;
      }
      const loadFade = Math.exp(-4 * dt);
      slide.loadX *= loadFade;
      slide.loadZ *= loadFade;
      slide.loadYaw *= loadFade;
      const x = p.x + slide.loadX;
      const z = p.z + slide.loadZ;
      const rotY = p.rotY + slide.loadYaw;
      const s = CATALOG[loadObj.kind];
      computeCarRoadPose(x, z, rotY, s.length, s.width, road);
      loadGrp.position.set(x + slide.x, road.y, z + slide.z);
      loadGrp.rotation.set(road.pitch, rotY + slide.yaw, road.roll, 'YXZ');
    }
    rig.load = t.load;

    rig.guest = null;
    if (!shuttle && drivingCarId) {
      const g = cars[drivingCarId];
      if (g && isGuest(drivingCarId, g.position.x, g.position.z, g.rotation.y)) rig.guest = drivingCarId;
    }
    remoteCars?.forEach((rc, id) => {
      if (isGuest(id, rc.interpX, rc.interpZ, rc.interpRotY)) rig.guest = id;
    });

    // === Draw ===
    group.position.set(rig.x + slide.x, rig.y, rig.z + slide.z);
    group.rotation.set(rig.pitch, rig.yaw + slide.yaw, 0, 'YXZ');
    if (rampsRef.current) {
      const k = rig.ramps * rig.ramps * (3 - 2 * rig.ramps);
      rampsRef.current.rotation.x = RAMP_UP + (RAMP_DOWN - RAMP_UP) * k;
    }
    if (moving || fresh || prevRamps !== rig.ramps || Math.abs(slide.x) + Math.abs(slide.z) + Math.abs(slide.loadX) + Math.abs(slide.loadZ) > 0.004) {
      requestShadowMapUpdate(1);
    }

    bogdanRuntime.trailerDeckX = rig.x;
    bogdanRuntime.trailerDeckZ = rig.z;
    bogdanRuntime.trailerWorldYaw = rig.yaw;
    last.hitch = t.hitch;
    last.load = t.load;
    last.rev = t.rev;
  });
  return null;
};

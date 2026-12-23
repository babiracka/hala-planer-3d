import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CATALOG, SceneObject } from '../../types';
import { ExhaustPop, popCursor, queueRemotePops, readPops } from '../../utils/exhaustPops';
import { ExhaustTip, fittedExhaustTips } from '../../utils/exhaustTips';
import type { RemoteCarLiveState } from '../../utils/multiplayer';
import { renderOrigin } from '../../utils/renderOrigin';
import { getSprungBody } from '../../utils/sprungBody';

/** Flames alight at once in the whole scene; the oldest makes room for a new one */
const MAX_FLAMES = 64;
/** Further than this a flame is a pixel or two (m) */
const MAX_DISTANCE = 90;
/** Mean angle of a tailpipe: slightly downwards */
const DOWN = -0.05;

interface Flame {
  /** null = free */
  carId: string | null;
  tip: ExhaustTip;
  /** performance.now() of the bang */
  at: number;
  life: number;
  length: number;
  width: number;
  seed: number;
  drift: number;
  /** Drawn at least once: a slow frame must not swallow the whole flame */
  seen: boolean;
}

/**
 * Two quads per flame, both turned to the camera in the shader: a tongue stretched along the pipe and a
 * round glow, which is what is left of the flame when seen from straight behind.
 */
function buildGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // x across -1..1, y along 0..1, z = 0 tongue / 1 glow
  const quad = (z: number) => [-1, 0, z, 1, 0, z, 1, 1, z, -1, 1, z];
  g.setAttribute('position', new THREE.Float32BufferAttribute([...quad(0), ...quad(1)], 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}

/**
 * `instanceMatrix` is not a transform here, it carries the flame's numbers:
 * column 0 = width, brightness, seed, age 0..1; column 2 = direction * length; column 3 = pipe end (from renderOrigin).
 */
function buildMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vUv3;
      varying vec4 vLook;
      void main() {
        vUv3 = position;
        vLook = instanceMatrix[0];
        vec3 pipe = (viewMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
        vec3 along = (viewMatrix * vec4(instanceMatrix[2].xyz, 0.0)).xyz;
        float width = instanceMatrix[0].x;
        vec3 p;
        if (position.z < 0.5) {
          p = pipe + along * position.y;
          vec3 side = cross(along, p);
          p += side / max(length(side), 1e-4) * position.x * width;
        } else {
          p = pipe + along * 0.4 + vec3(position.x, position.y * 2.0 - 1.0, 0.0) * width * 2.6;
        }
        gl_Position = projectionMatrix * vec4(p, 1.0);
        // Depth of a point 5 cm nearer: the pipe's own rim can't cut the flame, but a bumper over it can.
        // More than that and the flame is drawn across the bumper, as if it came out of it
        vec4 nearer = projectionMatrix * vec4(p * (1.0 - min(0.05 / max(length(p), 0.01), 0.5)), 1.0);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vUv3;
      varying vec4 vLook;
      void main() {
        float y = vUv3.y;
        float seed = vLook.z;
        float age = vLook.w;
        vec3 color;
        float a;
        if (vUv3.z < 0.5) {
          // Ragged tongue: narrow at the pipe, fat in the middle, licking to a point
          float x = vUv3.x + y * (0.13 * sin(y * 6.0 + seed) + 0.12 * sin(y * 19.0 + seed * 2.3 - age * 9.0));
          float w = mix(0.26, 0.8, smoothstep(0.0, 0.4, y)) * pow(1.0 - y, 0.6);
          w *= 1.0 + 0.22 * sin(y * 31.0 + seed * 1.7) * y;
          float r = clamp(1.0 - abs(x) / max(w, 0.001), 0.0, 1.0);
          a = smoothstep(0.0, 0.55, r) * smoothstep(0.0, 0.05, y);
          vec3 hot = mix(vec3(1.0, 0.3, 0.03), vec3(1.0, 0.8, 0.36), r * (1.0 - 0.6 * y));
          // Blue where it leaves the pipe
          color = mix(vec3(0.03, 0.16, 1.0), hot * (1.0 + 0.8 * r), smoothstep(0.16, 0.4, y));
        } else {
          float d = length(vec2(vUv3.x, y * 2.0 - 1.0));
          float fall = max(0.0, 1.0 - d);
          a = fall * fall * 0.42;
          color = vec3(1.0, 0.36, 0.08);
        }
        a *= vLook.y;
        if (a < 0.004) discard;
        // Additive, but covering a little too: pure light is invisible against a sunlit white floor
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * a * 1.25, a * 0.6);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

// Module scratch: nothing is allocated per frame
const _pipe = new THREE.Vector3();
const _dir = new THREE.Vector3();
const flames: Flame[] = Array.from({ length: MAX_FLAMES }, () => ({
  carId: null, tip: [0, 0, 0], at: 0, life: 1, length: 0, width: 0, seed: 0, drift: 0, seen: false,
}));
let nextFlame = 0;
let alight = 0;
let cars = new Map<string, SceneObject>();
let groups: Record<string, THREE.Group | null> = {};

function light(carId: string, tip: ExhaustTip, pop: ExhaustPop): void {
  const f = flames[nextFlame];
  nextFlame = (nextFlame + 1) % MAX_FLAMES;
  if (f.carId === null) alight++;
  f.carId = carId;
  f.tip = tip;
  f.at = pop.at;
  f.life = 70 + 50 * pop.strength + 30 * Math.random();
  f.length = (0.2 + 0.5 * pop.strength) * (0.7 + 0.6 * Math.random());
  f.width = (0.07 + 0.07 * pop.strength) * (0.8 + 0.4 * Math.random());
  f.seed = Math.random() * 40;
  f.seen = false;
  f.drift = (Math.random() - 0.5) * 0.24;
}

/** Same event as the bang in CarAudio */
function onPop(pop: ExhaustPop): void {
  const car = cars.get(pop.carId);
  if (!car) return;
  const group = groups[pop.carId];
  for (const tip of fittedExhaustTips(car.kind, group && getSprungBody(group))) light(pop.carId, tip, pop);
}

interface ExhaustFlamesProps {
  objects: SceneObject[];
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
}

/**
 * Fire from the tailpipes, one flame per bang (exhaustPops.ts), ours and other players'. A fixed pool in one
 * draw call, no lights. The pipe's position is taken from the sprung body every frame, so the flame
 * stays on the car at speed, in a roll, lowered or on a lift. Mount after everything that moves cars.
 */
export const ExhaustFlames: React.FC<ExhaustFlamesProps> = React.memo(({ objects, carGroupRefs, remoteCarStatesRef }) => {
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(buildGeometry(), buildMaterial(), MAX_FLAMES);
    // `count` (not `visible`) keeps the shader compiled, so the first bang does not hitch
    m.count = 0;
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.renderOrder = 5;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return m;
  }, []);
  useEffect(() => () => {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
    mesh.dispose();
  }, [mesh]);
  cars = useMemo(() => new Map(objects.filter((o) => CATALOG[o.kind]?.category === 'car').map((o) => [o.id, o])), [objects]);
  const read = useRef(popCursor());

  useFrame(({ camera }) => {
    const now = performance.now();
    const remotes = remoteCarStatesRef?.current;
    if (remotes && remotes.size > 0) queueRemotePops(remotes, cars, now);
    groups = carGroupRefs.current;
    read.current = readPops(read.current, now, onPop);
    if (alight === 0) {
      mesh.count = 0;
      return;
    }

    const m = mesh.instanceMatrix.array;
    let n = 0;
    for (const f of flames) {
      if (f.carId === null || now < f.at) continue;
      let age = (now - f.at) / f.life;
      if (!f.seen) age = Math.min(age, 0.5);
      f.seen = true;
      const car = carGroupRefs.current[f.carId];
      if (age >= 1 || !car) {
        f.carId = null;
        alight--;
        continue;
      }
      const body = getSprungBody(car) ?? car;
      body.updateWorldMatrix(true, false);
      _pipe.set(f.tip[0], f.tip[1], f.tip[2]).applyMatrix4(body.matrixWorld);
      if (_pipe.distanceToSquared(camera.position) > MAX_DISTANCE * MAX_DISTANCE) continue;
      // Shoots out at once, then shrinks and dims
      const reach = Math.min(1, 0.55 + age * 2) * (1 - 0.35 * age);
      const yaw = f.tip[3] ?? 0;
      _dir.set(Math.sin(yaw) + f.drift, DOWN, -Math.cos(yaw)).transformDirection(body.matrixWorld).multiplyScalar(f.length * reach);
      const o = n * 16;
      m[o] = f.width * (0.8 + 0.4 * age);
      m[o + 1] = 1 - age * age;
      m[o + 2] = f.seed;
      m[o + 3] = age;
      _dir.toArray(m, o + 8);
      _pipe.x -= renderOrigin.x;
      _pipe.z -= renderOrigin.z;
      _pipe.toArray(m, o + 12);
      n++;
    }
    mesh.count = n;
    if (n > 0) mesh.instanceMatrix.needsUpdate = true;
  });

  return <primitive object={mesh} />;
});

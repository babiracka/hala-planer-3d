import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CameraMode, CATALOG, SceneObject } from '../../types';
import { peekCarDamage } from '../../utils/carDamage';
import {
  clearParticles,
  emitSparks, liveParticleSlots, MAX_PARTICLES, ownHit, Particle, particleBudget, particleBuffer, particleNow, spawnParticle,
} from '../../utils/carParticles';
import { renderOrigin, renderOriginVersion } from '../../utils/renderOrigin';
import type { DriftFxFrameData } from '../../utils/driftPhysics';
import { ENV } from '../../utils/envState';
import { detectMobileDevice } from '../../utils/mobileControls';
import type { RemoteCarLiveState } from '../../utils/multiplayer';
import { currentSky } from '../../utils/skyQuality';
import { effectsAmount } from '../../utils/graphicsSettings';
import { getSurfaceAt, Surface, SURFACE_PARAMS, WHEEL_AXLE_FACTOR, WHEEL_TRACK_FACTOR } from '../../utils/surfaces';

/** Cars further from the camera than this throw nothing (m) */
const MAX_DISTANCE = 65;
/** Share of the full particle count per graphics tier */
const TIER_AMOUNT = { high: 1, medium: 0.55, low: 0.25 } as const;

function buildMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uNow: { value: 0 },
        uLight: { value: 1 },
        uAutumn: { value: 0 },
        // Car the camera sits in: middle of its box, half its size (0 = none), sin and cos of its heading
        uBoxPos: { value: new THREE.Vector3() },
        uBoxHalf: { value: new THREE.Vector3() },
        uBoxRot: { value: new THREE.Vector2(0, 1) },
      },
    ]),
    vertexShader: /* glsl */ `
      attribute vec4 aStart;
      attribute vec4 aVel;
      attribute vec4 aLook;
      uniform float uNow;
      uniform vec3 uBoxPos;
      uniform vec3 uBoxHalf;
      uniform vec2 uBoxRot;
      varying vec2 vP;
      varying float vKind;
      varying float vSeed;
      varying float vAge;
      varying float vAlpha;
      #include <fog_pars_vertex>

      void main() {
        vP = position.xy;
        vKind = aLook.x;
        vSeed = fract(aStart.w * 7.31 + aStart.x * 3.17 + aVel.x * 5.7);
        float t = uNow - aStart.w;
        vAge = t / aVel.w;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vAlpha = 0.0;
        if (vAge >= 1.0 || t < 0.0) return;

        bool leaf = vKind > 2.5 && vKind < 3.5;
        bool puff = vKind > 0.5 && vKind < 2.5;
        bool streak = vKind < 0.5 || (vKind > 3.5 && vKind < 4.5);
        float drag = leaf ? 1.1 : puff ? 2.0 : 0.7;
        float fall = leaf ? 1.5 : puff ? 0.25 : 9.0;
        float slow = exp(-drag * t);
        vec3 p = aStart.xyz + aVel.xyz * (1.0 - slow) / drag;
        vec3 v = aVel.xyz * slow;
        p.y -= 0.5 * fall * t * t;
        v.y -= fall * t;
        if (leaf) {
          p.x += sin(t * 4.0 + vSeed * 40.0) * 0.18 * vAge;
          p.z += cos(t * 3.4 + vSeed * 29.0) * 0.18 * vAge;
        }

        float size = aLook.y;
        if (puff) size *= 0.45 + 1.5 * sqrt(vAge);
        p.y = max(p.y, aLook.z + (puff ? size * 0.5 : 0.02));

        // Never inside the car one looks out of
        vec3 q = p - uBoxPos;
        q = vec3(q.x * uBoxRot.y - q.z * uBoxRot.x, q.y, q.x * uBoxRot.x + q.z * uBoxRot.y);
        if (all(lessThan(abs(q), uBoxHalf))) return;

        // Relative to the camera first: exact also far from the origin
        vec3 c = mat3(viewMatrix) * (p - cameraPosition);
        vec2 corner = position.xy;
        if (streak) {
          vec2 along = (mat3(viewMatrix) * v).xy;
          float len = length(along);
          along = len > 0.01 ? along / len : vec2(0.0, 1.0);
          corner = along * corner.y * (1.0 + min(len, 12.0) * (vKind < 0.5 ? 0.9 : 0.35)) + vec2(-along.y, along.x) * corner.x;
        } else {
          float a = vSeed * 6.283 + (leaf ? t * (3.0 + 5.0 * vSeed) : t * 0.5);
          // A leaf tumbles: it shows its edge now and then
          if (leaf) corner.x *= 0.25 + 0.75 * abs(sin(t * 6.0 + vSeed * 17.0));
          corner = mat2(cos(a), sin(a), -sin(a), cos(a)) * corner;
        }
        float dist = length(c);
        c.xy += corner * size;
        gl_Position = projectionMatrix * vec4(c, 1.0);
        if (puff) {
          // Depth of a point half a metre nearer: the road does not cut the cloud off in a straight line
          vec4 nearer = projectionMatrix * vec4(c * (1.0 - min(0.5 / max(dist, 0.01), 0.5)), 1.0);
          gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        }
        // Nothing covers the view from up close
        float near = puff ? smoothstep(1.0, 4.0, dist) : smoothstep(0.5, 1.5, dist);
        float end = puff ? (1.0 - vAge) * (1.0 - vAge) * smoothstep(0.0, 0.08, vAge) : 1.0 - smoothstep(0.6, 1.0, vAge);
        vAlpha = aLook.w * near * end;
        vec4 mvPosition = vec4(c, 1.0);
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLight;
      uniform float uAutumn;
      varying vec2 vP;
      varying float vKind;
      varying float vSeed;
      varying float vAge;
      varying float vAlpha;
      #include <fog_pars_fragment>

      void main() {
        float d = length(vP);
        float a;
        // How much of what is behind is covered: sparks only add light
        float cover = 1.0;
        vec3 color;
        if (vKind < 0.5) {
          a = max(0.0, 1.0 - abs(vP.x)) * (1.0 - vP.y * vP.y);
          color = mix(vec3(1.0, 0.78, 0.4), vec3(1.0, 0.24, 0.03), vAge) * 1.7;
          cover = 0.5;
        } else if (vKind < 2.5) {
          // Ragged cloud: a soft disc eaten away by a few waves
          float w = sin(vP.x * 5.0 + vSeed * 31.0) * sin(vP.y * 6.0 - vSeed * 19.0) + 0.5 * sin((vP.x - vP.y) * 11.0 + vSeed * 53.0);
          a = smoothstep(1.0, 0.1, d * 1.24 + w * 0.14);
          color = (vKind < 1.5 ? vec3(0.66, 0.71, 0.77) : vec3(0.92, 0.95, 1.0)) * uLight;
        } else if (vKind < 3.5) {
          float w = 0.55 * (1.0 - vP.y * vP.y);
          if (abs(vP.x) > w) discard;
          a = 1.0;
          vec3 green = mix(vec3(0.1, 0.19, 0.03), vec3(0.24, 0.27, 0.05), vSeed);
          vec3 brown = mix(vec3(0.42, 0.1, 0.02), vec3(0.55, 0.3, 0.03), vSeed);
          color = mix(green, brown, step(fract(vSeed * 13.7), 0.2 + 0.8 * uAutumn)) * uLight * (0.8 + 0.4 * step(0.0, vP.x));
        } else {
          a = smoothstep(1.0, 0.3, d);
          color = (vKind < 4.5 ? vec3(0.74, 0.8, 0.87) : vec3(0.92, 0.95, 1.0)) * uLight;
        }
        a *= vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * a, a * cover);
      }
    `,
    fog: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

function buildGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aStart', new THREE.InterleavedBufferAttribute(particleBuffer, 4, 0));
  g.setAttribute('aVel', new THREE.InterleavedBufferAttribute(particleBuffer, 4, 4));
  g.setAttribute('aLook', new THREE.InterleavedBufferAttribute(particleBuffer, 4, 8));
  g.instanceCount = 0;
  return g;
}

const rand = (r: number): number => (Math.random() - 0.5) * 2 * r;
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Particles owed to a car, and its last hit already shown */
interface Emitter {
  water: number;
  snow: number;
  leaves: number;
  hitSeen: number;
}

/** What the weather lets the wheels throw, worked out once per frame */
const air = { water: 0, snow: 0, leaves: 0 };

/** Spray, snow and leaves behind the rear wheels of one car */
function emitFromWheels(
  e: Emitter, dt: number, amount: number,
  x: number, y: number, z: number, rotY: number, width: number, length: number, vx: number, vz: number, slip: number
): void {
  const speed = Math.hypot(vx, vz);
  const wading = getSurfaceAt(x, z) === Surface.Water;
  // Spinning wheels throw water and snow also when the car hardly moves
  const throwing = Math.max(speed, slip * 9);
  const k = Math.min(1, Math.max(0, (throwing - 3.5) / 24));
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  if (k > 0) {
    e.water += (wading ? 2.2 : air.water) * (18 + 82 * k) * amount * dt;
    e.snow += air.snow * (18 + 52 * k) * amount * dt;
  }
  while (e.water >= 1 || e.snow >= 1) {
    const snow = e.snow >= 1;
    if (snow) e.snow--;
    else e.water--;
    const side = Math.random() < 0.5 ? 1 : -1;
    const lx = side * width * WHEEL_TRACK_FACTOR + rand(0.1);
    const lz = -length * WHEEL_AXLE_FACTOR - 0.35;
    // Anywhere on the way made since the last frame: an even trail at any speed
    const back = Math.random() * dt;
    const px = x + lx * c + lz * s - vx * back;
    const pz = z - lx * s + lz * c - vz * back;
    const surface = getSurfaceAt(px, pz);
    if (surface === Surface.HallFloor) continue;
    // Loose ground drinks the water
    if (!snow && surface !== Surface.Water && SURFACE_PARAMS[surface].fx !== 'rubber' && Math.random() < 0.7) continue;
    const out = side * (0.3 + 0.9 * k * Math.random());
    const drop = Math.random() < (wading ? 0.6 : 0.3);
    // The wheels are under the surface
    const from = y + (wading ? 0.25 : 0);
    if (drop) {
      const keep = 0.35 + Math.random() * 0.3;
      spawnParticle(
        snow ? Particle.SnowClod : Particle.Drop, px, from + 0.12 + Math.random() * 0.15, pz,
        vx * keep + out * c + rand(0.6), 1 + Math.random() * (1 + 2.4 * k), vz * keep - out * s + rand(0.6),
        0.35 + Math.random() * 0.3, snow ? 0.02 + Math.random() * 0.035 : 0.012 + Math.random() * 0.01, y, snow ? 0.95 : 0.6
      );
    } else {
      const keep = 0.3 + Math.random() * 0.25;
      spawnParticle(
        snow ? Particle.SnowPuff : Particle.Mist, px, from + 0.15 + Math.random() * 0.12, pz,
        vx * keep + out * c + rand(0.4), 0.4 + Math.random() * (0.5 + 1.5 * k), vz * keep - out * s + rand(0.4),
        0.5 + 0.55 * k + Math.random() * 0.3, 0.26 + 0.5 * k, y, snow ? 0.32 + 0.3 * k : 0.17 + 0.24 * k
      );
    }
  }

  if (speed < 5) return;
  e.leaves += air.leaves * Math.min(80, speed * 3.5) * amount * dt;
  while (e.leaves >= 1) {
    e.leaves--;
    // Up to 3.5 m to either side: also from the verge and from under the trees along a street
    const lx = rand(width * 0.5 + 3.5);
    const lz = length * (0.3 - 0.9 * Math.random());
    const px = x + lx * c + lz * s;
    const pz = z - lx * s + lz * c;
    if (getSurfaceAt(px, pz) !== Surface.Grass) continue;
    const pull = (0.45 + 0.4 * Math.random()) * Math.max(0.4, 1 - Math.abs(lx) / 8);
    spawnParticle(
      Particle.Leaf, px, y + 0.05, pz,
      vx * pull + rand(0.9), 1 + Math.random() * (0.8 + speed * 0.09), vz * pull + rand(0.9),
      1.3 + Math.random() * 1.1, 0.06 + Math.random() * 0.045, y, 1
    );
  }
}

interface CarParticlesProps {
  cameraMode: CameraMode;
  objects: SceneObject[];
  drivingCarId: string | null;
  fxRef: React.MutableRefObject<DriftFxFrameData>;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
}

/**
 * Sparks, water spray, snow and leaves of our car and of the other players' cars near the camera (see
 * carParticles.ts). Other cars need no messages of their own: speed and slip come with their position, hits
 * with the damage sync. Mount after everything that moves cars.
 */
export const CarParticles: React.FC<CarParticlesProps> = React.memo(
  ({ cameraMode, objects, drivingCarId, fxRef, carGroupRefs, remoteCarStatesRef }) => {
    const mesh = useMemo(() => {
      const m = new THREE.Mesh(buildGeometry(), buildMaterial());
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.renderOrder = 4;
      return m;
    }, []);
    useEffect(() => () => {
      mesh.geometry.dispose();
      mesh.material.dispose();
      particleBudget.amount = 0;
    }, [mesh]);
    const cars = useMemo(() => new Map(objects.filter((o) => CATALOG[o.kind]?.category === 'car').map((o) => [o.id, o])), [objects]);
    const mobile = useMemo(() => detectMobileDevice(), []);
    const emitters = useRef(new Map<string, Emitter>());
    const origin = useRef(renderOriginVersion());

    useFrame(({ camera }, delta) => {
      const tier = currentSky.tier;
      let amount: number = cameraMode === '2d' || (mobile && tier === 'low') ? 0 : TIER_AMOUNT[tier] * (mobile ? 0.6 : 1) * effectsAmount();
      if (import.meta.env.DEV && (window as unknown as { __carFxOff?: boolean }).__carFxOff) amount = 0;
      particleBudget.amount = amount;
      particleBudget.slots = Math.ceil(MAX_PARTICLES * amount);
      mesh.visible = amount > 0;
      if (amount <= 0) return;

      if (origin.current !== renderOriginVersion()) { origin.current = renderOriginVersion(); clearParticles(); }
      const dt = Math.min(delta, 0.05);
      const now = particleNow();
      const nowSec = performance.now() / 1000;
      // Fog and falling snow leave the ground damp only: no spray from that
      air.water = smooth(0.35, 0.8, ENV.wetness) * (1 - ENV.snow);
      air.snow = smooth(0.2, 0.7, ENV.snow);
      const autumn = smooth(255, 290, ENV.doy) + 1 - smooth(60, 100, ENV.doy);
      air.leaves = ENV.snow > 0.05 ? 0 : (0.5 + 0.5 * autumn) * (1 - 0.6 * ENV.wetness);

      const u = mesh.material.uniforms;
      u.uBoxHalf.value.set(0, 0, 0);

      const step = (
        id: string, own: boolean, x: number, z: number, rotY: number, width: number, length: number, height: number,
        vx: number, vz: number, slip: number
      ) => {
        const cam = camera.position;
        const dist = Math.hypot(x - cam.x, z - cam.z);
        if (dist > MAX_DISTANCE) return;
        const group = carGroupRefs.current[id];
        if (!group) return;
        const y = group.position.y;
        const hit = peekCarDamage(id)?.lastImpact;
        let e = emitters.current.get(id);
        if (!e) {
          e = { water: 0, snow: 0, leaves: 0, hitSeen: hit?.time ?? -1e9 };
          emitters.current.set(id, e);
        }

        // The camera sits in this car: keep its cabin, bonnet and windscreen clear
        if (dist < length) {
          const [c, s] = [Math.cos(rotY), Math.sin(rotY)];
          const [dx, dz] = [cam.x - x, cam.z - z];
          if (Math.abs(dx * c - dz * s) < width / 2 && Math.abs(dx * s + dz * c) < length / 2 && cam.y > y && cam.y < y + height + 0.1) {
            u.uBoxPos.value.set(x - renderOrigin.x, y + height / 2, z - renderOrigin.z);
            u.uBoxHalf.value.set(width / 2 + 0.12, height / 2 + 0.4, length / 2 + 0.3);
            u.uBoxRot.value.set(s, c);
          }
        }

        // Hits that did not come from our own physics: other players crashing, or somebody ramming us
        if (hit && hit.time > e.hitSeen) {
          e.hitSeen = hit.time;
          const shown = now - ownHit.at < 0.6 && (own || ownHit.otherId === id);
          if (!shown && nowSec - hit.time < 0.8) {
            const power = 3 + 9 * hit.severity;
            emitSparks(Math.ceil((8 + 45 * Math.min(1, hit.severity)) * amount), power, x, z, rotY, y, width, length, hit.dirX, hit.dirZ, hit.carVx, hit.carVz);
          }
        }

        emitFromWheels(e, dt, amount * (own ? 1 : 1 - 0.7 * (dist / MAX_DISTANCE)), x, y, z, rotY, width, length, vx, vz, slip);
      };

      const fx = fxRef.current;
      const ownKind = drivingCarId ? cars.get(drivingCarId)?.kind : undefined;
      if (fx.active && !fx.airborne && drivingCarId && ownKind) {
        step(drivingCarId, true, fx.carX, fx.carZ, fx.rotY, fx.carWidth, fx.carLength, CATALOG[ownKind].height, fx.vx, fx.vz, fx.rearWheelSlip);
      }
      remoteCarStatesRef?.current.forEach((rc, id) => {
        const kind = cars.get(id)?.kind;
        if (!kind || id === drivingCarId) return;
        const spec = CATALOG[kind];
        step(id, false, rc.interpX, rc.interpZ, rc.interpRotY, spec.width, spec.length, spec.height, rc.vx, rc.vz, rc.rearWheelSlip);
      });

      const n = liveParticleSlots(now);
      mesh.geometry.instanceCount = n;
      if (n === 0) return;
      u.uNow.value = particleNow();
      u.uAutumn.value = Math.min(1, autumn);
      u.uLight.value = Math.min(1, ENV.palette.hemiIntensity * 1.1 + 0.08 + ENV.flash * 0.8);
    });

    return <primitive object={mesh} />;
  }
);

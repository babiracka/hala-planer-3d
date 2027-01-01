import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { racerGroups, racerStates } from '../racers/racerState';
import { coolParkedBrakes, GLOW_FROM, GLOW_FULL, hotBrakes, stepBrakes } from '../utils/brakeHeat';
import { LIGHT_BRAKE } from '../utils/carLights';
import { Particle, particleBudget, spawnParticle } from '../utils/carParticles';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { getWheelRig, type RigWheel } from '../utils/wheelRig';
import { showDiscGlow } from './objects/brakeDiscGlow';

/** Nobody sees a disc from further away (m) */
const FAR = 90;
/** The fronts smoke above this (°C) */
const SMOKE_FROM = 600;
const SMOKE_PER_S = 7;

const _p = new THREE.Vector3();

function smoke(wheel: RigWheel, temp: number, dt: number): void {
  if (Math.random() > SMOKE_PER_S * particleBudget.amount * dt * Math.min(1, (temp - SMOKE_FROM) / 150)) return;
  wheel.pivot.getWorldPosition(_p);
  spawnParticle(
    Particle.Mist, _p.x, _p.y + 0.12, _p.z,
    (Math.random() - 0.5) * 0.5, 0.7 + Math.random() * 0.5, (Math.random() - 0.5) * 0.5, 0.9 + Math.random() * 0.6, 0.26, _p.y - 0.3, 0.35
  );
}

interface BrakeGlowProps {
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
}

/** Hot brakes of all cars: heat of those driven elsewhere, glowing discs and smoke. Our own car is heated by Scene */
export const BrakeGlow: React.FC<BrakeGlowProps> = React.memo(({ carGroupRefs, remoteCarStatesRef }) => {
  /** Wheels that glow now, by car */
  const lit = useRef(new Map<string, RigWheel[]>());
  useEffect(() => {
    const cars = lit.current;
    return () => { cars.forEach((wheels) => wheels.forEach((w) => showDiscGlow(w, 0))); cars.clear(); };
  }, []);

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.05);
    const heat = (s: RemoteCarLiveState, id: string) => {
      if (!hotBrakes.get(id)?.fresh) stepBrakes(id, Math.hypot(s.vx, s.vz), s.lights & LIGHT_BRAKE ? 1 : 0, dt);
    };
    remoteCarStatesRef?.current.forEach(heat);
    racerStates.forEach(heat);
    coolParkedBrakes(dt);

    hotBrakes.forEach((b, id) => {
      const g = carGroupRefs.current[id] ?? racerGroups[id];
      const rig = b.front > GLOW_FROM && g ? getWheelRig(g) : null;
      // Karts have neither such brakes nor the room for them
      if (!g || !rig || rig.wheels[0].radius < 0.2 || Math.hypot(g.position.x - camera.position.x, g.position.z - camera.position.z) > FAR) return;
      // Rebuilt model: the old wheels are gone with their glow
      lit.current.set(id, rig.wheels);
      for (const w of rig.wheels) {
        const temp = w.axle === 'front' ? b.front : b.rear;
        showDiscGlow(w, Math.max(0, Math.min(1, (temp - GLOW_FROM) / (GLOW_FULL - GLOW_FROM))));
        if (temp > SMOKE_FROM && !w.detached) smoke(w, temp, dt);
      }
    });
    lit.current.forEach((wheels, id) => {
      if ((hotBrakes.get(id)?.front ?? 0) > GLOW_FROM) return;
      wheels.forEach((w) => showDiscGlow(w, 0));
      lit.current.delete(id);
    });
  });
  return null;
});
